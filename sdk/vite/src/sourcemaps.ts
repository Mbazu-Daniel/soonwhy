import { resolve } from "node:path";
import type { Plugin } from "vite";
import { uploadSourceMaps } from "@soonwhy/node";
import { SOURCEMAPS_PLUGIN_NAME } from "./constants.js";
import type { SoonwhySourceMapsOptions } from "./sourcemaps.types.js";

export function soonwhySourceMaps(options: SoonwhySourceMapsOptions): Plugin {
  let outDir = "";
  let warn: (message: string) => void = console.warn;
  return {
    name: SOURCEMAPS_PLUGIN_NAME,
    apply: "build",
    enforce: "post",
    config(config) {
      if (options.enabled === false || config.build?.sourcemap) return;
      return { build: { sourcemap: "hidden" } };
    },
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
      warn = (message) => config.logger.warn(message);
    },
    async closeBundle() {
      if (options.enabled === false) return;
      try {
        const result = await uploadSourceMaps({
          apiKey: options.apiKey,
          apiUrl: options.apiUrl,
          release: options.release,
          dir: outDir,
          urlPrefix: options.urlPrefix,
          deleteAfterUpload: options.deleteAfterUpload,
        });
        if (result.skipped.length > 0) warn(`[Soonwhy] Skipped ${result.skipped.length} source map(s) over the size limit.`);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (options.failOnError) throw new Error(`[Soonwhy] ${message}`);
        warn(`[Soonwhy] Source maps were not uploaded, so browser errors for release ${options.release} will stay minified. ${message}`);
      }
    },
  };
}
