import { Module } from "@nestjs/common";
import { TelemetryModule } from "../../../../common/telemetry/telemetry.module";
import { DeployImpactService } from "./application/deploy-impact.service";
import { DeployImpactRepository } from "./infrastructure/deploy-impact.repository";
import { DeployImpactController } from "./presentation/deploy-impact.controller";

@Module({
  imports: [TelemetryModule],
  controllers: [DeployImpactController],
  providers: [DeployImpactService, DeployImpactRepository],
})
export class DeployImpactModule {}
