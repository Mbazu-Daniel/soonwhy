import { describe, expect, it } from "vitest";
import { httpUrl } from "./http-url.dto";

describe("httpUrl", () => {
  it.each(["https://github.com/acme/api", "http://localhost:3000/x"])("accepts %s", (value) => {
    expect(httpUrl.safeParse(value).success).toBe(true);
  });

  it.each(["javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,<script>1</script>", "file:///etc/passwd", "ftp://host/x", "vbscript:x", "not a url", ""])("rejects %j", (value) => {
    expect(httpUrl.safeParse(value).success).toBe(false);
  });
});
