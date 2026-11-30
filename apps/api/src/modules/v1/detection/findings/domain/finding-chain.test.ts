import { describe, expect, it } from "vitest";
import { buildCausalChain, strongestCause } from "./finding-chain";
import type { ChainRow } from "./finding-chain.types";
import type { DetectionEvidence } from "../../../../../common/db/schema/findings";

const link = (findingId: string, confidence: string, basis = "same-service"): DetectionEvidence => ({
  kind: "correlation",
  label: "likely-cause",
  value: "x",
  context: { findingId, confidence, basis, reason: `${basis} reason` },
});

function row(id: string, type: string, minute: number, evidence: DetectionEvidence[] = []): ChainRow {
  return { id, type, serviceName: `svc-${id}`, title: `Title ${id}`, severity: "warning", windowStart: new Date(Date.UTC(2026, 10, 23, 10, minute)), evidence };
}

const store = (rows: ChainRow[]) => async (id: string) => rows.find((entry) => entry.id === id);

describe("strongestCause", () => {
  it("picks the highest confidence link", () => {
    expect(strongestCause(row("a", "latency", 0, [link("x", "low"), link("y", "high"), link("z", "medium")]))?.findingId).toBe("y");
  });

  it("ignores malformed correlation entries and other evidence kinds", () => {
    const bad: DetectionEvidence = { kind: "correlation", label: "likely-cause", value: "x", context: { findingId: "q", confidence: "certain" } };
    const metric: DetectionEvidence = { kind: "metric", label: "m", value: 1, context: { findingId: "m", confidence: "high" } };
    expect(strongestCause(row("a", "latency", 0, [bad, metric]))).toBeUndefined();
  });
});

describe("buildCausalChain", () => {
  const redis = row("redis", "redis_pressure", 0);
  const queue = row("queue", "queue_backlog", 2, [link("redis", "medium")]);
  const webhook = row("hook", "webhook_degradation", 5, [link("queue", "high", "shared-trace")]);

  it("returns root cause first and the starting finding last, with the link into the next hop", async () => {
    const chain = await buildCausalChain(webhook, store([redis, queue, webhook]));

    expect(chain.hops.map((entry) => entry.type)).toEqual(["redis_pressure", "queue_backlog", "webhook_degradation"]);
    expect(chain.hops[0]!.leadsTo).toMatchObject({ confidence: "medium" });
    expect(chain.hops[1]!.leadsTo).toMatchObject({ confidence: "high", basis: "shared-trace" });
    expect(chain.hops[2]!.leadsTo).toBeNull();
    expect(chain.hops[0]!.startedAt).toBe("2026-11-23T10:00:00.000Z");
  });

  it("reports the weakest link as the chain confidence", async () => {
    expect((await buildCausalChain(webhook, store([redis, queue, webhook]))).confidence).toBe("medium");
  });

  it("is a single hop with no confidence when nothing is linked", async () => {
    const chain = await buildCausalChain(redis, store([redis]));
    expect(chain.hops).toHaveLength(1);
    expect(chain.confidence).toBeNull();
  });

  it("stops at a cause that cannot be loaded", async () => {
    const chain = await buildCausalChain(webhook, store([webhook]));
    expect(chain.hops.map((entry) => entry.findingId)).toEqual(["hook"]);
  });

  it("does not loop when findings point at each other", async () => {
    const a = row("a", "latency", 0, [link("b", "high")]);
    const b = row("b", "queue_backlog", 1, [link("a", "high")]);
    const chain = await buildCausalChain(a, store([a, b]));
    expect(chain.hops.map((entry) => entry.findingId)).toEqual(["b", "a"]);
  });

  it("limits how far back it walks", async () => {
    const rows = Array.from({ length: 10 }, (_, index) => row(`n${index}`, "latency", index, index < 9 ? [link(`n${index + 1}`, "high")] : []));
    const chain = await buildCausalChain(rows[0]!, store(rows));
    expect(chain.hops).toHaveLength(6);
  });
});
