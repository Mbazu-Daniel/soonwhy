import { beforeEach, describe, expect, it, vi } from "vitest";
import { detectQueueBacklogSignals } from "./detection.queue-backlog-signals";
import { detectRedisPressureSignals } from "./detection.redis-pressure-signals";
import { detectWebhookSignals } from "./detection.webhook-signals";
import { linkCrossSystemFindings, withCauseEvidence } from "../domain/detection.causal-links";
import { buildCausalChain } from "../../findings/domain/finding-chain";
import { webhookWindowStats } from "../../../notifications/application/webhook-attempts";
import type { DetectionFinding } from "../domain/detection.types";
import type { DetectionStageContext, DetectionStageDeps, FindingDraft } from "./detection.stage.types";

vi.mock("../../../notifications/application/webhook-attempts", () => ({ webhookWindowStats: vi.fn() }));

const at = (minute: number) => new Date(Date.UTC(2026, 10, 23, 10, minute)).toISOString();

const metric = (service: string, name: string, minute: number, value: number, attributes: Record<string, string>) => ({
  _source: { timestamp: at(minute), service, name, value, attributes },
});

function run(currentMetrics: unknown[], baselineMetrics: unknown[]) {
  const findings: DetectionFinding[] = [];
  const search = vi.fn(async (...args: unknown[]) => {
    const text = JSON.stringify(args);
    const kind = text.includes("redis.memory.used") ? "redis." : "bullmq.";
    const source = text.includes('"startTimestamp":1000000') ? currentMetrics : baselineMetrics;
    return { hits: source.filter((entry) => JSON.stringify(entry).includes(kind)) };
  });
  const deps = {
    quickwit: { search },
    cachedQuery: (_l: string, _o: string, _p: string, _s: number, _e: number, load: () => Promise<unknown>) => load(),
    persist: async (draft: FindingDraft) => {
      const finding: DetectionFinding = {
        id: `finding-${findings.length + 1}`,
        projectId: draft.projectId,
        serviceName: draft.serviceName,
        type: draft.type,
        severity: draft.severity,
        title: draft.title,
        description: draft.description,
        observedValue: draft.observedValue,
        threshold: draft.threshold,
        unit: draft.unit,
        window: { start: draft.start, end: draft.end },
        evidence: draft.evidence,
      };
      findings.push(finding);
      return finding;
    },
  } as unknown as DetectionStageDeps;
  const context = {
    orgId: "org-1",
    projectId: "project-1",
    start: new Date(at(0)),
    end: new Date(at(15)),
    startTimestamp: 1_000_000,
    endTimestamp: 1_000_900,
    settings: {},
    detectorEnabled: () => true,
  } as unknown as DetectionStageContext;
  return { deps, context, findings };
}

async function detect(currentMetrics: unknown[], baselineMetrics: unknown[]) {
  const { deps, context, findings } = run(currentMetrics, baselineMetrics);
  await detectRedisPressureSignals(deps, context);
  await detectQueueBacklogSignals(deps, context);
  await detectWebhookSignals(deps, context);
  return findings;
}

const stats = (overrides = {}) => ({ channelId: "c1", urlHost: "hooks.example.com", attempts: 40, failed: 0, p95Ms: 200, ...overrides });

async function chainFor(findings: DetectionFinding[], effectType: DetectionFinding["type"]) {
  const links = linkCrossSystemFindings(findings);
  const rows = findings.map((finding) => ({
    id: finding.id,
    type: finding.type,
    serviceName: finding.serviceName,
    title: finding.title,
    severity: finding.severity,
    windowStart: finding.window.start,
    evidence: withCauseEvidence(finding, links),
  }));
  const start = rows.find((row) => row.type === effectType)!;
  return buildCausalChain(start, async (id) => rows.find((row) => row.id === id));
}

describe("cross-system scenario: Redis memory pressure -> queue backlog -> webhook failures", () => {
  beforeEach(() => vi.mocked(webhookWindowStats).mockReset());

  const redisPressure = [
    metric("api", "redis.memory.max", 0, 1000, { instance: "cache" }),
    ...[1, 2, 3].map((minute) => metric("api", "redis.memory.used", minute, 980, { instance: "cache" })),
    metric("api", "redis.evictions", 4, 300, { instance: "cache" }),
  ];
  const growingBacklog = [
    metric("worker", "bullmq.queue.jobs", 1, 10, { queue: "emails", state: "waiting" }),
    metric("worker", "bullmq.queue.jobs", 5, 40, { queue: "emails", state: "waiting" }),
    metric("worker", "bullmq.queue.jobs", 10, 160, { queue: "emails", state: "waiting" }),
  ];

  it("explains the webhook failures as a chain that starts at Redis", async () => {
    vi.mocked(webhookWindowStats)
      .mockResolvedValueOnce([stats({ failed: 32 })])
      .mockResolvedValueOnce([stats({ failed: 1 })]);

    const findings = await detect([...redisPressure, ...growingBacklog], []);
    const chain = await chainFor(findings, "webhook_degradation");

    expect(chain.hops.map((hop) => hop.type)).toEqual(["redis_pressure", "queue_backlog", "webhook_degradation"]);
    expect(chain.hops.map((hop) => hop.serviceName)).toEqual(["api", "worker", "webhook:hooks.example.com"]);
    expect(chain.hops[0]!.leadsTo).not.toBeNull();
    expect(chain.hops[2]!.leadsTo).toBeNull();
    expect(chain.confidence).toBe("low");
  });

  it("does not invent a chain when only the webhook is failing", async () => {
    vi.mocked(webhookWindowStats)
      .mockResolvedValueOnce([stats({ failed: 32 })])
      .mockResolvedValueOnce([stats({ failed: 1 })]);

    const findings = await detect([], []);
    const chain = await chainFor(findings, "webhook_degradation");

    expect(findings.map((finding) => finding.type)).toEqual(["webhook_degradation"]);
    expect(chain.hops).toHaveLength(1);
    expect(chain.confidence).toBeNull();
  });

  it("keeps a healthy Redis out of the chain", async () => {
    vi.mocked(webhookWindowStats)
      .mockResolvedValueOnce([stats({ failed: 32 })])
      .mockResolvedValueOnce([stats({ failed: 1 })]);
    const healthy = [
      metric("api", "redis.memory.max", 0, 1000, { instance: "cache" }),
      ...[1, 2, 3].map((minute) => metric("api", "redis.memory.used", minute, 200, { instance: "cache" })),
    ];

    const findings = await detect([...healthy, ...growingBacklog], []);
    const chain = await chainFor(findings, "webhook_degradation");

    expect(chain.hops.map((hop) => hop.type)).toEqual(["queue_backlog", "webhook_degradation"]);
  });
});
