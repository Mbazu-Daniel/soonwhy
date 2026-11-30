import { Module } from "@nestjs/common";
import { DeployImpactService } from "./application/deploy-impact.service";
import { DeployImpactRepository } from "./infrastructure/deploy-impact.repository";
import { DeployImpactController } from "./presentation/deploy-impact.controller";

@Module({
  controllers: [DeployImpactController],
  providers: [DeployImpactService, DeployImpactRepository],
})
export class DeployImpactModule {}
