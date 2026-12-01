import {
  ERROR_RATE_CHANGE_POINTS,
  ERROR_RATE_RISE_POINTS,
  ERROR_RATE_RISE_RATIO,
  MAX_LISTED,
  MIN_BASELINE_RPM,
  MIN_CALLS_TO_COMPARE,
  MIN_CALLS_TO_TRACK,
  MIN_ERRORS_TO_FLAG,
  MIN_REQUESTS_PER_SIDE,
  MIN_ROUTE_ERRORS,
  MIN_ROUTE_REQUESTS,
  P95_CHANGE_RATIO,
  P95_REGRESSION_MIN_MS,
  P95_REGRESSION_RATIO,
  ROUTE_ERROR_RISE_POINTS,
  SLOWER_MIN_DELTA_MS,
  SLOWER_MIN_RATIO,
  SLOW_METHOD_REGRESSION_MS_PER_REQUEST,
  THROUGHPUT_CHANGE_RATIO,
  THROUGHPUT_COLLAPSE_RATIO,
} from "./deploy-impact.constants";
import type {
  CallChange,
  CallStat,
  ImpactReason,
  ImpactReport,
  MethodStat,
  RouteErrorRise,
  RouteStat,
  SlowerItem,
  StoppedRoute,
  WindowSnapshot,
  WindowTotals,
} from "./deploy-impact.types";

const errorRateOf = (totals: WindowTotals) => (totals.requests ? (totals.errors / totals.requests) * 100 : 0);
const perMinute = (totals: WindowTotals) => (totals.minutes ? totals.requests / totals.minutes : 0);
const callKey = (call: Pick<CallStat, "kind" | "key">) => `${call.kind}\u0000${call.key}`;

export function routesWithMoreErrors(before: RouteStat[], after: RouteStat[]): RouteErrorRise[] {
  const baseline = new Map(before.map((route) => [route.route, route]));
  return after
    .filter((route) => route.requests >= MIN_ROUTE_REQUESTS && route.errors >= MIN_ROUTE_ERRORS)
    .map((route) => {
      const previous = baseline.get(route.route);
      const rateBefore = previous?.requests ? (previous.errors / previous.requests) * 100 : 0;
      return {
        route: route.route,
        errorRateBefore: rateBefore,
        errorRateAfter: (route.errors / route.requests) * 100,
        errorsAfter: route.errors,
        requestsAfter: route.requests,
      };
    })
    .filter((route) => route.errorRateAfter - route.errorRateBefore >= ROUTE_ERROR_RISE_POINTS)
    .sort((a, b) => b.errorRateAfter - b.errorRateBefore - (a.errorRateAfter - a.errorRateBefore))
    .slice(0, MAX_LISTED);
}

export function routesThatStopped(before: RouteStat[], after: RouteStat[]): StoppedRoute[] {
  const seen = new Set(after.filter((route) => route.requests > 0).map((route) => route.route));
  return before
    .filter((route) => route.requests >= MIN_ROUTE_REQUESTS && !seen.has(route.route))
    .map((route) => ({ route: route.route, requestsBefore: route.requests }))
    .sort((a, b) => b.requestsBefore - a.requestsBefore)
    .slice(0, MAX_LISTED);
}

export function callChanges(before: CallStat[], after: CallStat[]): { started: CallChange[]; stopped: CallChange[] } {
  const was = new Map(before.map((call) => [callKey(call), call]));
  const is = new Map(after.map((call) => [callKey(call), call]));
  const started = after
    .filter((call) => call.calls >= MIN_CALLS_TO_TRACK && !was.has(callKey(call)))
    .map(({ kind, key, calls }) => ({ kind, key, calls }))
    .sort((a, b) => b.calls - a.calls)
    .slice(0, MAX_LISTED);
  const stopped = before
    .filter((call) => call.calls >= MIN_CALLS_TO_TRACK && !is.has(callKey(call)))
    .map(({ kind, key, calls }) => ({ kind, key, calls }))
    .sort((a, b) => b.calls - a.calls)
    .slice(0, MAX_LISTED);
  return { started, stopped };
}

function slower(
  before: { name: string; calls: number; avgMs: number }[],
  after: { name: string; calls: number; avgMs: number }[],
  requestsAfter: number,
): SlowerItem[] {
  const baseline = new Map(before.map((item) => [item.name, item]));
  return after
    .flatMap((item) => {
      const previous = baseline.get(item.name);
      if (!previous || previous.calls < MIN_CALLS_TO_COMPARE || item.calls < MIN_CALLS_TO_COMPARE) return [];
      const delta = item.avgMs - previous.avgMs;
      if (delta < SLOWER_MIN_DELTA_MS || item.avgMs < previous.avgMs * SLOWER_MIN_RATIO) return [];
      const callsPerRequest = requestsAfter ? item.calls / requestsAfter : 0;
      return [
        {
          name: item.name,
          avgMsBefore: previous.avgMs,
          avgMsAfter: item.avgMs,
          callsPerRequest,
          addedMsPerRequest: delta * callsPerRequest,
        },
      ];
    })
    .sort((a, b) => b.addedMsPerRequest - a.addedMsPerRequest)
    .slice(0, MAX_LISTED);
}

