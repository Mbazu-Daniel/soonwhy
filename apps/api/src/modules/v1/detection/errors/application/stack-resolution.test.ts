import { describe, expect, it, vi } from "vitest";
import { resolveDetailStacks } from "./stack-resolution";
import type { ErrorGroupDetail, ErrorOccurrence } from "../domain/error.types";

const mapFor = (source: string) => JSON.stringify({ version: 3, sources: [source], sourcesContent: ["const x = 1;"], names: [], mappings: "AAAA" });
const stackAt = (file: string) => `Error: x\n    at a (https://cdn.example.com/assets/${file}:1:1)`;

const occurrence = (release: string, file: string, traceId = ""): ErrorOccurrence => ({
  id: release, timestamp: "2026-11-14T10:00:00.000Z", level: "error", message: "x", traceId, spanId: "",
  stackTrace: stackAt(file), release, frames: [], breadcrumbs: [], attributes: {},
});

const detail = (occurrences: ErrorOccurrence[], extra: Partial<ErrorGroupDetail> = {}): ErrorGroupDetail =>
  ({ traceId: "", exception: stackAt("main.js"), traceException: null, exceptionFrames: [], occurrences, ...extra }) as never;

describe("resolveDetailStacks", () => {
  it("resolves each occurrence with the maps of its own release", async () => {
    const load = vi.fn(async (release: string) => new Map([["assets/main.js", mapFor(`src/${release}.ts`)]]));
    const result = await resolveDetailStacks(detail([occurrence("1.0", "main.js"), occurrence("2.0", "main.js")]), load);
    expect(result.occurrences.map((item) => item.frames[0]?.source)).toEqual(["src/1.0.ts", "src/2.0.ts"]);
    expect(result.occurrences[0]!.stackTrace).toContain("src/1.0.ts:1:1");
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("loads each release once", async () => {
    const load = vi.fn(async () => new Map([["assets/main.js", mapFor("src/a.ts")]]));
    await resolveDetailStacks(detail([occurrence("1.0", "main.js"), occurrence("1.0", "main.js")]), load);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("resolves the group stack and trace exception using the lead occurrence", async () => {
    const load = async () => new Map([["assets/main.js", mapFor("src/a.ts")]]);
    const result = await resolveDetailStacks(
      detail([occurrence("1.0", "main.js", "t1")], {
        traceId: "t1",
        traceException: { type: "Error", message: "x", stacktrace: stackAt("main.js"), spanName: "s", spanId: "1" },
      }),
      load,
    );
    expect(result.exception).toContain("src/a.ts:1:1");
    expect(result.traceException!.stacktrace).toContain("src/a.ts:1:1");
    expect(result.exceptionFrames[0]!.context!.text).toBe("const x = 1;");
  });

  it("returns the detail untouched when the release has no maps", async () => {
    const input = detail([occurrence("1.0", "main.js")]);
    expect(await resolveDetailStacks(input, async () => new Map())).toBe(input);
  });

  it("returns the detail untouched when occurrences carry no release", async () => {
    const load = vi.fn();
    const input = detail([occurrence("", "main.js")]);
    expect(await resolveDetailStacks(input, load)).toBe(input);
    expect(load).not.toHaveBeenCalled();
  });

  it("keeps the raw stack when loading maps fails", async () => {
    const input = detail([occurrence("1.0", "main.js")]);
    expect(await resolveDetailStacks(input, async () => { throw new Error("db down"); })).toBe(input);
  });
  it("asks only for the script urls its stacks mention", async () => {
    const load = vi.fn(async (_release: string, _urls: string[]) => new Map<string, string>());
    await resolveDetailStacks(detail([occurrence("1.0", "main.js"), occurrence("1.0", "other.js")]), load);
    expect(load).toHaveBeenCalledWith("1.0", expect.arrayContaining([
      "https://cdn.example.com/assets/main.js",
      "https://cdn.example.com/assets/other.js",
    ]));
    expect(load.mock.calls[0]![1]).toHaveLength(2);
  });
});
