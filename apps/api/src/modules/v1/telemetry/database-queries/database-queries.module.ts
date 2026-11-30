import { Module } from "@nestjs/common";
import { TelemetryModule } from "../../../../common/telemetry";
import { DatabaseQueriesService } from "./application/database-queries.service";
import { DatabaseQueriesRepository } from "./infrastructure/database-queries.repository";
import { DatabaseQueriesController } from "./presentation/database-queries.controller";

@Module({
  imports: [TelemetryModule],
  controllers: [DatabaseQueriesController],
  providers: [DatabaseQueriesService, DatabaseQueriesRepository],
  exports: [DatabaseQueriesService],
})
export class DatabaseQueriesModule {}
