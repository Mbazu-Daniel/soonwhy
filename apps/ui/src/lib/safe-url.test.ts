import { describe, expect, it } from "vitest";
import { safeHttpUrl } from "./safe-url";

describe("safeHttpUrl", () => {
  it("passes http and https links", () => {
    expect(safeHttpUrl("https://github.com/acme/api")).toBe("https://github.com/acme/api");
    expect(safeHttpUrl("http://localhost:3000")).toBe("http://localhost:3000/");
  });

  it.each(["javascript:alert(1)", " javascript:alert(1)", "JAVASCRIPT:alert(1)", "data:text/html,x", "file:///etc/passwd", "//evil.example", "relative/path", "", null, undefined])("drops %j", (value) => {
    expect(safeHttpUrl(value as string | null | undefined)).toBeUndefined();
  });
});
