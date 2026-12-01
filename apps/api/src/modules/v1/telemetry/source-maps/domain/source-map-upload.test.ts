import { BadRequestException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { decodeMap, encodeMap } from "./source-map.codec";
import { prepareUpload } from "./source-map-upload";

const file = (content: string) => ({ buffer: Buffer.from(content), size: Buffer.byteLength(content) });
const VALID = JSON.stringify({ version: 3, sources: ["a.ts"], names: [], mappings: "AAAA" });

describe("prepareUpload", () => {
  it("normalizes paths and keeps the map text", () => {
    const [map] = prepareUpload(" 1.4.0 ", ["https://cdn.example.com/assets/main.js.map?x=1"], [file(VALID)]);
    expect(map).toEqual({ path: "assets/main.js.map", json: VALID, size: Buffer.byteLength(VALID) });
  });

  it.each([
    ["a missing release", "", ["a.js"], [file(VALID)]],
    ["no files", "1", [], []],
    ["fewer paths than files", "1", [], [file(VALID)]],
    ["an empty path", "1", ["?v=1"], [file(VALID)]],
    ["duplicate paths", "1", ["a.js", "/a.js"], [file(VALID), file(VALID)]],
    ["invalid json", "1", ["a.js"], [file("{nope")]],
    ["a file that is not a source map", "1", ["a.js"], [file('{"hello":1}')]],
    ["a wrong version", "1", ["a.js"], [file('{"version":2,"mappings":"A"}')]],
  ])("rejects %s", (_name, release, paths, files) => {
    expect(() => prepareUpload(release, paths, files)).toThrow(BadRequestException);
  });

  it("rejects a map over the size limit", () => {
    expect(() => prepareUpload("1", ["a.js"], [{ buffer: Buffer.from(VALID), size: 21 * 1024 * 1024 }])).toThrow(BadRequestException);
  });

  it("accepts an indexed map with sections", () => {
    const indexed = JSON.stringify({ version: 3, sections: [] });
    expect(prepareUpload("1", ["a.js"], [file(indexed)])).toHaveLength(1);
  });
});

describe("source map codec", () => {
  it("round trips and shrinks repetitive maps", () => {
    const big = JSON.stringify({ version: 3, mappings: "AAAA,".repeat(20000) });
    const encoded = encodeMap(big);
    expect(decodeMap(encoded)).toBe(big);
    expect(encoded.length).toBeLessThan(big.length / 4);
  });
});
