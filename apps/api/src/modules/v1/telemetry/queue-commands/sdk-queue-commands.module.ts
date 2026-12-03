import { Module } from "@nestjs/common";
import { ApiKeysModule } from "../../identity/api-keys/api-keys.module";
import { QueueCommandsModule } from "./queue-commands.module";
import { SdkQueueCommandsController } from "./presentation/sdk-queue-commands.controller";

@Module({
  imports: [ApiKeysModule, QueueCommandsModule],
  controllers: [SdkQueueCommandsController],
})
export class SdkQueueCommandsModule {}
