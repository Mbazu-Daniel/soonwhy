import { z } from "zod";
import { DEFAULT_LIMIT, DEFAULT_SORT, MAX_LIMIT, QUERY_SORTS } from "../database-queries.constants";

const window = {
  projectId: z.string().min(1),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  system: z.string().min(1).max(100).optional(),
  service: z.string().min(1).max(200).optional(),
};

export const getDatabaseQueriesSchema = z.object({
  ...window,
  sort: z.enum(QUERY_SORTS).default(DEFAULT_SORT),
  limit: z.coerce.number().int().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
  search: z.string().trim().min(1).max(200).optional(),
});

export const getDatabaseQueryDetailSchema = z.object(window);

export type GetDatabaseQueriesInput = z.infer<typeof getDatabaseQueriesSchema>;
export type GetDatabaseQueryDetailInput = z.infer<typeof getDatabaseQueryDetailSchema>;
