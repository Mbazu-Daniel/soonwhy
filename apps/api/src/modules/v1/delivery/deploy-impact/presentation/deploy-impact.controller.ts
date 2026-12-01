import { Controller, Get, Param, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { CurrentOrg, OrgContext } from "../../../../../common/decorators/current-org.decorator";
import { TenantGuard } from "../../../../../common/middleware/tenant-context.guard";
import { DEFAULT_WINDOW_MINUTES } from "../domain/deploy-impact.constants";
import { DeployImpactService } from "../application/deploy-impact.service";

@UseGuards(TenantGuard)
@ApiTags("deployments")
@ApiBearerAuth()
@Controller("projects/:projectId/deployments/:deploymentId/impact")
export class DeployImpactController {
  constructor(private readonly service: DeployImpactService) {}

  @ApiOperation({
    summary: "Deploy impact",
    description:
      "Compares the window before a deployment with the window after it and returns a verdict: regression, changed, clean or insufficient_data.",
  })
  @Get()
  impact(
    @CurrentOrg() org: OrgContext,
    @Param("projectId") projectId: string,
    @Param("deploymentId") deploymentId: string,
    @Query("windowMinutes") windowMinutes?: string,
  ) {
    const parsed = Number(windowMinutes);
    return this.service.impact(
      { orgId: org.orgId, projectId },
      deploymentId,
      Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_WINDOW_MINUTES,
    );
  }
}
