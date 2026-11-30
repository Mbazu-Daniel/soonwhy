import { describe, expect, it } from "vitest";
import { causeChain } from "./error-cause";

describe("causeChain", () => {
  it("walks the chain from the error to its root cause", () => {
    const root = new Error("root");
    const top = new Error("top", { cause: new Error("middle", { cause: root }) });
    expect([...causeChain(top)].at(-1)).toBe(root);
  });

  it("stops on a self-referencing cause", () => {
    const error: { cause?: unknown } = {};
    error.cause = error;
    expect([...causeChain(error)]).toEqual([error]);
  });

  it("stops on a longer cycle", () => {
    const first: { cause?: unknown } = {};
    const second: { cause?: unknown } = { cause: first };
    first.cause = second;
    expect([...causeChain(first)]).toEqual([first, second]);
  });

  it("bounds an unbounded chain and ignores non-objects", () => {
    let chain: unknown = {};
    for (let index = 0; index < 1000; index += 1) chain = { cause: chain };
    expect([...causeChain(chain)].length).toBe(32);
    expect([...causeChain("text")]).toEqual([]);
    expect([...causeChain(undefined)]).toEqual([]);
  });
});
