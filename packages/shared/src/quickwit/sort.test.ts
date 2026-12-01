import { describe, expect, it } from "vitest";
import { quickwitSort } from "./sort";

describe("quickwitSort", () => {
  it("translates explicit directions into Quickwit's own syntax", () => {
    expect(quickwitSort(["timestamp:desc"])).toBe("timestamp");
    expect(quickwitSort(["duration:asc"])).toBe("-duration");
    expect(quickwitSort(["timestamp:DESC", "duration:asc"])).toBe("timestamp,-duration");
  });

  it("leaves native Quickwit sort fields untouched", () => {
    expect(quickwitSort(["timestamp", "-duration"])).toBe("timestamp,-duration");
  });
});
