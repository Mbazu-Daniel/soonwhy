import { afterEach, describe, expect, it, vi } from "vitest";
import { Client, Metadata, credentials, status, type ServiceError } from "@grpc/grpc-js";
import { OtlpGrpcServer } from "../src/grpc/otlp-grpc.server";
import { SERVICE_PATHS } from "../src/grpc/otlp-grpc.constants";
import { encodeTraceRequestForTest } from "../src/parse/protobuf";

const key = { projectId: "p1", organizationId: "o1", scopes: ["ingest"], captureSettings: {} };

const stats = () => ({
  beginRequest: vi.fn(),
  endRequest: vi.fn(),
  recordAccepted: vi.fn(),
  recordRejected: vi.fn(),
  recordLatency: vi.fn(),
  recordError: vi.fn(),
  recordPublished: vi.fn(),
});

function build(overrides: { authenticate?: unknown; rateLimit?: boolean; acquire?: boolean; publish?: unknown } = {}) {
  const apiKeys = { authenticate: vi.fn(overrides.authenticate as never ?? (async (authorization?: string) => (authorization === "Bearer good" ? { ok: true, key } : { ok: false, reason: "invalid", message: "Invalid or expired API key" }))) };
  const nats = { publishWithAck: vi.fn(overrides.publish as never ?? (async () => true)) };
  const concurrency = { tryAcquire: vi.fn().mockReturnValue(overrides.acquire ?? true), release: vi.fn() };
  const metrics = stats();
  const server = new OtlpGrpcServer(apiKeys as never, { checkRateLimit: vi.fn().mockResolvedValue(overrides.rateLimit ?? true) } as never, nats as never, metrics as never, concurrency as never);
  return { server, apiKeys, nats, concurrency, metrics };
}

const traceRequest = encodeTraceRequestForTest({
  resourceSpans: [
    {
      resource: { attributes: [{ key: "service.name", value: { stringValue: "checkout" } }] },
      scopeSpans: [
        {
          spans: [
            {
              traceId: Buffer.from("0123456789abcdef0123456789abcdef", "hex"),
              spanId: Buffer.from("0123456789abcdef", "hex"),
              name: "GET /pay",
              kind: 2,
              startTimeUnixNano: "1760000000000000000",
              endTimeUnixNano: "1760000000100000000",
            },
          ],
        },
      ],
    },
  ],
});

function call(port: number, path: string, body: Uint8Array, authorization?: string): Promise<{ error?: ServiceError; response?: Buffer }> {
  const client = new Client(`127.0.0.1:${port}`, credentials.createInsecure());
  const metadata = new Metadata();
  if (authorization) metadata.set("authorization", authorization);
  return new Promise((resolve) => {
    client.makeUnaryRequest(path, (value: Buffer) => value, (value: Buffer) => value, Buffer.from(body), metadata, (error, response) => {
      client.close();
      resolve({ error: error ?? undefined, response: response ?? undefined });
    });
  });
}

let running: OtlpGrpcServer | undefined;
afterEach(async () => {
  await running?.onApplicationShutdown();
  running = undefined;
});

describe("OTLP/gRPC receiver", () => {
  it("accepts a trace export with a valid key and publishes it for the key's project", async () => {
    const { server, nats, metrics } = build();
    running = server;
    const port = await server.start(0);

    const { error, response } = await call(port, SERVICE_PATHS.trace, traceRequest, "Bearer good");

    expect(error).toBeUndefined();
    expect(response?.length).toBe(0);
    expect(nats.publishWithAck).toHaveBeenCalledTimes(1);
    expect(nats.publishWithAck.mock.calls[0]?.[0]).toBe("ingest.p1.trace");
    const batch = JSON.parse(new TextDecoder().decode(nats.publishWithAck.mock.calls[0]?.[1] as Uint8Array));
    expect(batch).toMatchObject({ signal: "trace", projectId: "p1", organizationId: "o1" });
    expect(batch.items).toHaveLength(1);
    expect(metrics.recordAccepted).toHaveBeenCalledWith(1);
  });

  it("rejects a missing or wrong key as UNAUTHENTICATED without publishing", async () => {
    const { server, nats } = build();
    running = server;
    const port = await server.start(0);

    expect((await call(port, SERVICE_PATHS.trace, traceRequest)).error?.code).toBe(status.UNAUTHENTICATED);
    expect((await call(port, SERVICE_PATHS.trace, traceRequest, "Bearer nope")).error?.code).toBe(status.UNAUTHENTICATED);
    expect(nats.publishWithAck).not.toHaveBeenCalled();
  });

  it("answers a rate-limited or saturated request with UNAVAILABLE so exporters retry", async () => {
    for (const overrides of [{ rateLimit: false }, { acquire: false }]) {
      const { server, nats } = build(overrides);
      const port = await server.start(0);

      const { error } = await call(port, SERVICE_PATHS.trace, traceRequest, "Bearer good");

      expect(error?.code).toBe(status.UNAVAILABLE);
      expect(nats.publishWithAck).not.toHaveBeenCalled();
      await server.onApplicationShutdown();
    }
  });

  it("answers an unreachable queue with UNAVAILABLE and releases its concurrency slot", async () => {
    const { server, concurrency, metrics } = build({ publish: async () => false });
    running = server;
    const port = await server.start(0);

    const { error } = await call(port, SERVICE_PATHS.trace, traceRequest, "Bearer good");

    expect(error?.code).toBe(status.UNAVAILABLE);
    expect(concurrency.release).toHaveBeenCalledWith("o1");
    expect(metrics.endRequest).toHaveBeenCalledTimes(1);
  });

  it("rejects bytes that are not an OTLP message as INVALID_ARGUMENT", async () => {
    const { server, nats } = build();
    running = server;
    const port = await server.start(0);

    const { error } = await call(port, SERVICE_PATHS.trace, Buffer.from([0xff, 0xff, 0xff, 0x01]), "Bearer good");

    expect(error?.code).toBe(status.INVALID_ARGUMENT);
    expect(nats.publishWithAck).not.toHaveBeenCalled();
  });

  it("serves logs and metrics on their own services", async () => {
    const { server } = build();
    running = server;
    const port = await server.start(0);

    expect((await call(port, SERVICE_PATHS.metric, Buffer.alloc(0), "Bearer good")).error).toBeUndefined();
    expect((await call(port, SERVICE_PATHS.log, Buffer.alloc(0), "Bearer good")).error).toBeUndefined();
  });
});
