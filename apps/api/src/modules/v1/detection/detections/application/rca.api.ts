import { Inject, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { RcaAnalysisRepository } from "../infrastructure/rca.repository";
import { RcaPersistenceService } from "./rca.persistence";
import { RcaService } from "./rca.service";
import { decodeRcaBottleneck } from "../domain/rca.evidence";
import { buildErrorRcaEvidence } from "../domain/rca.error-evidence";
import { linkedCauseIds, withLinkedCauses } from "../domain/rca.cross-system";
import type { CorrelatedBottleneck } from "../domain/detection.correlation.types";
import {
  DatabaseRcaGovernanceSink,
  getRcaErrorCode,
  toRcaUsageFields,
} from "../domain/rca.governance";
import { toRcaHttpException } from "../infrastructure/rca.provider";
import { generateId } from "../../../../../common/db/generate-id";
import { BillingService } from "../../../platform/billing/application/billing.service";
import { QuotaExceededError } from "../../../platform/billing/domain/billing.errors";
import { aiQuotaExceeded } from "../../../investigation/ai/domain/ai.errors";
import { readAiQuotaConfig } from "../../../investigation/ai/application/llm-provider.config";
import { type AiQuotaConfig } from "../../../investigation/ai/domain/llm-provider.config.types";
import type { LlmCredentialSummary } from "../../../investigation/ai/application/llm-provider.resolver.types";
import type { RcaAnalysisOutcome } from "../domain/rca.types";
import { MANUAL_ORIGIN, type RcaOrigin } from "../domain/rca-origin";

type UsageEvent = Parameters<BillingService["recordUsage"]>[0];

@Injectable()
export class RcaApiService {
  private static readonly logger = new Logger(RcaApiService.name);
  private readonly quota: AiQuotaConfig = readAiQuotaConfig();

  constructor(
    @Inject(RcaAnalysisRepository) private readonly repository: Pick<
      RcaAnalysisRepository,
      "findFinding" | "findFindingsByIds"
    >,
    @Inject(RcaService) private readonly rcaService: Pick<
      RcaService,
      "analyze" | "analyzeEvidence" | "describe"
    >,
    @Inject(RcaPersistenceService) private readonly persistence: Pick<
      RcaPersistenceService,
      "findLatest" | "list" | "persist"
    >,
    @Inject(DatabaseRcaGovernanceSink) private readonly governance: DatabaseRcaGovernanceSink,
    @Inject(BillingService) private readonly billing: Pick<
      BillingService,
      "assertQuota" | "recordUsage"
    >,
  ) {}

  private async withCrossSystem(
    orgId: string,
    projectId: string,
    bottleneck: CorrelatedBottleneck,
  ): Promise<CorrelatedBottleneck> {
    try {
      const latency = await this.repository.findFinding(orgId, projectId, bottleneck.latency.id);
      const ids = linkedCauseIds(latency?.evidence ?? []);
      if (ids.length === 0) return bottleneck;
      const causes = await this.repository.findFindingsByIds(orgId, projectId, ids);
      return withLinkedCauses(bottleneck, causes);
    } catch (error) {
      RcaApiService.logger.warn(`Analyzing without cross-system causes: ${error instanceof Error ? error.message : String(error)}`);
      return bottleneck;
    }
  }

  describe(orgId: string) {
    return this.rcaService.describe(orgId);
  }

  async getLatest(orgId: string, projectId: string, findingId: string) {
    await this.assertFinding(orgId, projectId, findingId);
    return this.persistence.findLatest(orgId, projectId, findingId);
  }

  async getHistory(orgId: string, projectId: string, findingId: string) {
    await this.assertFinding(orgId, projectId, findingId);
    return this.persistence.list(orgId, projectId, findingId);
  }

  async generate(
    orgId: string,
    projectId: string,
    findingId: string,
    regenerate: boolean,
    credentialId?: string,
    origin: RcaOrigin = MANUAL_ORIGIN,
  ) {
    const finding = await this.assertFinding(orgId, projectId, findingId);
    if (!regenerate) {
      const existing = await this.persistence.findLatest(
        orgId,
        projectId,
        findingId,
      );
      if (existing) return existing;
    }

    const decoded = decodeRcaBottleneck(finding);
    const bottleneck = decoded ? await this.withCrossSystem(orgId, projectId, decoded) : null;
    const errorEvidence = bottleneck ? null : buildErrorRcaEvidence(finding);
    if (!bottleneck && !errorEvidence) {
      throw new NotFoundException(
        "Finding is not an RCA-supported bottleneck or error group",
      );
    }

    const invocationId = generateId();
    const unresolved = {
      id: invocationId,
      orgId,
      projectId,
      findingId,
      provider: "unknown",
      model: "unknown",
      promptVersion: "unknown",
      credentialSource: null,
      credentialId: null,
      requestDurationMs: 0,
      retries: 0,
    };

    try {
      const credential = await this.rcaService.describe(orgId);
      await this.reserveQuota(orgId, credential);
      const result = bottleneck
        ? await this.rcaService.analyze(orgId, projectId, bottleneck, credentialId)
        : await this.rcaService.analyzeEvidence(orgId, errorEvidence!, credentialId);
      const evidence = result.evidence;
      const persisted = await this.persistence.persist({
        orgId,
        projectId,
        findingId,
        evidence,
        analysis: result.analysis,
        provider: result.credential.providerId,
        model: result.credential.model,
        promptVersion: result.promptVersion,
        credentialSource: result.credential.source,
        usage: result.usage,
        trigger: origin.trigger,
        evidenceHash: origin.evidenceHash,
      });
      await this.governance.recordSuccess({
        id: invocationId,
        orgId,
        projectId,
        findingId,
        provider: result.credential.providerId,
        model: result.credential.model,
        promptVersion: result.promptVersion,
        credentialSource: result.credential.source,
        credentialId: result.credential.credentialId,
        ...toRcaUsageFields(result.usage),
      });
      const overrun = await this.meter(orgId, projectId, invocationId, result);
      return overrun ? { ...persisted, quotaWarning: true } : persisted;
    } catch (error) {
      await this.governance.recordFailure({
        ...unresolved,
        errorCode: getRcaErrorCode(error),
      });
      throw toRcaHttpException(error);
    }
  }

  private async reserveQuota(
    orgId: string,
    credential: LlmCredentialSummary,
  ): Promise<void> {
    if (!this.quota.enforced || credential.source !== "platform") return;

    try {
      await this.billing.assertQuota(orgId, "rca_invocations", 1);
      await this.billing.assertQuota(
        orgId,
        "ai_tokens",
        this.quota.tokenReserve,
      );
    } catch (error) {
      if (error instanceof QuotaExceededError) {
        throw aiQuotaExceeded(error.metric);
      }
      throw error;
    }
  }

  private async meter(
    orgId: string,
    projectId: string,
    invocationId: string,
    result: RcaAnalysisOutcome,
  ): Promise<boolean> {
    const byok = result.credential.source === "byok";
    const tokens = result.usage.totalTokens ?? 0;
    const events: UsageEvent[] = [];
    if (tokens > 0) {
      events.push({
        orgId,
        projectId,
        metric: byok ? "ai_tokens_byok" : "ai_tokens",
        quantity: tokens,
        source: "rca",
        idempotencyKey: `${invocationId}:tokens`,
        enforce: !byok,
        metadata: { credentialSource: result.credential.source },
      });
    }
    events.push({
      orgId,
      projectId,
      metric: "rca_invocations",
      quantity: 1,
      source: "rca",
      idempotencyKey: invocationId,
      enforce: true,
      metadata: tokens > 0 ? {} : { tokensUnreported: true },
    });

    let exceeded = false;
    for (const event of events) {
      try {
        await this.billing.recordUsage(event);
      } catch (error) {
        if (error instanceof QuotaExceededError) {
          exceeded = true;
          continue;
        }
        RcaApiService.logger.warn(
          `AI usage could not be recorded for invocation ${invocationId}`,
        );
      }
    }
    return exceeded;
  }

  private async assertFinding(
    orgId: string,
    projectId: string,
    findingId: string,
  ) {
    const finding = await this.repository.findFinding(
      orgId,
      projectId,
      findingId,
    );
    if (!finding) throw new NotFoundException("Finding not found");
    return finding;
  }

}
