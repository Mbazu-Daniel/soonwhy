import {
  BadRequestException,
  Controller,
  Get,
  Query,
  UseGuards,
} from "@nestjs/common";
import { MetricsService } from "../application/metrics.service";
import { getMetricExemplarsSchema, getMetricPercentilesSchema, getMetricsSchema, getSummarySchema } from "../domain/dto";
import {
  CurrentOrg,
  OrgContext,
} from "../../../../../common/decorators/current-org.decorator";
import { TenantGuard } from "../../../../../common/middleware/tenant-context.guard";
import { z } from "zod";
import { MAX_WEBHOOK_LIST_LIMIT, WEBHOOK_DIRECTIONS } from "../domain/webhook-deliveries.constants";

const failedJobsSchema = z.object({
  projectId: z.string().min(1),
  queue: z.string().min(1).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

const webhookDeliveriesSchema = z.object({
  projectId: z.string().min(1),
  direction: z.enum(WEBHOOK_DIRECTIONS).optional(),
  status: z.enum(["all", "failed", "succeeded"]).optional(),
  endpoint: z.string().min(1).max(500).optional(),
  deliveryId: z.string().min(1).max(128).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(MAX_WEBHOOK_LIST_LIMIT).optional(),
});

const hostMetricsSchema = z.object({
  projectId: z.string().min(1),
  from: z.string().optional(),
  to: z.string().optional(),
  interval: z.string().optional(),
});

@UseGuards(TenantGuard)
@Controller("metrics")
export class MetricsController {
  constructor(private readonly metricsService: MetricsService) {}

  @Get()
  async getMetrics(
    @CurrentOrg() org: OrgContext,
    @Query() query: Record<string, unknown>,
  ) {
    const orgId = org.orgId;
    const parsed = getMetricsSchema.safeParse(query);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    return this.metricsService.getMetrics(orgId, parsed.data);
  }

  @Get("summary")
  async getSummary(
    @CurrentOrg() org: OrgContext,
    @Query() query: Record<string, unknown>,
  ) {
    const parsed = getSummarySchema.safeParse(query);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    return this.metricsService.getSummary(org.orgId, parsed.data);
  }

  @Get("percentiles")
  async getMetricPercentiles(
    @CurrentOrg() org: OrgContext,
    @Query() query: Record<string, unknown>,
  ) {
    const parsed = getMetricPercentilesSchema.safeParse(query);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    return this.metricsService.getMetricPercentiles(org.orgId, parsed.data);
  }

  @Get("exemplars")
  async getMetricExemplars(
    @CurrentOrg() org: OrgContext,
    @Query() query: Record<string, unknown>,
  ) {
    const parsed = getMetricExemplarsSchema.safeParse(query);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    return this.metricsService.getMetricExemplars(org.orgId, parsed.data);
  }

  @Get("host")
  async getHostMetrics(
    @CurrentOrg() org: OrgContext,
    @Query() query: Record<string, unknown>,
  ) {
    const parsed = hostMetricsSchema.safeParse(query);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    return this.metricsService.getHostMetrics(org.orgId, parsed.data);
  }

  @Get("queues")
  async getQueueMetrics(
    @CurrentOrg() org: OrgContext,
    @Query() query: Record<string, unknown>,
  ) {
    const parsed = hostMetricsSchema.safeParse(query);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    return this.metricsService.getQueueMetrics(org.orgId, parsed.data);
  }

  @Get("queues/failed-jobs")
  async getFailedJobs(
    @CurrentOrg() org: OrgContext,
    @Query() query: Record<string, unknown>,
  ) {
    const parsed = failedJobsSchema.safeParse(query);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    return this.metricsService.getFailedJobs(org.orgId, parsed.data);
  }

  @Get("queues/completed-jobs")
  async getCompletedJobs(
    @CurrentOrg() org: OrgContext,
    @Query() query: Record<string, unknown>,
  ) {
    const parsed = failedJobsSchema.safeParse(query);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    return this.metricsService.getCompletedJobs(org.orgId, parsed.data);
  }

  @Get("webhooks/deliveries")
  async getWebhookDeliveries(
    @CurrentOrg() org: OrgContext,
    @Query() query: Record<string, unknown>,
  ) {
    const parsed = webhookDeliveriesSchema.safeParse(query);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    return this.metricsService.getWebhookDeliveries(org.orgId, parsed.data);
  }

  @Get("websockets")
  async getWebSocketMetrics(
    @CurrentOrg() org: OrgContext,
    @Query() query: Record<string, unknown>,
  ) {
    const parsed = hostMetricsSchema.safeParse(query);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    return this.metricsService.getWebSocketMetrics(org.orgId, parsed.data);
  }

  @Get("redis")
  async getRedisMetrics(
    @CurrentOrg() org: OrgContext,
    @Query() query: Record<string, unknown>,
  ) {
    const parsed = hostMetricsSchema.safeParse(query);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    return this.metricsService.getRedisMetrics(org.orgId, parsed.data);
  }

  @Get("database")
  async getDatabaseMetrics(
    @CurrentOrg() org: OrgContext,
    @Query() query: Record<string, unknown>,
  ) {
    const parsed = hostMetricsSchema.safeParse(query);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    return this.metricsService.getDatabaseMetrics(org.orgId, parsed.data);
  }

  @Get("postgres")
  async getPostgresMetrics(
    @CurrentOrg() org: OrgContext,
    @Query() query: Record<string, unknown>,
  ) {
    const parsed = hostMetricsSchema.safeParse(query);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    return this.metricsService.getPostgresMetrics(org.orgId, parsed.data);
  }
}
