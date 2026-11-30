import { Module } from "@nestjs/common";
import { TelemetryModule } from "../../../../common/telemetry";
import { SourceMapsModule } from "../../telemetry/source-maps";
import { ErrorIgnoreRulesService } from "./application/ignore-rules.service";
import { ErrorsService } from "./application/errors.service";
import { ErrorIgnoreRulesController } from "./presentation/ignore-rules.controller";

@Module({
  imports: [TelemetryModule, SourceMapsModule],
  controllers: [ErrorIgnoreRulesController],
  providers: [ErrorsService, ErrorIgnoreRulesService],
  exports: [ErrorsService],
})
export class ErrorsModule {}
