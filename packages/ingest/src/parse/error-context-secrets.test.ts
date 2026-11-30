import { describe, expect, it } from "vitest";
import { sanitizeSensitiveText } from "./attribute-policy";
import { mapSpanToTraceRow } from "./mappers";
import { MAX_EXCEPTION_STACK_LENGTH } from "./span-details.constants";

const LEAKS: Array<[string, string, string]> = [
  ["connection string credentials", "connect failed: postgres://app:hunter2pass@db.internal:5432/orders", "hunter2pass"],
  ["bare bearer token", "request rejected, sent Bearer abcdEFGH12345678token", "abcdEFGH12345678token"],
  ["JSON password field", 'bad body {"password":"correct-horse-battery","user":"a"}', "correct-horse-battery"],
  ["JSON api key field", 'bad body {"apiKey": "k_live_9f8e7d6c5b4a"}', "k_live_9f8e7d6c5b4a"],
  ["stripe style key", "stripe error for sk_live_51Habcdefghijklmnop", "sk_live_51Habcdefghijklmnop"],
  ["aws access key id", "denied for AKIAIOSFODNN7EXAMPLE", "AKIAIOSFODNN7EXAMPLE"],
  ["github token", "clone failed with ghp_abcdefghijklmnopqrstuvwxyz0123456789", "ghp_abcdefghijklmnopqrstuvwxyz0123456789"],
  ["token in query string", "GET /cb?code=1&access_token=zzTOPSECRETzz failed", "zzTOPSECRETzz"],
  ["private key block", "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASC\n-----END PRIVATE KEY-----", "MIIEvQIBADANBgkqhkiG9w0BAQEFAASC"],
  ["unknown vendor key", "vendor rejected key Zk3Qw9Lm2Xv8Rt5Yp1Nb7Hc4Jd6Fg0SaE", "Zk3Qw9Lm2Xv8Rt5Yp1Nb7Hc4Jd6Fg0SaE"],
  ["env style secret in stack", "at boot (DATABASE_PASSWORD=swordfish123 node app.js)", "swordfish123"],
];

describe("secrets in exception text", () => {
  for (const [name, input, secret] of LEAKS) {
    it(`does not keep ${name}`, () => {
      expect(sanitizeSensitiveText(input)).not.toContain(secret);
    });
  }

  it.each([
    "Bearer authentication failed",
    "invalid bearer credentials supplied",
    '{"tokenCount":"5","maxTokens":"10"}',
    "Unexpected token } in JSON at position 4",
    "sk_test_ is only a prefix",
    "at ReallyLongServiceNameFactoryBuilderImplementation.create (svc.ts:1:1)",
    "trace 4bf92f3577b34da6a3ce929d0e0e4736 failed",
  ])("does not redact ordinary text: %s", (text) => {
    expect(sanitizeSensitiveText(text)).toBe(text);
  });

  it("redacts a JWT after the word bearer", () => {
    const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U";
    expect(sanitizeSensitiveText(`rejected Bearer ${jwt}`)).not.toContain("dozjgNryP4J3");
  });

  it("scrubs a secret that straddles the length limit", () => {
    const secret = "token=" + "s3cretvalue".repeat(3);
    const row = failedAtLimit(secret);
    expect(JSON.stringify(row)).not.toContain("s3cretvalue");
  });

  it("leaves ordinary error text readable", () => {
    expect(sanitizeSensitiveText("TypeError: Cannot read properties of undefined (reading 'id')")).toBe(
      "TypeError: Cannot read properties of undefined (reading 'id')",
    );
  });
});

function failedAtLimit(tail: string) {
  const stack = "a".repeat(MAX_EXCEPTION_STACK_LENGTH - 12) + " " + tail;
  return mapSpanToTraceRow(
    {
      traceId: "t", spanId: "s", parentSpanId: "", name: "x", kind: 3,
      startTimeUnixNano: "1700000000000000000", endTimeUnixNano: "1700000000100000000",
      statusCode: 2, statusMessage: "", resource: { attributes: {} }, attributes: {},
      events: [{ name: "exception", timeUnixNano: "1700000000050000000", attributes: { "exception.type": "Error", "exception.stacktrace": stack } }],
    } as never,
    { organizationId: "o", projectId: "p", captureSettings: { redactSensitiveData: true, maxAttributeCount: 100, maxAttributeValueLength: 4096 } } as never,
  );
}

describe("stored failed spans", () => {
  const organization = {
    organizationId: "org",
    projectId: "project",
    captureSettings: {
      redactSensitiveData: true,
      captureRequestHeaders: true,
      captureRequestBody: true,
      captureResponseBody: true,
      maxAttributeCount: 100,
      maxAttributeValueLength: 4096,
    },
  } as never;

  const failed = (statusMessage: string, exceptionStack = "") =>
    mapSpanToTraceRow(
      {
        traceId: "t", spanId: "s", parentSpanId: "", name: "charge", kind: 3,
        startTimeUnixNano: "1700000000000000000", endTimeUnixNano: "1700000000100000000",
        statusCode: 2, statusMessage, resource: { attributes: {} }, attributes: {},
        events: [{ name: "exception", timeUnixNano: "1700000000050000000", attributes: { "exception.type": "Error", "exception.message": "api_key=live-abc-123456", "exception.stacktrace": exceptionStack } }],
      } as never,
      organization,
    ) as Record<string, unknown>;

  it("scrubs the status message", () => {
    expect(JSON.stringify(failed("charge failed, api_key=live-abc-123456"))).not.toContain("live-abc-123456");
  });

  it("scrubs the exception message and stack", () => {
    const row = failed("", "Error: boom\n    at pay (pay.ts:1:1)\n    token=zzSECRETzz");
    expect(JSON.stringify(row)).not.toContain("zzSECRETzz");
    expect(JSON.stringify(row)).not.toContain("live-abc-123456");
  });
});
