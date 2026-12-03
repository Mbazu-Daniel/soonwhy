import { afterEach, describe, expect, it, vi } from "vitest";
import { IngestPublisher } from "../src/pipeline/publisher";

const auth = { organizationId: "org-1", projectId: "project-1" } as never;

function metrics() {
  return { recordPublished: vi.fn() } as never;
}

describe("IngestPublisher", () => {
  afterEach(() => {
    delete process.env.INGEST_PUBLISH_BATCH_SIZE;
    delete process.env.INGEST_PUBLISH_CONCURRENCY;
  });

  it("supports explicitly selecting sequential publishing", async () => {
    let active = 0;
    let peak = 0;
    const nats = {
      publishWithAck: vi.fn(async () => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((resolve) => setTimeout(resolve, 2));
        active -= 1;
        return true;
      }),
    };
    process.env.INGEST_PUBLISH_BATCH_SIZE = "1";
    process.env.INGEST_PUBLISH_CONCURRENCY = "1";
    await new IngestPublisher(nats as never, metrics()).publish(auth, "trace", [{ a: 1 }, { a: 2 }]);
    expect(peak).toBe(1);
  });

  it("bounds concurrent publishing and reports all acknowledged items", async () => {
    let active = 0;
    let peak = 0;
    const nats = {
      publishWithAck: vi.fn(async () => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((resolve) => setTimeout(resolve, 2));
        active -= 1;
        return true;
      }),
    };
    process.env.INGEST_PUBLISH_BATCH_SIZE = "1";
    process.env.INGEST_PUBLISH_CONCURRENCY = "2";
    const stats = metrics();
    await new IngestPublisher(nats as never, stats).publish(auth, "trace", [{ a: 1 }, { a: 2 }, { a: 3 }, { a: 4 }]);

    expect(peak).toBe(2);
    expect(nats.publishWithAck).toHaveBeenCalledTimes(4);
    expect(stats.recordPublished).toHaveBeenCalledTimes(4);
  });
});
