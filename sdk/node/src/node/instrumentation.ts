import { createRequire } from "node:module";
import type { ResolvedNodeSdkOptions } from "./config.types.js";
import { sanitizeRedisStatement } from "../security.js";
import { sanitizeSpan } from "./span-sanitizer.js";
import { type SpanLike } from "./span-sanitizer.types.js";
import type { OTelRuntime } from "./instrumentation.types.js";

import type { ServerResponse } from "node:http";
import { captureBodies } from "./body-capture.js";
import { DEFAULT_MAX_BODY_BYTES } from "./body-capture.constants.js";
import type { BodyCaptureOptions, BodySpan } from "./body-capture.types.js";

function isServerResponse(value: unknown): value is ServerResponse {
  return typeof value === "object" && value !== null && "req" in value && typeof (value as ServerResponse).end === "function";
}

const require = createRequire(import.meta.url);

interface NodeSdkModule {
  NodeSDK: new (configuration: Record<string, unknown>) => {
    start(): void;
    shutdown(): Promise<void>;
  };
}

interface TraceExporterModule {
  OTLPTraceExporter: new (options: {
    url: string;
    headers: Record<string, string>;
    timeoutMillis: number;
  }) => {
    export(spans: SpanLike[], resultCallback: (result: unknown) => void): void;
    shutdown(): Promise<void>;
  };
}

interface AutoInstrumentationModule {
  getNodeAutoInstrumentations(
    configuration?: Record<string, Record<string, unknown>>,
  ): unknown;
}

interface ResourceModule {
  defaultResource(): { merge(other: unknown): unknown };
  resourceFromAttributes(attributes: Record<string, unknown>): unknown;
}

interface SamplerModule {
  AlwaysOffSampler: new () => unknown;
  AlwaysOnSampler: new () => unknown;
  TraceIdRatioBasedSampler: new (ratio: number) => unknown;
}

export function createOpenTelemetryRuntime(
  options: ResolvedNodeSdkOptions,
): OTelRuntime {
  const resources = require("@opentelemetry/resources") as ResourceModule;
  const sdkModule = require("@opentelemetry/sdk-node") as NodeSdkModule;
  const exporterModule =
    require("@opentelemetry/exporter-trace-otlp-proto") as TraceExporterModule;
  const autoInstrumentationModule =
    require("@opentelemetry/auto-instrumentations-node") as AutoInstrumentationModule;

  const resource = resources.defaultResource().merge(
    resources.resourceFromAttributes({
      "service.name": options.serviceName,
      ...(options.serviceVersion
        ? { "service.version": options.serviceVersion }
        : {}),
      ...(options.environment
        ? { "deployment.environment.name": options.environment }
        : {}),
      ...(options.deployment
        ? { "deployment.version": options.deployment }
        : {}),
      ...options.resourceAttributes,
    }),
  );

  const exporter = new exporterModule.OTLPTraceExporter({
    url: `${options.endpoint}/traces`,
    headers: {
      authorization: `Bearer ${options.apiKey}`,
    },
    timeoutMillis: options.timeoutMs,
  });
  const exportSpans = exporter.export.bind(exporter);
  exporter.export = (spans, resultCallback) => {
    for (const span of spans) sanitizeSpan(span, options);
    exportSpans(spans, resultCallback);
  };

  const instrumentations =
    autoInstrumentationModule.getNodeAutoInstrumentations(
      buildInstrumentationConfig(options.instrumentations, bodyCaptureFor(options)),
    );

  const sdk = new sdkModule.NodeSDK({
    resource,
    traceExporter: exporter,
    instrumentations,
    sampler: createSampler(options),
  });

  return { sdk, exporter, resource: resource as OTelRuntime["resource"] };
}

function bodyCaptureFor(options: ResolvedNodeSdkOptions): BodyCaptureOptions | undefined {
  const requested = options.captureBodies;
  if (!requested) return undefined;
  const maxBytes = typeof requested === "object" && requested.maxBytes ? requested.maxBytes : DEFAULT_MAX_BODY_BYTES;
  return { maxBytes, maxAttributeValueLength: options.maxAttributeValueLength };
}

export function buildInstrumentationConfig(
  requested: ResolvedNodeSdkOptions["instrumentations"],
  bodies?: BodyCaptureOptions,
): Record<string, Record<string, unknown>> {
  const config: Record<string, Record<string, unknown>> = {
    "@opentelemetry/instrumentation-http": {
      enabled: requested.http,
      ...(bodies
        ? { responseHook: (span: BodySpan, response: unknown) => {
            if (isServerResponse(response)) captureBodies(span, response, bodies);
          } }
        : {}),
    },
    "@opentelemetry/instrumentation-express": { enabled: requested.express },
    "@opentelemetry/instrumentation-nestjs-core": { enabled: requested.nestjs },
    "@opentelemetry/instrumentation-pg": {
      enabled: requested.postgres,
      enhancedDatabaseReporting: false,
    },
    "@opentelemetry/instrumentation-redis": {
      enabled: requested.redis,
      dbStatementSerializer: sanitizeRedisStatement,
    },
    "@opentelemetry/instrumentation-ioredis": {
      enabled: requested.ioredis,
      dbStatementSerializer: sanitizeRedisStatement,
    },
    "@opentelemetry/instrumentation-undici": { enabled: requested.http },
  };

  for (const name of [
    "amqplib",
    "aws-lambda",
    "aws-sdk",
    "bunyan",
    "cassandra-driver",
    "connect",
    "cucumber",
    "dataloader",
    "dns",
    "fs",
    "generic-pool",
    "graphql",
    "grpc",
    "hapi",
    "kafkajs",
    "knex",
    "koa",
    "lru-memoizer",
    "memcached",
    "mongodb",
    "mongoose",
    "mysql",
    "mysql2",
    "net",
    "pino",
    "restify",
    "runtime-node",
    "socket.io",
    "winston",
  ]) {
    config[`@opentelemetry/instrumentation-${name}`] = { enabled: false };
  }

  return config;
}

function createSampler(options: ResolvedNodeSdkOptions): unknown {
  const samplers = require("@opentelemetry/sdk-trace-base") as SamplerModule;

  switch (options.sampling.type) {
    case "always_off":
      return new samplers.AlwaysOffSampler();
    case "ratio":
      return new samplers.TraceIdRatioBasedSampler(options.sampling.ratio);
    case "always_on":
      return new samplers.AlwaysOnSampler();
  }
}

export function supportedInstrumentations(): readonly string[] {
  return ["http", "express", "nestjs", "postgres", "redis", "ioredis"];
}
