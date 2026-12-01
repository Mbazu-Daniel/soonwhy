import { createServer, type Server } from "node:http";
import { gunzipSync } from "node:zlib";
import type { AddressInfo } from "node:net";
import { decodeProtobufPayload } from "../../../../packages/ingest/src/parse/protobuf";
import { parseSignal } from "../../../../packages/ingest/src/pipeline/signal-parsers";
import type { OtlpSink, SinkRequest } from "./otlp-sink.types.test-support";

const SIGNAL_BY_PATH: Record<string, SinkRequest["signal"]> = { "/v1/traces": "trace", "/v1/metrics": "metric", "/v1/logs": "log" };

export async function startOtlpSink(): Promise<OtlpSink> {
  const requests: SinkRequest[] = [];
  const server: Server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const signal = SIGNAL_BY_PATH[request.url ?? ""];
      const body = Buffer.concat(chunks);
      const decoded = request.headers["content-encoding"] === "gzip" ? gunzipSync(body) : body;
      const raw = signal ? decodeProtobufPayload(decoded, signal) : null;
      if (signal && raw) requests.push({ signal, items: parseSignal(signal, raw).items as unknown as Array<Record<string, unknown>>, authorization: String(request.headers.authorization ?? "") });
      response.writeHead(200, { "content-type": "application/x-protobuf" }).end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    endpoint: `http://127.0.0.1:${port}/v1`,
    requests,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
