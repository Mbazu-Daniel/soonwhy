import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { FINGERPRINT_LENGTH } from "./error.constants";
import { errorFingerprint } from "./error-fingerprint";

const source = (stackTrace: string | undefined, message = "boom", service = "web") => ({
  service,
  message,
  stackTrace,
  attributes: { "exception.type": "TypeError" },
});

const fp = (stackTrace: string | undefined, message?: string) => errorFingerprint(source(stackTrace, message));

describe("fingerprint stays stable across deploys", () => {
  const bundle = (hash: string, line = 1, query = "") =>
    `TypeError: x\n    at checkout (https://cdn.example.com/assets/main.${hash}.js${query}:${line}:20431)\n    at onClick (https://cdn.example.com/assets/main.${hash}.js${query}:${line}:20999)`;

  it("ignores the content hash in bundle file names", () => {
    expect(fp(bundle("a1b2c3d4"))).toBe(fp(bundle("e5f6a7b8", 2)));
  });

  it("ignores long content hashes and hash-only chunk names", () => {
    const stack = (name: string) => `TypeError: x\n    at checkout (https://cdn.example.com/${name}:1:5)`;
    expect(fp(stack("chunk-4f9a8c7e1b2d.js"))).toBe(fp(stack("chunk-0a1b2c3d4e5f.js")));
  });

  it("ignores cache-busting query strings on script urls", () => {
    expect(fp(bundle("a1b2c3d4", 1, "?v=1"))).toBe(fp(bundle("a1b2c3d4", 1, "?v=2")));
  });

  it("ignores async markers", () => {
    const sync = "TypeError: x\n    at OrdersService.create (/srv/app/dist/orders.service.js:23:13)";
    const async = "TypeError: x\n    at async OrdersService.create (/srv/app/dist/orders.service.js:23:13)";
    expect(fp(sync)).toBe(fp(async));
  });

  it("ignores windows versus posix paths", () => {
    const posix = "TypeError: x\n    at OrdersService.create (/srv/app/dist/orders.service.js:23:13)";
    const windows = "TypeError: x\n    at OrdersService.create (C:\\srv\\app\\dist\\orders.service.js:23:13)";
    expect(fp(posix)).toBe(fp(windows));
  });

  it("groups frames that have no function name by file", () => {
    const stack = (line: number) => `TypeError: x\n    at /srv/app/dist/job.js:${line}:9`;
    expect(fp(stack(10))).toBe(fp(stack(99)));
  });
});

describe("fingerprint still separates different failures", () => {
  it("separates different bundle files", () => {
    const stack = (file: string) => `TypeError: x\n    at checkout (https://cdn.example.com/assets/${file}.a1b2c3d4.js:1:5)`;
    expect(fp(stack("checkout"))).not.toBe(fp(stack("cart")));
  });

  it("separates different functions in the same file", () => {
    const stack = (fn: string) => `TypeError: x\n    at ${fn} (/srv/app/dist/orders.js:5:5)`;
    expect(fp(stack("create"))).not.toBe(fp(stack("cancel")));
  });

  it("separates errors by type even with the same stack", () => {
    const stack = "Error: x\n    at create (/srv/app/dist/orders.js:5:5)";
    const a = errorFingerprint({ service: "web", message: "m", stackTrace: stack, attributes: { "exception.type": "TypeError" } });
    const b = errorFingerprint({ service: "web", message: "m", stackTrace: stack, attributes: { "exception.type": "RangeError" } });
    expect(a).not.toBe(b);
  });

  it("groups a wrapped error by its top error, whatever the cause says", () => {
    const wrapped = (cause: string) =>
      `Error: order failed\n    at create (/srv/app/dist/orders.js:5:5)\nCaused by: ${cause}\n    at query (/srv/app/dist/db.js:9:9)`;
    expect(fp(wrapped("timeout"))).toBe(fp(wrapped("deadlock")));
  });
});

describe("fingerprint with other stack formats", () => {
  it("groups firefox and safari style stacks by frame instead of falling back to the message", () => {
    const stack = (line: number) => `checkout@https://cdn.example.com/assets/main.js:${line}:20\nonClick@https://cdn.example.com/assets/main.js:${line}:99`;
    expect(fp(stack(1), "Order 17 failed")).toBe(fp(stack(5), "Order 42 failed"));
  });

  it("does not merge two different firefox style stacks", () => {
    const a = "checkout@https://cdn.example.com/assets/main.js:1:20";
    const b = "refund@https://cdn.example.com/assets/main.js:1:20";
    expect(fp(a)).not.toBe(fp(b));
  });
});

describe("fingerprint field boundaries", () => {
  const withFields = (service: string, type: string) =>
    errorFingerprint({ service, message: "boom", attributes: { "exception.type": type } });

  it("keeps a delimiter inside the service name from shifting into the error type", () => {
    expect(withFields("a|b", "X")).not.toBe(withFields("a", "b|X"));
  });

  it("keeps escaped backslashes distinct from escaped delimiters", () => {
    expect(withFields("a\\", "|X")).not.toBe(withFields("a", "\\|X"));
  });

  it("leaves fingerprints of ordinary service and type names unchanged", () => {
    expect(withFields("web", "TypeError")).toBe(
      createHash("sha1").update("web|TypeError|boom").digest("hex").slice(0, FINGERPRINT_LENGTH),
    );
  });
});
