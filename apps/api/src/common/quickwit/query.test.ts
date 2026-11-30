import { describe, expect, it } from "vitest";
import { quickwitOrgQuery, quickwitTenantQuery, quickwitTerm } from "./query";


describe("tenant scoping of caller filters", () => {
  it("refuses a filter that closes its own group so it cannot reach another tenant", () => {
    expect(() => quickwitTenantQuery("a", "p", 'x)) OR ((org_id:"b"')).toThrow(/balanced/);
    expect(() => quickwitOrgQuery("a", 'x) OR (org_id:"b"')).toThrow(/balanced/);
  });

  it("refuses an unclosed quote", () => {
    expect(() => quickwitTenantQuery("a", "p", 'message:"open')).toThrow(/balanced/);
  });

  it("keeps balanced filters, including parentheses inside quoted values", () => {
    expect(quickwitTenantQuery("a", "p", '(level:"error") OR message:"a ) b"')).toBe('org_id:"a" AND project_id:"p" AND ((level:"error") OR message:"a ) b")');
  });

  it("rejects single quotes that could hide parentheses from the tenant guard", () => {
    expect(() => quickwitTenantQuery("a", "p", `'(' x) OR (y ')'`)).toThrow(/single quotes/);
    expect(() => quickwitOrgQuery("a", `'(' x) OR (y ')'`)).toThrow(/single quotes/);
  });

  it("still allows single quotes inside a double-quoted term", () => {
    expect(quickwitTenantQuery("a", "p", quickwitTerm("message", "don't"))).toContain(`message:"don't"`);
  });
});
