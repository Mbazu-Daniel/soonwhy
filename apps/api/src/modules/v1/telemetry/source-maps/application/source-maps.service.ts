import { BadRequestException, Injectable } from "@nestjs/common";
import { MAX_FILES_PER_RELEASE, MAX_MAPS_PER_RESOLVE } from "../domain/source-map.constants";
import { prepareUpload } from "../domain/source-map-upload";
import type { SourceMapScope, UploadedMapFile } from "../domain/source-map.types";
import { findMapPath } from "../domain/bundle-path";
import { countReleaseMaps, listMapPaths, loadMaps, saveMaps } from "../infrastructure/source-maps.store";

@Injectable()
export class SourceMapsService {
  async upload(scope: SourceMapScope, release: string, paths: string[], files: UploadedMapFile[]): Promise<{ stored: number }> {
    const maps = prepareUpload(release, paths, files);
    const name = release.trim();
    const existing = await countReleaseMaps(scope, name);
    if (existing + maps.length > MAX_FILES_PER_RELEASE) {
      throw new BadRequestException(`a release can hold at most ${MAX_FILES_PER_RELEASE} source maps`);
    }
    await saveMaps(scope, name, maps);
    return { stored: maps.length };
  }

  async forRelease(scope: SourceMapScope, release: string, urls: readonly string[]): Promise<Map<string, string>> {
    const paths = await listMapPaths(scope, release);
    if (paths.length === 0) return new Map();
    const available = new Map(paths.map((path) => [path, ""]));
    const needed = new Set<string>();
    for (const url of urls) {
      const path = findMapPath(url, available);
      if (path) needed.add(path);
      if (needed.size >= MAX_MAPS_PER_RESOLVE) break;
    }
    return loadMaps(scope, release, [...needed]);
  }
}
