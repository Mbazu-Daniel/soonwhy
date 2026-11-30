import { Body, Controller, HttpCode, HttpStatus, Post, UploadedFiles, UseGuards, UseInterceptors } from "@nestjs/common";
import { FilesInterceptor } from "@nestjs/platform-node";
import { Throttle } from "@nestjs/throttler";
import type { ValidatedApiKey } from "@soonwhy/shared";
import { INGEST_THROTTLE } from "../../../../../common/throttling/throttling.constants";
import { SourceMapsService } from "../application/source-maps.service";
import { MAX_MAP_BYTES, MAX_UPLOAD_FILES } from "../domain/source-map.constants";
import type { UploadedMapFile } from "../domain/source-map.types";
import { SourceMapUploadGuard, UploadKey } from "./source-map-upload.guard";

interface UploadBody {
  release?: string;
  paths?: string | string[];
}

@Controller("source-maps")
export class SourceMapsController {
  constructor(private readonly sourceMaps: SourceMapsService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @Throttle(INGEST_THROTTLE)
  @UseGuards(SourceMapUploadGuard)
  @UseInterceptors(FilesInterceptor("files", MAX_UPLOAD_FILES, { limits: { fileSize: MAX_MAP_BYTES, files: MAX_UPLOAD_FILES } }))
  async upload(
    @UploadKey() key: ValidatedApiKey,
    @UploadedFiles() files: UploadedMapFile[] = [],
    @Body() body: UploadBody,
  ) {
    const paths = body.paths === undefined ? [] : Array.isArray(body.paths) ? body.paths : [body.paths];
    return this.sourceMaps.upload({ orgId: key.organizationId, projectId: key.projectId }, body.release ?? "", paths, files);
  }
}
