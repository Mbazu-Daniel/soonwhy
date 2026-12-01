import { describe, expect, it } from "vitest";
import { parseTracesPayload } from "../src/parse/traces";
import { mapSpanToTraceRow } from "../src/parse/mappers";

const organization = {
  projectId: "proj_1",
  organizationId: "org_1",
  captureSettings: {
    redactSensitiveData: true,
    captureRequestHeaders: true,
    captureRequestBody: true,
    captureResponseBody: true,
    maxAttributeCount: 100,
    maxAttributeValueLength: 4096,
  },
};

function parseSpan(
  attributes: Array<{ key: string; value: { stringValue?: string } }>,
) {
  const start = BigInt(Date.now()) * 1_000_000n;
  const end = start + 80_000_000n;
  const result = parseTracesPayload({
    resourceSpans: [
      {
        resource: {
          attributes: [
            { key: "service.name", value: { stringValue: "orders" } },
          ],
        },
        scopeSpans: [
          {
            spans: [
              {
                traceId: "1".repeat(32),
                spanId: "2".repeat(16),
                name: "dependency-op",
                kind: 3,
                startTimeUnixNano: String(start),
                endTimeUnixNano: String(end),
                attributes,
              },
            ],
          },
        ],
      },
    ],
  });

  expect(result.rejected).toBe(0);
  return mapSpanToTraceRow(result.spans[0]!, organization);
}

describe("dependency identity mapping", () => {
  it("maps Redis as a cache dependency with operation identity", () => {
    const row = parseSpan([
      { key: "db.system.name", value: { stringValue: "redis" } },
      { key: "server.address", value: { stringValue: "redis.internal" } },
      { key: "db.operation.name", value: { stringValue: "GET" } },
    ]);

    expect(row).toMatchObject({
      dependencyType: "redis",
      dependencyName: "redis.internal",
      dependencyOperationName: "GET",
    });
  });

  it("maps Memcached as a cache dependency", () => {
    const row = parseSpan([
      { key: "db.system.name", value: { stringValue: "memcached" } },
      { key: "server.address", value: { stringValue: "cache.internal" } },
      { key: "db.operation.name", value: { stringValue: "GET" } },
    ]);

    expect(row).toMatchObject({
      dependencyType: "memcached",
      dependencyName: "cache.internal",
      dependencyOperationName: "GET",
    });
  });

  it("maps messaging spans to queue dependencies", () => {
    const row = parseSpan([
      { key: "messaging.system", value: { stringValue: "kafka" } },
      { key: "messaging.destination.name", value: { stringValue: "orders" } },
      { key: "messaging.operation.name", value: { stringValue: "process" } },
    ]);

    expect(row).toMatchObject({
      dependencyType: "queue",
      dependencyName: "orders",
      dependencyOperationName: "process",
    });
  });
});

describe("database query identity", () => {
  const query = (text: string, system = "postgresql") =>
    parseSpan([
      { key: "db.system.name", value: { stringValue: system } },
      { key: "db.query.text", value: { stringValue: text } },
    ]) as Record<string, unknown>;

  it("gives the same fingerprint and shape to one query with different values and list lengths", () => {
    const first = query("SELECT * FROM items WHERE order_id = 7 AND id IN (1, 2, 3)");
    const second = query("select * from items where order_id = 9 and id in (4) -- request 12");

    expect(first.dbQueryFingerprint).toBeTruthy();
    expect(first.dbQueryFingerprint).toBe(second.dbQueryFingerprint);
    expect(first.dbQueryShape).toBe(second.dbQueryShape);
    expect(String(first.dbQueryShape)).not.toMatch(/\b7\b|\b9\b/);
  });

  it("gives different queries different fingerprints", () => {
    expect(query('SELECT "id" FROM "users"').dbQueryFingerprint).not.toBe(query('SELECT "id" FROM "orders"').dbQueryFingerprint);
  });

  it("keeps the stored query text free of values, and the shape too", () => {
    const row = query("SELECT * FROM users WHERE email = 'ada@example.com' AND token = 'sk_live_abcdef'");

    expect(JSON.stringify(row)).not.toContain("ada@example.com");
    expect(JSON.stringify(row)).not.toContain("sk_live_abcdef");
    expect(String(row.dbQueryShape)).toContain("?");
  });

  it("adds nothing for a span with no query text", () => {
    const row = parseSpan([{ key: "db.system.name", value: { stringValue: "postgresql" } }]) as Record<string, unknown>;

    expect(row.dbQueryFingerprint).toBeUndefined();
    expect(row.dbQueryShape).toBeUndefined();
  });

  it("limits how long the shape can be", () => {
    const row = query(`SELECT ${Array.from({ length: 400 }, (_, i) => `col_${i}`).join(", ")} FROM t`);

    expect(String(row.dbQueryShape).length).toBeLessThanOrEqual(1000);
  });
});

describe("MongoDB command identity", () => {
  const command = (value: unknown) =>
    parseSpan([
      { key: "db.system.name", value: { stringValue: "mongodb" } },
      { key: "db.query.text", value: { stringValue: JSON.stringify(value) } },
    ]) as Record<string, unknown>;

  it("groups one command with different values, list lengths and key order", () => {
    const first = command({ find: "users", filter: { email: "ada@example.com", id: { $in: [1, 2, 3] } }, lsid: { id: "a" } });
    const second = command({ find: "users", filter: { id: { $in: [4] }, email: "grace@example.com" } });

    expect(first.dbQueryFingerprint).toBeTruthy();
    expect(first.dbQueryFingerprint).toBe(second.dbQueryFingerprint);
    expect(first.dbQueryShape).toBe(second.dbQueryShape);
  });

  it("keeps different collections and different fields apart", () => {
    const users = command({ find: "users", filter: { a: 1 } }).dbQueryFingerprint;

    expect(command({ find: "orders", filter: { a: 1 } }).dbQueryFingerprint).not.toBe(users);
    expect(command({ find: "users", filter: { b: 1 } }).dbQueryFingerprint).not.toBe(users);
  });

  it("stores no value anywhere on the row", () => {
    const row = command({ find: "users", filter: { email: "ada@example.com", token: "sk_live_abcdef" } });

    expect(JSON.stringify(row)).not.toMatch(/ada@example|sk_live_abcdef/);
  });
});