export const slowerMethods = (before: MethodStat[], after: MethodStat[], requestsAfter: number) =>
  slower(before, after, requestsAfter);

export const slowerCalls = (before: CallStat[], after: CallStat[], requestsAfter: number) =>
  slower(
    before.map((call) => ({ name: `${call.kind}: ${call.key}`, calls: call.calls, avgMs: call.avgMs })),
    after.map((call) => ({ name: `${call.kind}: ${call.key}`, calls: call.calls, avgMs: call.avgMs })),
    requestsAfter,
  );

export function compareWindows(before: WindowSnapshot, after: WindowSnapshot): ImpactReport {
  const errorBefore = errorRateOf(before.totals);
  const errorAfter = errorRateOf(after.totals);
  const rpmBefore = perMinute(before.totals);
  const rpmAfter = perMinute(after.totals);
  const errorRoutes = routesWithMoreErrors(before.routes, after.routes);
  const stoppedRoutes = routesThatStopped(before.routes, after.routes);
  const { started, stopped } = callChanges(before.calls, after.calls);
  const methods = slowerMethods(before.methods, after.methods, after.totals.requests);
  const calls = slowerCalls(before.calls, after.calls, after.totals.requests);

  const report: ImpactReport = {
    verdict: "clean",
    reasons: [],
    errorRate: { before: errorBefore, after: errorAfter },
    p95Ms: { before: before.totals.p95, after: after.totals.p95 },
    throughputPerMinute: { before: rpmBefore, after: rpmAfter },
    requests: { before: before.totals.requests, after: after.totals.requests },
    routesWithMoreErrors: errorRoutes,
    routesThatStopped: stoppedRoutes,
    newCalls: started,
    stoppedCalls: stopped,
    slowerMethods: methods,
    slowerCalls: calls,
  };

  if (before.totals.requests < MIN_REQUESTS_PER_SIDE) {
    report.verdict = "insufficient_data";
    return report;
  }

  const reasons: ImpactReason[] = [];
  const add = (verdict: ImpactReason["verdict"], code: string, message: string) =>
    reasons.push({ verdict, code, message });

  const rise = errorAfter - errorBefore;
  if (
    rise >= ERROR_RATE_RISE_POINTS &&
    after.totals.errors >= MIN_ERRORS_TO_FLAG &&
    errorAfter >= errorBefore * ERROR_RATE_RISE_RATIO
  ) {
    add("regression", "error_rate", `Error rate rose from ${errorBefore.toFixed(1)}% to ${errorAfter.toFixed(1)}%`);
  } else if (Math.abs(rise) >= ERROR_RATE_CHANGE_POINTS) {
    add("changed", "error_rate", `Error rate moved from ${errorBefore.toFixed(1)}% to ${errorAfter.toFixed(1)}%`);
  }

  const p95Before = before.totals.p95;
  const p95After = after.totals.p95;
  if (p95Before > 0 && p95After >= p95Before * P95_REGRESSION_RATIO && p95After - p95Before >= P95_REGRESSION_MIN_MS) {
    add("regression", "p95", `p95 latency rose from ${Math.round(p95Before)} ms to ${Math.round(p95After)} ms`);
  } else if (p95Before > 0 && (p95After >= p95Before * P95_CHANGE_RATIO || p95After <= p95Before / P95_CHANGE_RATIO)) {
    add("changed", "p95", `p95 latency moved from ${Math.round(p95Before)} ms to ${Math.round(p95After)} ms`);
  }

  if (rpmBefore >= MIN_BASELINE_RPM) {
    if (rpmAfter <= rpmBefore * THROUGHPUT_COLLAPSE_RATIO) {
      add("regression", "throughput", `Traffic fell from ${rpmBefore.toFixed(1)} to ${rpmAfter.toFixed(1)} requests a minute`);
    } else if (Math.abs(rpmAfter - rpmBefore) >= rpmBefore * THROUGHPUT_CHANGE_RATIO) {
      add("changed", "throughput", `Traffic moved from ${rpmBefore.toFixed(1)} to ${rpmAfter.toFixed(1)} requests a minute`);
    }
  }

  if (errorRoutes.length) add("regression", "routes", `${errorRoutes.length} route(s) started failing more`);
  if (stoppedRoutes.length) add("changed", "routes_stopped", `${stoppedRoutes.length} route(s) stopped serving`);
  if (started.length) add("changed", "new_calls", `${started.length} new query or outbound call(s)`);
  if (stopped.length) add("changed", "stopped_calls", `${stopped.length} query or outbound call(s) no longer made`);

  const worstMethod = methods[0];
  if (worstMethod && worstMethod.addedMsPerRequest >= SLOW_METHOD_REGRESSION_MS_PER_REQUEST) {
    add("regression", "slower_method", `${worstMethod.name} adds ${Math.round(worstMethod.addedMsPerRequest)} ms to a request`);
  } else if (methods.length) {
    add("changed", "slower_method", `${methods.length} method(s) got slower per call`);
  }
  if (calls.length) add("changed", "slower_call", `${calls.length} query or outbound call(s) got slower`);

  report.reasons = reasons;
  report.verdict = reasons.some((reason) => reason.verdict === "regression")
    ? "regression"
    : reasons.length
      ? "changed"
      : "clean";
  return report;
}
