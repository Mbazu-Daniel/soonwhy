import { describe, expect, it } from "vitest";
import { normalizeBundlePath } from "./bundle-path";
import { resolveStack } from "./source-map-resolver";

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function vlq(value: number): string {
  let rest = value < 0 ? (-value << 1) | 1 : value << 1;
  let out = "";
  do {
    let digit = rest & 31;
    rest >>>= 5;
    if (rest > 0) digit |= 32;
    out += B64[digit];
  } while (rest > 0);
  return out;
}

type Segment = [genCol: number, srcLine: number, srcCol: number, name?: number];

function mappings(segments: Segment[]): string {
  let prevCol = 0;
  let prevLine = 0;
  let prevSrcCol = 0;
  let prevName = 0;
  return segments
    .map(([genCol, srcLine, srcCol, name]) => {
      const parts = [genCol - prevCol, 0, srcLine - prevLine, srcCol - prevSrcCol];
      prevCol = genCol;
      prevLine = srcLine;
      prevSrcCol = srcCol;
      if (name !== undefined) {
        parts.push(name - prevName);
        prevName = name;
      }
      return parts.map(vlq).join("");
    })
    .join(",");
}

const ORIGINAL = [
  "import { price } from './price';",
  "export function checkout(cart) {",
  "  if (!cart.items.length) {",
  '    throw new Error("empty cart");',
  "  }",
  "  return price(cart);",
  "}",
].join("\n");

const MAP = JSON.stringify({
  version: 3,
  file: "main.a1b2c3d4.js",
  sources: ["../src/checkout.ts"],
  sourcesContent: [ORIGINAL],
  names: ["checkout"],
  mappings: mappings([
    [9, 1, 16, 0],
    [32, 3, 4],
    [38, 3, 10],
    [64, 5, 2],
  ]),
});

const files = new Map([["assets/main.a1b2c3d4.js", MAP]]);

describe("resolveStack", () => {
  const stack = [
    "Error: empty cart",
    "    at a (https://cdn.example.com/assets/main.a1b2c3d4.js:1:39)",
    "    at onClick (https://cdn.example.com/assets/vendor.js:1:500)",
  ].join("\n");

  it("rewrites a minified frame to the original file and line", () => {
    const result = resolveStack(stack, files);
    expect(result.frames).toHaveLength(1);
    expect(result.frames[0]).toMatchObject({ source: "src/checkout.ts", line: 4, column: 11 });
    expect(result.stack.split("\n")[1]).toBe("    at a (src/checkout.ts:4:11)");
  });

  it("keeps the header and the frames it cannot resolve", () => {
    const lines = resolveStack(stack, files).stack.split("\n");
    expect(lines[0]).toBe("Error: empty cart");
    expect(lines[2]).toBe("    at onClick (https://cdn.example.com/assets/vendor.js:1:500)");
  });

  it("returns the failing line with surrounding code", () => {
    const context = resolveStack(stack, files).frames[0]!.context!;
    expect(context.text).toBe('    throw new Error("empty cart");');
    expect(context.before).toEqual(ORIGINAL.split("\n").slice(0, 3));
    expect(context.after[0]).toBe("  }");
  });

  describe("function names", () => {
    const BUNDLE = "https://cdn.example.com/assets/main.a1b2c3d4.js";

    it("names a frame after what its caller called, since a map names the call site", () => {
      const chain = `Error: x\n    at a (${BUNDLE}:1:39)\n    at b (${BUNDLE}:1:10)`;
      const [thrower, caller] = resolveStack(chain, files).frames;
      expect(thrower!.name).toBe("checkout");
      expect(caller!.name).toBe("b");
    });

    it("keeps the raw name of the last frame, which nothing called by name", () => {
      const single = `Error: x\n    at a (${BUNDLE}:1:39)`;
      expect(resolveStack(single, files).frames[0]!.name).toBe("a");
    });

    it("does not borrow a name across a frame it could not resolve", () => {
      const gap = `Error: x\n    at a (${BUNDLE}:1:39)\n    at lib (https://cdn.example.com/assets/vendor.js:1:5)\n    at b (${BUNDLE}:1:10)`;
      const frames = resolveStack(gap, files).frames;
      expect(frames).toHaveLength(2);
      expect(frames[0]!.name).toBe("a");
    });

    it("does not overwrite a name with nothing when the caller maps to no name", () => {
      const noName = `Error: x\n    at a (${BUNDLE}:1:39)\n    at b (${BUNDLE}:1:65)`;
      expect(resolveStack(noName, files).frames[0]!.name).toBe("a");
    });
  });

  it("reads firefox and safari style frames", () => {
    const result = resolveStack("a@https://cdn.example.com/assets/main.a1b2c3d4.js:1:39", files);
    expect(result.frames[0]!.source).toBe("src/checkout.ts");
  });

  it("ignores query strings and hashes on the script url", () => {
    const withQuery = "Error: x\n    at a (https://cdn.example.com/assets/main.a1b2c3d4.js?v=3:1:39)";
    expect(resolveStack(withQuery, files).frames).toHaveLength(1);
  });

  it("matches a server file path by the end of the uploaded path", () => {
    const server = new Map([["dist/main.a1b2c3d4.js", MAP]]);
    const result = resolveStack("Error: x\n    at a (/srv/app/dist/main.a1b2c3d4.js:1:39)", server);
    expect(result.frames).toHaveLength(1);
  });

  it("returns the stack unchanged when no map is uploaded", () => {
    expect(resolveStack(stack, new Map())).toEqual({ stack, frames: [] });
  });

  it("returns the frame unchanged when the map is corrupt", () => {
    const broken = new Map([["assets/main.a1b2c3d4.js", "{not json"]]);
    expect(resolveStack(stack, broken)).toEqual({ stack, frames: [] });
  });

  it("returns the frame unchanged when the position is not mapped", () => {
    const far = "Error: x\n    at a (https://cdn.example.com/assets/main.a1b2c3d4.js:9:1)";
    expect(resolveStack(far, files).frames).toHaveLength(0);
  });
});

describe("normalizeBundlePath", () => {
  it("strips origin, query, hash and leading slashes", () => {
    expect(normalizeBundlePath("https://cdn.example.com/assets/a.js?v=1#x")).toBe("assets/a.js");
    expect(normalizeBundlePath("/assets/a.js")).toBe("assets/a.js");
    expect(normalizeBundlePath("~/assets/a.js")).toBe("assets/a.js");
    expect(normalizeBundlePath("file:///srv/app/dist/a.js")).toBe("srv/app/dist/a.js");
  });
});
