import { describe, expect, it } from "vitest";
import { parseMetricsPayload } from "../src/parse/metrics";
import { mapMetricToRow } from "../src/parse/mappers";

const org = { projectId: "p", organizationId: "o", captureSettings: {} } as never;
const now = String(BigInt(Date.now()) * 1_000_000n);

function row(name: string, attributes: Array<{ key: string; value: { stringValue: string } }>) {
  const { points } = parseMetricsPayload({ resourceMetrics: [{ resource: {}, scopeMetrics: [{ metrics: [{ name, gauge: { dataPoints: [{ timeUnixNano: now, asInt: "7", attributes }] } }] }] }] });
  return mapMetricToRow(points[0]!, org);
}

describe("Collector metric names", () => {
  it("stores postgresql receiver metrics under the names the dashboards read", () => {
    const stored = row("postgresql.backends", [{ key: "postgresql.database.name", value: { stringValue: "orders" } }]);
    expect(stored.name).toBe("postgres.connections");
    expect(stored.attributes).toMatchObject({ instance: "orders", state: "all" });
  });

  it("keeps an instance or state the sender already set", () => {
    const stored = row("postgresql.backends", [{ key: "instance", value: { stringValue: "primary" } }, { key: "state", value: { stringValue: "active" } }]);
    expect(stored.attributes).toMatchObject({ instance: "primary", state: "active" });
  });

  it("stores the Redis counters under the names the Redis page sums, keeping them cumulative", () => {
    const { points } = parseMetricsPayload({ resourceMetrics: [{ resource: {}, scopeMetrics: [{ metrics: [{ name: "redis.keys.evicted", sum: { aggregationTemporality: 2, isMonotonic: true, dataPoints: [{ timeUnixNano: now, asInt: "40", attributes: [{ key: "redis.instance.name", value: { stringValue: "cache" } }] }] } }] }] }] });
    const stored = mapMetricToRow(points[0]!, org);
    expect(stored).toMatchObject({ name: "redis.evictions", metricType: "sum", aggregationTemporality: "cumulative", value: 40 });
    expect(stored.attributes).toMatchObject({ instance: "cache" });
  });

  it("gives a stock Redis Collector, which sends no attributes, an instance so the Redis page can group it", () => {
    expect(row("redis.memory.used", []).attributes).toMatchObject({ instance: "redis" });
    expect(row("redis.keyspace.hits", []).attributes).toMatchObject({ instance: "redis" });
  });

  it("prefers the Redis address from the resource over the default", () => {
    const { points } = parseMetricsPayload({ resourceMetrics: [{ resource: { attributes: [{ key: "server.address", value: { stringValue: "cache.internal" } }, { key: "server.port", value: { stringValue: "6379" } }] }, scopeMetrics: [{ metrics: [{ name: "redis.clients.connected", gauge: { dataPoints: [{ timeUnixNano: now, asInt: "3" }] } }] }] }] });
    expect(mapMetricToRow(points[0]!, org).attributes).toMatchObject({ instance: "cache.internal:6379" });
  });

  it("attaches a Postgres Collector metric that has no alias to the database it came from", () => {
    const { points } = parseMetricsPayload({ resourceMetrics: [{ resource: { attributes: [{ key: "server.address", value: { stringValue: "db.internal" } }, { key: "server.port", value: { stringValue: "5432" } }] }, scopeMetrics: [{ metrics: [{ name: "postgresql.commits", sum: { aggregationTemporality: 2, isMonotonic: true, dataPoints: [{ timeUnixNano: now, asInt: "9" }] } }] }] }] });
    const mapped = mapMetricToRow(points[0]!, org);
    expect(mapped.name).toBe("postgresql.commits");
    expect(mapped.attributes).toMatchObject({ instance: "db.internal:5432" });
  });

  it("reads MySQL connected threads as the connection total and leaves other thread kinds alone", () => {
    const connected = row("mysql.threads", [{ key: "kind", value: { stringValue: "connected" } }]);
    const running = row("mysql.threads", [{ key: "kind", value: { stringValue: "running" } }]);

    expect(connected).toMatchObject({ name: "mysql.connections" });
    expect(connected.attributes).toMatchObject({ state: "all" });
    expect(running.name).toBe("mysql.threads");
  });

  it("leaves other names alone", () => {
    expect(row("custom.metric", []).name).toBe("custom.metric");
    expect(row("redis.memory.used", []).name).toBe("redis.memory.used");
    expect(row("custom.metric", []).attributes).not.toHaveProperty("instance");
  });
});

describe("MongoDB Collector metrics", () => {
  const gauge = (name: string, attributes: Array<{ key: string; value: { stringValue: string } }>, resource = [{ key: "server.address", value: { stringValue: "mongo.internal" } }, { key: "server.port", value: { stringValue: "27017" } }]) => {
    const { points } = parseMetricsPayload({ resourceMetrics: [{ resource: { attributes: resource }, scopeMetrics: [{ metrics: [{ name, gauge: { dataPoints: [{ timeUnixNano: now, asInt: "7", attributes }] } }] }] }] });
    return mapMetricToRow(points[0]!, org);
  };

  it("stores current connections as the connection total and available connections on their own", () => {
    const current = gauge("mongodb.connection.count", [{ key: "type", value: { stringValue: "current" } }]);
    const available = gauge("mongodb.connection.count", [{ key: "type", value: { stringValue: "available" } }]);

    expect(current.name).toBe("mongodb.connections");
    expect(current.attributes).toMatchObject({ instance: "mongo.internal:27017", state: "all" });
    expect(available.name).toBe("mongodb.connections.available");
    expect(available.attributes).toMatchObject({ instance: "mongo.internal:27017" });
  });

  it("stores resident memory on its own and leaves virtual memory under its original name", () => {
    const resident = gauge("mongodb.memory.usage", [{ key: "type", value: { stringValue: "resident" } }]);
    const virtual = gauge("mongodb.memory.usage", [{ key: "type", value: { stringValue: "virtual" } }]);

    expect(resident.name).toBe("mongodb.memory.resident");
    expect(resident.attributes).toMatchObject({ instance: "mongo.internal:27017" });
    expect(virtual.name).toBe("mongodb.memory.usage");
  });

  it("does not turn the active-connection split into a second connection total", () => {
    expect(gauge("mongodb.connection.count", [{ key: "type", value: { stringValue: "active" } }]).name).toBe("mongodb.connection.count");
  });

  it("gives every other MongoDB metric the server it came from", () => {
    expect(gauge("mongodb.data.size", [{ key: "db.namespace", value: { stringValue: "shop" } }]).attributes).toMatchObject({ instance: "mongo.internal:27017", "db.namespace": "shop" });
    expect(gauge("mongodb.cache.operations", [{ key: "type", value: { stringValue: "hit" } }]).attributes).toMatchObject({ instance: "mongo.internal:27017", type: "hit" });
  });

  it("keeps an instance the sender already set", () => {
    expect(gauge("mongodb.data.size", [{ key: "instance", value: { stringValue: "primary" } }]).attributes).toMatchObject({ instance: "primary" });
  });
});
