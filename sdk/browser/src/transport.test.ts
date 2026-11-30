import { describe, expect, it } from "vitest";
import { MAX_BATCH_BYTES } from "./constants.js";
import { chunkEvents } from "./transport.js";
import type { BrowserEvent } from "./types.js";

const event = (message: string): BrowserEvent => ({
  type: "error", message, severity: "high", sessionId: "s", service: "web", release: "1", breadcrumbs: [], timestamp: "2026-01-01T00:00:00.000Z",
});
const bytesOf = (chunk: BrowserEvent[]) => new TextEncoder().encode(JSON.stringify({ events: chunk })).length;

describe("chunkEvents byte budget", () => {
  it("keeps every request within the byte limit even for multi-byte text", () => {
    const events = Array.from({ length: 40 }, (_, index) => event(`${index}${"漢字😀".repeat(300)}`));
    for (const chunk of chunkEvents(events)) expect(bytesOf(chunk)).toBeLessThanOrEqual(MAX_BATCH_BYTES);
  });

  it("keeps every request within the byte limit for plain ASCII", () => {
    const events = Array.from({ length: 200 }, (_, index) => event(`${index}${"a".repeat(1500)}`));
    for (const chunk of chunkEvents(events)) expect(bytesOf(chunk)).toBeLessThanOrEqual(MAX_BATCH_BYTES);
  });

  it("loses no event that fits the limit", () => {
    const events = Array.from({ length: 120 }, (_, index) => event(`message ${index}`));
    expect(chunkEvents(events).flat()).toHaveLength(120);
  });
});
