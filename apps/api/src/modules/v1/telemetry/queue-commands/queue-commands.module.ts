import { Module } from "@nestjs/common";
import { ProjectsModule } from "../../identity/projects/projects.module";
import { QueueCommandsService } from "./application/queue-commands.service";
import { QueueCommandsController } from "./presentation/queue-commands.controller";

@Module({
  imports: [ProjectsModule],
  controllers: [QueueCommandsController],
  providers: [QueueCommandsService],
  exports: [QueueCommandsService],
})
export class QueueCommandsModule {}
