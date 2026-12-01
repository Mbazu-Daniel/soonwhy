import { BadRequestException, Controller, Get, Param, Query, UseGuards } from "@nestjs/common";
import { DatabaseQueriesService } from "../application/database-queries.service";
import { getDatabaseQueriesSchema, getDatabaseQueryDetailSchema } from "../domain/dto";
import { FINGERPRINT_PATTERN } from "../domain/database-queries.constants";
import { CurrentOrg, OrgContext } from "../../../../../common/decorators/current-org.decorator";
import { TenantGuard } from "../../../../../common/middleware/tenant-context.guard";

@UseGuards(TenantGuard)
@Controller("database/queries")
export class DatabaseQueriesController {
  constructor(private readonly service: DatabaseQueriesService) {}

  @Get()
  async getQueries(@CurrentOrg() org: OrgContext, @Query() query: Record<string, unknown>) {
    const parsed = getDatabaseQueriesSchema.safeParse(query);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    return this.service.getQueries(org.orgId, parsed.data);
  }

  @Get(":fingerprint")
  async getQueryDetail(
    @CurrentOrg() org: OrgContext,
    @Param("fingerprint") fingerprint: string,
    @Query() query: Record<string, unknown>,
  ) {
    if (!FINGERPRINT_PATTERN.test(fingerprint)) throw new BadRequestException("Not a query fingerprint");
    const parsed = getDatabaseQueryDetailSchema.safeParse(query);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    return this.service.getQueryDetail(org.orgId, fingerprint, parsed.data);
  }
}
