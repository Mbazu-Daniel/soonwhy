import { Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from "@nestjs/common";
import { ApiKeyAuthenticator, NatsService, RateLimiter, type ValidatedApiKey } from "@soonwhy/shared";
import { Metadata, Server, ServerCredentials, status, type ServerUnaryCall, type ServiceError, type sendUnaryData } from "@grpc/grpc-js";
import { decodeProtobufPayload, encodePartialSuccess } from "../parse/protobuf";
import { MAX_INGEST_BODY_BYTES } from "../pipeline/constants";
import { IngestConcurrency } from "../pipeline/concurrency";
import { IngestPublisher } from "../pipeline/publisher";
import { SIGNAL_META, parseSignal } from "../pipeline/signal-parsers";
import { IngestStats } from "../pipeline/stats";
import type { IngestSignal } from "../pipeline/types";
import { DEFAULT_GRPC_PORT, GRPC_PORT_ENV, GRPC_SHUTDOWN_GRACE_MS, SERVICE_PATHS } from "./otlp-grpc.constants";

class GrpcRejection extends Error {
  constructor(
    readonly code: status,
    message: string,
  ) {
    super(message);
  }
}

const identity = (value: Buffer): Buffer => value;

function methodFor(signal: IngestSignal) {
  return {
    path: SERVICE_PATHS[signal],
    requestStream: false,
    responseStream: false,
    requestSerialize: identity,
    requestDeserialize: identity,
    responseSerialize: identity,
    responseDeserialize: identity,
  };
}

function configuredPort(): number | undefined {
  const raw = process.env[GRPC_PORT_ENV]?.trim().toLowerCase();
  if (raw === undefined || raw === "") return DEFAULT_GRPC_PORT;
  if (raw === "0" || raw === "off" || raw === "false") return undefined;
  const port = Number(raw);
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : DEFAULT_GRPC_PORT;
}

@Injectable()
export class OtlpGrpcServer implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(OtlpGrpcServer.name);
  private readonly publisher: IngestPublisher;
  private server: Server | undefined;

  constructor(
    private readonly apiKeys: ApiKeyAuthenticator,
    private readonly rateLimiter: RateLimiter,
    private readonly nats: NatsService,
    private readonly metrics: IngestStats,
    private readonly concurrency: IngestConcurrency,
  ) {
    this.publisher = new IngestPublisher(nats, metrics);
  }

  async onModuleInit(): Promise<void> {
    const port = configuredPort();
    if (port === undefined) {
      this.logger.log(`OTLP/gRPC receiver disabled (${GRPC_PORT_ENV}=0)`);
      return;
    }
    await this.start(port);
  }

  async start(port: number): Promise<number> {
    const server = new Server({ "grpc.max_receive_message_length": MAX_INGEST_BODY_BYTES });
    const signals: IngestSignal[] = ["trace", "metric", "log"];
    for (const signal of signals) {
      server.addService({ Export: methodFor(signal) }, { Export: (call: ServerUnaryCall<Buffer, Buffer>, callback: sendUnaryData<Buffer>) => void this.export(signal, call, callback) });
    }
    const bound = await new Promise<number>((resolve, reject) => {
      server.bindAsync(`0.0.0.0:${port}`, ServerCredentials.createInsecure(), (error, boundPort) => (error ? reject(error) : resolve(boundPort)));
    });
    this.server = server;
    this.logger.log(`OTLP/gRPC receiver listening on port ${bound}`);
    return bound;
  }

  async onApplicationShutdown(): Promise<void> {
    const server = this.server;
    if (!server) return;
    this.server = undefined;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        server.forceShutdown();
        resolve();
      }, GRPC_SHUTDOWN_GRACE_MS);
      server.tryShutdown(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  private async authenticate(metadata: Metadata): Promise<ValidatedApiKey> {
    const header = metadata.get("authorization")[0];
    const result = await this.apiKeys.authenticate(typeof header === "string" ? header : undefined);
    if (!result.ok) throw new GrpcRejection(status.UNAUTHENTICATED, result.message);
    return result.key;
  }

  private async export(signal: IngestSignal, call: ServerUnaryCall<Buffer, Buffer>, callback: sendUnaryData<Buffer>): Promise<void> {
    const started = Date.now();
    let acquiredFor: string | undefined;
    try {
      const auth = await this.authenticate(call.metadata);
      if (!(await this.rateLimiter.checkRateLimit(auth.organizationId))) {
        throw new GrpcRejection(status.UNAVAILABLE, "OTLP ingestion rate limit exceeded");
      }
      if (!this.concurrency.tryAcquire(auth.organizationId)) {
        throw new GrpcRejection(status.UNAVAILABLE, "OTLP ingestion capacity is saturated");
      }
      acquiredFor = auth.organizationId;
      this.metrics.beginRequest();

      const decoded = decodeProtobufPayload(call.request, signal);
      if (!decoded) throw new GrpcRejection(status.INVALID_ARGUMENT, `Invalid OTLP ${signal} payload`);

      const { accepted, rejected } = parseSignal(signal, decoded);
      try {
        await this.publisher.publish(auth, signal, accepted);
      } catch (error) {
        this.metrics.recordError();
        this.logger.error(`Failed to publish ${signal} batch (${accepted.length} items) to NATS: ${error instanceof Error ? error.message : String(error)}`);
        throw new GrpcRejection(status.UNAVAILABLE, "Ingest queue is unavailable");
      }
      this.metrics.recordAccepted(accepted.length);
      this.metrics.recordRejected(rejected);
      this.metrics.recordLatency(Date.now() - started);

      const meta = SIGNAL_META[signal];
      callback(null, Buffer.from(encodePartialSuccess(signal, rejected, rejected > 0 ? `Rejected ${rejected} ${meta.label}` : "")));
    } catch (error) {
      if (!(error instanceof GrpcRejection)) {
        this.metrics.recordError();
        this.logger.error(`Failed to process OTLP/gRPC ${signal} request: ${error instanceof Error ? error.message : String(error)}`);
      }
      const rejection = error instanceof GrpcRejection ? error : new GrpcRejection(status.INTERNAL, `Invalid OTLP ${signal} request`);
      callback({ code: rejection.code, message: rejection.message, name: "OtlpGrpcError", details: rejection.message, metadata: new Metadata() } as ServiceError);
    } finally {
      if (acquiredFor) {
        this.metrics.endRequest();
        this.concurrency.release(acquiredFor);
      }
    }
  }
}
