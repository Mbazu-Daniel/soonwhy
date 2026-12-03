import { Injectable } from "@nestjs/common";
import { MetricsRepository } from "../infrastructure/metrics.repository";
import { DEFAULT_EXEMPLAR_LIMIT } from "../domain/exemplars.constants";
import { GetMetricExemplarsInput, GetMetricPercentilesInput, GetMetricsInput, GetSummaryInput } from "../domain/dto";
import { summarize } from "../domain/request-summary";
import { DEFAULT_WEBHOOK_LIST_LIMIT, MAX_WEBHOOK_DELIVERIES } from "../domain/webhook-deliveries.constants";
import { filterWebhookDeliveries, summarizeWebhookEndpoints } from "../domain/webhook-deliveries";
import type { WebhookDirection, WebhookStatusFilter } from "../domain/webhook-deliveries.types";

@Injectable()
export class MetricsService {
  constructor(private readonly metricsRepository: MetricsRepository) {}

  async getMetrics(orgId: string, input: GetMetricsInput) {
    const buckets = await this.metricsRepository.queryMetrics({
      orgId,
      projectId: input.projectId,
      from: input.from ?? new Date(0).toISOString(),
      to: input.to ?? new Date().toISOString(),
      interval: input.interval,
      service: input.service || "",
    });

    return {
      buckets: buckets.map((b) => ({
        bucket: b.bucket,
        count: b.count,
        p50: Number.isFinite(b.p50) ? Number(b.p50.toPrecision(12)) : 0,
        p95: Number.isFinite(b.p95) ? Number(b.p95.toPrecision(12)) : 0,
        p99: Number.isFinite(b.p99) ? Number(b.p99.toPrecision(12)) : 0,
        statusCodes: { _2xx: b._2xx, _3xx: b._3xx, _4xx: b._4xx, _5xx: b._5xx },
      })),
    };
  }

  async getSummary(orgId: string, input: GetSummaryInput) {
    const raw = await this.metricsRepository.querySummary({
      orgId,
      projectId: input.projectId,
      from: input.from ?? new Date(Date.now() - 86_400_000).toISOString(),
      to: input.to ?? new Date().toISOString(),
      service: input.service || undefined,
    });
    return summarize(raw);
  }

  async getMetricExemplars(orgId: string, input: GetMetricExemplarsInput) {
    return this.metricsRepository.queryMetricExemplars({
      orgId,
      projectId: input.projectId,
      metricName: input.metricName,
      from: input.from ?? new Date(0).toISOString(),
      to: input.to ?? new Date().toISOString(),
      service: input.service,
      limit: input.limit ?? DEFAULT_EXEMPLAR_LIMIT,
    });
  }

  async getMetricPercentiles(orgId: string, input: GetMetricPercentilesInput) {
    return this.metricsRepository.queryMetricPercentiles({
      orgId,
      projectId: input.projectId,
      metricName: input.metricName,
      from: input.from ?? new Date(0).toISOString(),
      to: input.to ?? new Date().toISOString(),
      service: input.service,
    });
  }

  async getHostMetrics(
    orgId: string,
    input: { projectId: string; from?: string; to?: string; interval?: string },
  ) {
    const buckets = await this.metricsRepository.queryHostMetrics({
      orgId,
      projectId: input.projectId,
      from: input.from ?? new Date(Date.now() - 3600000).toISOString(),
      to: input.to ?? new Date().toISOString(),
      interval: input.interval ?? "1m",
    });

    return {
      buckets,
    };
  }

  async getQueueMetrics(
    orgId: string,
    input: { projectId: string; from?: string; to?: string; interval?: string },
  ) {
    const queues = await this.metricsRepository.queryQueueMetrics({
      orgId,
      projectId: input.projectId,
      from: input.from ?? new Date(Date.now() - 3600000).toISOString(),
      to: input.to ?? new Date().toISOString(),
      interval: input.interval ?? "5m",
    });

    return { queues };
  }

