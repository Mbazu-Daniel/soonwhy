import { describe, expect, it } from "vitest";
import { linkCrossSystemFindings, withCauseEvidence } from "./detection.causal-links";
import type { DetectionFinding, FindingType } from "./detection.types";

let counter = 0;
function finding(type: FindingType, serviceName: string, overrides: Partial<DetectionFinding> = {}): DetectionFinding {
  counter += 1;
  return {
    id: `f${counter}`,
    projectId: "p1",
    serviceName,
    type,
    severity: "warning",
    title: `${type} on ${serviceName}`,
    description: "",
    observedValue: 1,
    threshold: 1,
    unit: "",
    window: { start: new Date("2026-11-23T10:00:00Z"), end: new Date("2026-11-23T10:15:00Z") },
    evidence: [],
    ...overrides,
  };
}

describe("linkCrossSystemFindings", () => {
  it("links an infrastructure finding to a queue finding on the same service as a medium link", () => {
    const redis = finding("redis_degradation", "worker");
    const backlog = finding("queue_backlog", "worker");

    const [link] = linkCrossSystemFindings([redis, backlog]);

    expect(link).toMatchObject({ confidence: "medium", basis: "same-service" });
    expect(link!.cause.id).toBe(redis.id);
    expect(link!.effect.id).toBe(backlog.id);
  });

  it("prefers a shared trace over a same-service link", () => {
    const trace = { kind: "trace" as const, label: "t", value: 1, context: { traceId: "trace-1" } };
    const near = finding("redis_degradation", "worker");
    const shared = finding("database_timeout", "api", { evidence: [trace] });
    const effect = finding("latency", "worker", { evidence: [trace] });

    const links = linkCrossSystemFindings([near, shared, effect]);

    expect(links[0]).toMatchObject({ confidence: "high", basis: "shared-trace" });
    expect(links[0]!.cause.id).toBe(shared.id);
  });

  it("falls back to one low-confidence link when nothing else connects the findings", () => {
    const redis = finding("redis_degradation", "api");
    const webhook = finding("webhook_degradation", "webhook:hooks.example.com");

    const links = linkCrossSystemFindings([redis, webhook]);

    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ confidence: "low", basis: "same-window" });
  });

  it("builds the whole chain infra to queue to webhook", () => {
    const redis = finding("redis_degradation", "api");
    const backlog = finding("queue_backlog", "worker");
    const webhook = finding("webhook_degradation", "webhook:hooks.example.com");

    const links = linkCrossSystemFindings([redis, backlog, webhook]);
    const pairs = links.map((link) => `${link.cause.type}>${link.effect.type}`);

    expect(pairs).toContain("redis_degradation>queue_backlog");
    expect(pairs).toContain("queue_backlog>webhook_degradation");
  });

  it("never links a finding to itself or an effect to an earlier layer", () => {
    const webhook = finding("webhook_degradation", "api");
    const redis = finding("redis_degradation", "api");

    const links = linkCrossSystemFindings([webhook, redis]);

    expect(links.every((link) => link.cause.id !== link.effect.id)).toBe(true);
    expect(links.map((link) => link.effect.type)).toEqual(["webhook_degradation"]);
  });

  it("ignores finding types outside the layers", () => {
    expect(linkCrossSystemFindings([finding("secret_in_logs", "api"), finding("queue_backlog", "api")])).toEqual([]);
  });

  it("keeps at most two causes per effect", () => {
    const causes = [finding("redis_degradation", "worker"), finding("runtime_degradation", "worker"), finding("database_timeout", "worker")];
    const effect = finding("queue_backlog", "worker");

    expect(linkCrossSystemFindings([...causes, effect])).toHaveLength(2);
  });
});

describe("withCauseEvidence", () => {
  it("adds one correlation item per cause and replaces stale ones", () => {
    const redis = finding("redis_degradation", "worker");
    const stale = { kind: "correlation" as const, label: "likely-cause", value: "old", context: {} };
    const backlog = finding("queue_backlog", "worker", { evidence: [stale] });
    const links = linkCrossSystemFindings([redis, backlog]);

    const evidence = withCauseEvidence(backlog, links);

    expect(evidence.filter((item) => item.kind === "correlation")).toHaveLength(1);
    expect(evidence.at(-1)).toMatchObject({ label: "likely-cause", value: redis.title, context: { findingId: redis.id, confidence: "medium" } });
  });

  it("labels low-confidence links as possible causes", () => {
    const redis = finding("redis_degradation", "api");
    const webhook = finding("webhook_degradation", "webhook:x");
    const evidence = withCauseEvidence(webhook, linkCrossSystemFindings([redis, webhook]));

    expect(evidence.at(-1)!.label).toBe("possible-cause");
  });
});
