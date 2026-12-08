import { afterEach, describe, expect, it, vi } from "vitest";
import { QuickwitService } from "./service";

afterEach(() => vi.unstubAllGlobals());

describe("QuickwitService.ensureIndex", () => {
  it("syncs field mappings and commit timeout with one config read and write", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        index_config: {
          index_id: "telemetry-logs",
          doc_mapping: {
            doc_mapping_uid: "stale-uid",
            field_mappings: [{ name: "timestamp", type: "datetime" }],
          },
          indexing_settings: { commit_timeout_secs: 10, merge_policy: { type: "stable_log" } },
          retention: { period: "30 days" },
        },
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const service = new QuickwitService();

    await service.ensureIndex("telemetry-logs", {
      doc_mapping: { field_mappings: [
        { name: "timestamp", type: "datetime" },
        { name: "service", type: "text", tokenizer: "raw" },
      ] },
      indexing_settings: { commit_timeout_secs: 60 },
    }, new Set(["telemetry-logs"]));

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
      ["http://localhost:7280/api/v1/indexes/telemetry-logs", "GET"],
      ["http://localhost:7280/api/v1/indexes/telemetry-logs", "PUT"],
    ]);
    const update = JSON.parse(fetchMock.mock.calls[1]![1]?.body as string);
    expect(update.doc_mapping.doc_mapping_uid).toBeUndefined();
    expect(update.doc_mapping.field_mappings).toEqual([
      { name: "timestamp", type: "datetime" },
      { name: "service", type: "text", tokenizer: "raw" },
    ]);
    expect(update.indexing_settings).toEqual({
      commit_timeout_secs: 60,
      merge_policy: { type: "stable_log" },
    });
    expect(update.retention).toEqual({ period: "30 days" });
  });

  it("skips the config write when requested values already match", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({
      index_config: {
        doc_mapping: { field_mappings: [{ name: "service", type: "text", tokenizer: "raw" }] },
        indexing_settings: { commit_timeout_secs: 60 },
      },
    }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const service = new QuickwitService();

    await service.ensureIndex("telemetry-logs", {
      doc_mapping: { field_mappings: [{ name: "service", type: "text", tokenizer: "raw" }] },
      indexing_settings: { commit_timeout_secs: 60 },
    }, new Set(["telemetry-logs"]));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe("GET");
  });
});