  async getFailedJobs(
    orgId: string,
    input: { projectId: string; queue?: string; from?: string; to?: string; limit?: number },
  ) {
    const jobs = await this.metricsRepository.queryFailedJobs({
      orgId,
      projectId: input.projectId,
      from: input.from ?? new Date(Date.now() - 86_400_000).toISOString(),
      to: input.to ?? new Date().toISOString(),
      limit: input.limit ?? 50,
      ...(input.queue ? { queue: input.queue } : {}),
    });

    return { jobs };
  }

  async getCompletedJobs(
    orgId: string,
    input: { projectId: string; queue?: string; from?: string; to?: string; limit?: number },
  ) {
    const jobs = await this.metricsRepository.queryCompletedJobs({
      orgId,
      projectId: input.projectId,
      from: input.from ?? new Date(Date.now() - 86_400_000).toISOString(),
      to: input.to ?? new Date().toISOString(),
      limit: input.limit ?? 50,
      ...(input.queue ? { queue: input.queue } : {}),
    });

    return { jobs };
  }

  async getWebhookDeliveries(
    orgId: string,
    input: { projectId: string; direction?: WebhookDirection; status?: WebhookStatusFilter; endpoint?: string; deliveryId?: string; from?: string; to?: string; limit?: number },
  ) {
    const sampled = await this.metricsRepository.queryWebhookDeliveries({
      orgId,
      projectId: input.projectId,
      from: input.from ?? new Date(Date.now() - 86_400_000).toISOString(),
      to: input.to ?? new Date().toISOString(),
      ...(input.direction ? { direction: input.direction } : {}),
    });
    const deliveries = filterWebhookDeliveries(sampled, input.status ?? "all", input.endpoint, input.deliveryId).slice(0, input.limit ?? DEFAULT_WEBHOOK_LIST_LIMIT);

    return {
      endpoints: summarizeWebhookEndpoints(sampled),
      deliveries,
      sampled: sampled.length,
      truncated: sampled.length >= MAX_WEBHOOK_DELIVERIES,
    };
  }

  async getWebSocketMetrics(
    orgId: string,
    input: { projectId: string; from?: string; to?: string; interval?: string },
  ) {
    const servers = await this.metricsRepository.queryWebSockets({
      orgId,
      projectId: input.projectId,
      from: input.from ?? new Date(Date.now() - 3600000).toISOString(),
      to: input.to ?? new Date().toISOString(),
      interval: input.interval ?? "5m",
    });

    return { servers };
  }

  async getRedisMetrics(
    orgId: string,
    input: { projectId: string; from?: string; to?: string; interval?: string },
  ) {
    const from = input.from ?? new Date(Date.now() - 3600000).toISOString();
    const to = input.to ?? new Date().toISOString();
    const [instances, slowCommands] = await Promise.all([
      this.metricsRepository.queryRedis({ orgId, projectId: input.projectId, from, to, interval: input.interval ?? "5m" }),
      this.metricsRepository.querySlowCommands({ orgId, projectId: input.projectId, from, to, limit: 20 }),
    ]);

    return { instances, slowCommands };
  }

  async getDatabaseMetrics(
    orgId: string,
    input: { projectId: string; from?: string; to?: string },
  ) {
    return this.metricsRepository.queryDatabase({
      orgId,
      projectId: input.projectId,
      from: input.from ?? new Date(Date.now() - 3600000).toISOString(),
      to: input.to ?? new Date().toISOString(),
    });
  }

  async getPostgresMetrics(
    orgId: string,
    input: { projectId: string; from?: string; to?: string; interval?: string },
  ) {
    const instances = await this.metricsRepository.queryPostgres({
      orgId,
      projectId: input.projectId,
      from: input.from ?? new Date(Date.now() - 3600000).toISOString(),
      to: input.to ?? new Date().toISOString(),
      interval: input.interval ?? "5m",
    });

    return { instances };
  }
}
