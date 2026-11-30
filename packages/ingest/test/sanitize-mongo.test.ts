import { describe, expect, it } from "vitest";
import { sanitizeDatabaseQuery } from "../src/parse/sanitize-sql";

const clean = (command: unknown, system = "mongodb") =>
  sanitizeDatabaseQuery(typeof command === "string" ? command : JSON.stringify(command), system);

describe("MongoDB command sanitizing", () => {
  it("keeps the command, collection, fields and operators, and hides every value", () => {
    const text = clean({ find: "users", filter: { email: "ada@example.com", age: { $gt: 30 }, token: "sk_live_abc" } });

    expect(text).not.toMatch(/ada@example|sk_live|30/);
    expect(text).toContain('"find":"users"');
    expect(text).toContain('"email":"?"');
    expect(text).toContain("$gt");
  });

  it("makes list length irrelevant", () => {
    expect(clean({ find: "items", filter: { id: { $in: [1, 2, 3] } } })).toBe(clean({ find: "items", filter: { id: { $in: [9] } } }));
  });

  it("treats one inserted document and many inserted documents as the same command", () => {
    expect(clean({ insert: "logs", documents: [{ a: 1 }, { a: 2 }, { a: 3 }] })).toBe(clean({ insert: "logs", documents: [{ a: 9 }] }));
  });

  it("keeps the stages of a pipeline apart", () => {
    const text = clean({ aggregate: "orders", pipeline: [{ $match: { status: "paid" } }, { $group: { _id: "$userId", total: { $sum: "$amount" } } }] });

    expect(text.indexOf("$match")).toBeLessThan(text.indexOf("$group"));
    expect(text).not.toContain("paid");
  });

  it("ignores key order and session noise", () => {
    const a = clean({ find: "users", filter: { a: 1, b: 2 }, lsid: { id: "xyz" }, $clusterTime: { clusterTime: 5 }, txnNumber: 7 });
    const b = clean({ find: "users", filter: { b: 9, a: 8 } });

    expect(a).toBe(b);
  });

  it("keeps different collections and different fields apart", () => {
    expect(clean({ find: "users", filter: { a: 1 } })).not.toBe(clean({ find: "orders", filter: { a: 1 } }));
    expect(clean({ find: "users", filter: { a: 1 } })).not.toBe(clean({ find: "users", filter: { b: 1 } }));
  });

  it("hides values in shell-style text and in text that is not valid JSON", () => {
    expect(clean(`db.users.find({ email: "ada@example.com", age: 41 })`)).not.toMatch(/ada@example|41/);
    expect(clean(`{"find":"users","filter":{"email":"ada@example.com"`)).not.toContain("ada@example");
  });

  it("hides values nested deep inside the command", () => {
    const text = clean({ update: "users", updates: [{ q: { id: "secret-id" }, u: { $set: { name: "Ada Lovelace", tags: ["a", "b"] } } }] });

    expect(text).not.toMatch(/secret-id|Ada|Lovelace/);
  });

  it("leaves SQL systems alone", () => {
    expect(sanitizeDatabaseQuery("SELECT * FROM users WHERE id = 5", "postgresql")).toBe("SELECT * FROM users WHERE id = ?");
  });

  it("survives a very large command", () => {
    const big = { find: "x", filter: { $or: Array.from({ length: 5000 }, (_, i) => ({ [`f${i}`]: `value-${i}` })) } };

    expect(clean(big).length).toBeLessThanOrEqual(16_384);
    expect(clean(big)).not.toContain("value-");
  });
});
