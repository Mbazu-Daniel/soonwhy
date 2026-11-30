#!/usr/bin/env node
import { parseArgs } from "node:util";
import { uploadSourceMaps } from "./sourcemaps.js";

const USAGE = `Usage: soonwhy-sourcemaps upload --release <name> --dir <build dir> [options]

Options:
  --api-url <url>      Soonwhy API origin (or SOONWHY_API_URL)
  --url-prefix <path>  Prefix added to each bundle path, for example "static"
  --delete             Delete the .map files after a successful upload
Environment:
  SOONWHY_API_KEY      A key with the sourcemaps:write scope`;

async function main(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      release: { type: "string" },
      dir: { type: "string" },
      "api-url": { type: "string" },
      "url-prefix": { type: "string" },
      delete: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help || positionals[0] !== "upload") {
    console.log(USAGE);
    return values.help ? 0 : 1;
  }
  const apiKey = process.env.SOONWHY_API_KEY ?? "";
  const apiUrl = values["api-url"] ?? process.env.SOONWHY_API_URL ?? "";
  if (!values.release || !values.dir || !apiKey || !apiUrl) {
    console.error("Missing --release, --dir, SOONWHY_API_KEY or the API url (--api-url / SOONWHY_API_URL).\n");
    console.error(USAGE);
    return 1;
  }
  const result = await uploadSourceMaps({
    apiKey,
    apiUrl,
    release: values.release,
    dir: values.dir,
    urlPrefix: values["url-prefix"],
    deleteAfterUpload: values.delete,
  });
  console.log(`Uploaded ${result.uploaded} source map(s) for release ${values.release}.`);
  if (result.skipped.length > 0) console.warn(`Skipped ${result.skipped.length} map(s) over the size limit: ${result.skipped.join(", ")}`);
  if (result.deleted > 0) console.log(`Deleted ${result.deleted} map file(s).`);
  return 0;
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  },
);
