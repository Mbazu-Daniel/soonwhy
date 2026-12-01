import { Module } from "@nestjs/common";
import { TelemetryModule } from "../../../../common/telemetry";
import { TelemetryErasureService } from "./application/telemetry-erasure.service";

@Module({
  imports: [TelemetryModule],
  providers: [TelemetryErasureService],
  exports: [TelemetryErasureService],
})
export class TelemetryErasureModule {}
