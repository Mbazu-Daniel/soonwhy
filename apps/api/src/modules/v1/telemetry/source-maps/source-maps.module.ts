import { Module } from "@nestjs/common";
import { ApiKeysModule } from "../../identity/api-keys/api-keys.module";
import { SourceMapsService } from "./application/source-maps.service";
import { SourceMapsController } from "./presentation/source-maps.controller";
import { SourceMapUploadGuard } from "./presentation/source-map-upload.guard";

@Module({
  imports: [ApiKeysModule],
  controllers: [SourceMapsController],
  providers: [SourceMapsService, SourceMapUploadGuard],
  exports: [SourceMapsService],
})
export class SourceMapsModule {}
