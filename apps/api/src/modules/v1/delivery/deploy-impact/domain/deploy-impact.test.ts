import { describe, expect, it } from "vitest";
import { compareWindows } from "./deploy-impact";
import type { WindowSnapshot } from "./deploy-impact.types";

const snapshot = (overrides: Omit<Partial<WindowSnapshot>, "totals"> & { totals?: Partial<WindowSnapshot["totals"]> } = {}): WindowSnapshot => ({
  totals: { minutes: 30, requests: 3000, errors: 30, p50: 40, p95: 200, p99: 400, ...overrides.totals },
  routes: overrides.routes ?? [{ route: "/orders", requests: 1000, errors: 10, p95: 200 }],
  calls: overrides.calls ?? [{ kind: "query", key: "select orders", calls: 1000, avgMs: 5 }],
  methods: overrides.methods ?? [{ name: "OrdersService.list", calls: 1000, avgMs: 20 }],
});

describe("compareWindows", () => {
  it("calls identical windows clean", () => {
    const report = compareWindows(snapshot(), snapshot());
    expect(report.verdict).toBe("clean");
    expect(report.reasons).toEqual([]);
  });

  it("needs a baseline to judge", () => {
    expect(compareWindows(snapshot({ totals: { requests: 5 } }), snapshot()).verdict).toBe("insufficient_data");
  });

  it("flags a regression when errors and latency jump", () => {
    const report = compareWindows(snapshot(), snapshot({ totals: { errors: 300, p95: 500 } }));
    expect(report.verdict).toBe("regression");
    expect(report.reasons.map((reason) => reason.code)).toEqual(expect.arrayContaining(["error_rate", "p95"]));
  });

  it("names the routes where errors rose", () => {
    const report = compareWindows(
      snapshot(),
      snapshot({
        routes: [
          { route: "/orders", requests: 1000, errors: 10, p95: 200 },
          { route: "/pay", requests: 200, errors: 80, p95: 300 },
        ],
      }),
    );
    expect(report.routesWithMoreErrors.map((route) => route.route)).toEqual(["/pay"]);
    expect(report.verdict).toBe("regression");
  });

  it("reports routes that stopped serving", () => {
    const report = compareWindows(snapshot(), snapshot({ routes: [] }));
    expect(report.routesThatStopped.map((route) => route.route)).toEqual(["/orders"]);
    expect(report.verdict).toBe("changed");
  });

  it("reports new and dropped queries or outbound calls", () => {
    const report = compareWindows(
      snapshot(),
      snapshot({ calls: [{ kind: "http", key: "api.stripe.com", calls: 40, avgMs: 90 }] }),
    );
    expect(report.newCalls).toEqual([{ kind: "http", key: "api.stripe.com", calls: 40 }]);
    expect(report.stoppedCalls).toEqual([{ kind: "query", key: "select orders", calls: 1000 }]);
    expect(report.verdict).toBe("changed");
  });

  it("ranks slower methods by the time they add to a request", () => {
    const report = compareWindows(
      snapshot({
        methods: [
          { name: "A.run", calls: 3000, avgMs: 10 },
          { name: "B.run", calls: 300, avgMs: 10 },
        ],
      }),
      snapshot({
        methods: [
          { name: "A.run", calls: 3000, avgMs: 20 },
          { name: "B.run", calls: 300, avgMs: 100 },
        ],
      }),
    );
    expect(report.slowerMethods.map((method) => method.name)).toEqual(["A.run", "B.run"]);
    expect(report.slowerMethods[0]!.addedMsPerRequest).toBeCloseTo(10);
  });

  it("treats a traffic collapse as a regression", () => {
    const report = compareWindows(snapshot(), snapshot({ totals: { requests: 300, errors: 3 } }));
    expect(report.verdict).toBe("regression");
    expect(report.reasons.map((reason) => reason.code)).toContain("throughput");
  });
});
