import { bench, describe } from "vitest";
import { IngestPublisher } from "../src/pipeline/publisher";

const auth = { organizationId: "org-bench", projectId: "project-bench" } as never;
const items = Array.from({ length: 200 }, (_, index) => ({ index, message: "telemetry" }));

describe("IngestPublisher bounded NATS publish throughput", () => {
  for (const concurrency of [1, 2, 4, 8]) {
    bench(`concurrency ${concurrency}`, async () => {
      process.env.INGEST_PUBLISH_BATCH_SIZE = "1";
      process.env.INGEST_PUBLISH_CONCURRENCY = String(concurrency);
      const nats = {
        publishWithAck: async () => {
          await new Promise((resolve) => setTimeout(resolve, 1));
          return true;
        },
      };
      const metrics = { recordPublished: () => undefined };
      await new IngestPublisher(nats as never, metrics as never).publish(auth, "trace", items);
    }, { iterations: 3, warmupIterations: 1 });
  }
});
