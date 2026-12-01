import { describe, expect, it } from "vitest";
import { encryptPiiInText, isPiiValue } from "../src/privacy/pii";
import { parseRateLimit } from "../src/redis/rate-limit";

describe("PII patterns stay linear on hostile input", () => {
  it.each(["a.".repeat(40_000), "a@".repeat(40_000), "eyJ".repeat(30_000), "+1".repeat(40_000), "1".repeat(80_000)])("scans %#  in well under a second", (text) => {
    const started = performance.now();
    isPiiValue(text);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it("still finds ordinary emails, tokens and phone numbers", () => {
    expect(isPiiValue("write to jane.doe+tag@mail.example.co.uk today")).toBe(true);
    expect(isPiiValue("call +44 20 7946 0958")).toBe(true);
    expect(isPiiValue("eyJhbGciOiJIUzI1.eyJzdWIiOiIxMjM0.SflKxwRJSMeKKF2Q")).toBe(true);
    expect(encryptPiiInText("no personal data here")).toBe("no personal data here");
  });

  it("still detects an email whose local part is far longer than 64 characters", () => {
    expect(isPiiValue(`${"a".repeat(5000)}@example.com`)).toBe(true);
  });
});

describe("parseRateLimit", () => {
  it.each([[undefined, 10_000], ["", 10_000], ["abc", 10_000], ["10k", 10_000], ["0", 10_000], ["-5", 10_000], ["2.5", 10_000], ["5000", 5000], [" 250 ", 250]])("%j -> %j", (raw, expected) => {
    expect(parseRateLimit(raw as string | undefined)).toBe(expected);
  });
});

describe("card number detection", () => {
  it("flags Luhn-valid card numbers in common formats", () => {
    for (const card of ["4111111111111111", "4111 1111 1111 1111", "4111-1111-1111-1111", "5500 0000 0000 0004", "378282246310005"]) expect(isPiiValue(`card ${card}`)).toBe(true);
  });

  it("leaves long numeric identifiers that are not card numbers alone", () => {
    for (const id of ["1767225600000", "20260101123456789", "1234567890123"]) expect(isPiiValue(id)).toBe(false);
    expect(encryptPiiInText("order 1767225600000 shipped")).toBe("order 1767225600000 shipped");
  });

  it("encrypts only the card in text that also carries an id", () => {
    const out = encryptPiiInText("id 1767225600000 card 4111 1111 1111 1111");
    expect(out).toContain("1767225600000");
    expect(out).not.toContain("4111 1111 1111 1111");
  });
});
