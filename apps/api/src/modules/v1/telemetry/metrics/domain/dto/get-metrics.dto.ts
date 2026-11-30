import { z } from "zod";

export const getMetricsSchema = z.object({
  projectId: z.string().min(1),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  interval: z.enum(["1m", "5m", "1h", "1d"]).optional().default("5m"),
  service: z.string().optional(),
});

export type GetMetricsInput = z.infer<typeof getMetricsSchema>;

export const getMetricPercentilesSchema = z.object({
  projectId: z.string().min(1),
  metricName: z.string().min(1),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  service: z.string().optional(),
});

export type GetMetricPercentilesInput = z.infer<
  typeof getMetricPercentilesSchema
>;


export const getSummarySchema = z.object({
  projectId: z.string().min(1),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  service: z.string().optional(),
});

export type GetSummaryInput = z.infer<typeof getSummarySchema>;

export const getMetricExemplarsSchema = z.object({
  projectId: z.string().min(1),
  metricName: z.string().min(1),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  service: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export type GetMetricExemplarsInput = z.infer<typeof getMetricExemplarsSchema>;
