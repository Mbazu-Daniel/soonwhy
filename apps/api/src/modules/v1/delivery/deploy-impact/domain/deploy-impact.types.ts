export type ImpactVerdict = "regression" | "changed" | "clean" | "insufficient_data";

export interface WindowTotals {
  minutes: number;
  requests: number;
  errors: number;
  p50: number;
  p95: number;
  p99: number;
}

export interface RouteStat {
  route: string;
  requests: number;
  errors: number;
  p95: number;
}

export type CallKind = "query" | "database" | "http" | "queue" | "redis" | "memcached" | "rpc" | "service";

export interface CallStat {
  kind: CallKind;
  key: string;
  calls: number;
  avgMs: number;
}

export interface MethodStat {
  name: string;
  calls: number;
  avgMs: number;
}

export interface WindowSnapshot {
  totals: WindowTotals;
  routes: RouteStat[];
  calls: CallStat[];
  methods: MethodStat[];
}

export interface ImpactReason {
  verdict: "regression" | "changed";
  code: string;
  message: string;
}

export interface RateChange {
  before: number;
  after: number;
}

export interface RouteErrorRise {
  route: string;
  errorRateBefore: number;
  errorRateAfter: number;
  errorsAfter: number;
  requestsAfter: number;
}

export interface CallChange {
  kind: CallKind;
  key: string;
  calls: number;
}

export interface SlowerItem {
  name: string;
  avgMsBefore: number;
  avgMsAfter: number;
  callsPerRequest: number;
  addedMsPerRequest: number;
}

export interface StoppedRoute {
  route: string;
  requestsBefore: number;
}

export interface ImpactReport {
  verdict: ImpactVerdict;
  reasons: ImpactReason[];
  errorRate: RateChange;
  p95Ms: RateChange;
  throughputPerMinute: RateChange;
  requests: RateChange;
  routesWithMoreErrors: RouteErrorRise[];
  routesThatStopped: StoppedRoute[];
  newCalls: CallChange[];
  stoppedCalls: CallChange[];
  slowerMethods: SlowerItem[];
  slowerCalls: SlowerItem[];
}
