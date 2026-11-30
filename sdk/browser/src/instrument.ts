import { callSiteFor, captureCallSite, rememberCallSite } from "./call-site.js";
import { describeClick, stripQuery } from "./describe.js";
import type { BrowserEnv, ElementLike } from "./types.js";

export type Uninstall = () => void;
export type AddCrumb = (type: string, message?: string, data?: Record<string, unknown>) => void;

export interface ErrorInfo {
  message: string;
  stack?: string;
}

export interface Reported {
  type: string;
  info: ErrorInfo;
}

function attempt(action: () => void): void {
  try {
    action();
  } catch {
    return;
  }
}

const CONSOLE_METHODS = ["log", "info", "warn", "error", "debug"] as const;

export function toErrorInfo(value: unknown): ErrorInfo {
  if (value && typeof value === "object" && "message" in value) {
    const error = value as { name?: unknown; message?: unknown; stack?: unknown };
    const name = typeof error.name === "string" && error.name ? `${error.name}: ` : "";
    const callSite = callSiteFor(value);
    const own = typeof error.stack === "string" ? error.stack : undefined;
    const stack = callSite ? `${name}${String(error.message)}\n${callSite}` : own;
    return { message: `${name}${String(error.message)}`, ...(stack ? { stack } : {}) };
  }
  if (typeof value === "string") return { message: value };
  try {
    return { message: `Non-error thrown: ${JSON.stringify(value)}` };
  } catch {
    return { message: "Non-error thrown" };
  }
}

function formatArguments(args: unknown[]): string {
  return args
    .map((arg) => {
      if (typeof arg === "string") return arg;
      if (arg instanceof Error) return arg.message;
      try {
        return JSON.stringify(arg) ?? String(arg);
      } catch {
        return "[unserializable]";
      }
    })
    .join(" ");
}

export function instrumentErrors(win: BrowserEnv["window"], report: (reported: Reported) => void): Uninstall {
  const onError = (event: Event) => {
    const detail = event as Event & { error?: unknown; message?: string };
    if (detail.error === undefined && !detail.message) return;
    report({ type: "error", info: detail.error !== undefined ? toErrorInfo(detail.error) : { message: String(detail.message) } });
  };
  const onRejection = (event: Event) => {
    report({ type: "unhandled_rejection", info: toErrorInfo((event as Event & { reason?: unknown }).reason) });
  };
  win.addEventListener("error", onError);
  win.addEventListener("unhandledrejection", onRejection);
  return () => {
    win.removeEventListener("error", onError);
    win.removeEventListener("unhandledrejection", onRejection);
  };
}

export function instrumentClicks(doc: BrowserEnv["document"], add: AddCrumb): Uninstall {
  const onClick = (event: Event) => {
    const target = event.target as ElementLike | null;
    if (target) add("click", describeClick(target));
  };
  doc.addEventListener("click", onClick, true);
  return () => doc.removeEventListener("click", onClick, true);
}

export function instrumentNavigation(env: BrowserEnv, add: AddCrumb): Uninstall {
  let current = stripQuery(env.location.href);
  const record = () => {
    const next = stripQuery(env.location.href);
    if (next === current) return;
    add("navigation", `${current} → ${next}`, { from: current, to: next });
    current = next;
  };
  const history = env.history;
  const originals = history ? { push: history.pushState, replace: history.replaceState } : null;
  if (history && originals) {
    history.pushState = function (...args: unknown[]) {
      const result = originals.push.apply(history, args);
      record();
      return result;
    };
    history.replaceState = function (...args: unknown[]) {
      const result = originals.replace.apply(history, args);
      record();
      return result;
    };
  }
  env.window.addEventListener("popstate", record);
  env.window.addEventListener("hashchange", record);
  return () => {
    if (history && originals) {
      history.pushState = originals.push;
      history.replaceState = originals.replace;
    }
    env.window.removeEventListener("popstate", record);
    env.window.removeEventListener("hashchange", record);
  };
}

export function instrumentConsole(target: BrowserEnv["console"], add: AddCrumb): Uninstall {
  const originals = new Map<string, (...args: unknown[]) => void>();
  for (const method of CONSOLE_METHODS) {
    const original = target[method] as (...args: unknown[]) => void;
    originals.set(method, original);
    target[method] = (...args: unknown[]) => {
      attempt(() => add("console", formatArguments(args), { level: method }));
      original.apply(target, args);
    };
  }
  return () => {
    for (const method of CONSOLE_METHODS) target[method] = originals.get(method) as never;
  };
}

function requestOf(input: unknown, init: { method?: string } | undefined): { method: string; url: string } {
  const request = input as { url?: string; method?: string };
  const url = typeof input === "string" ? input : (request.url ?? String(input));
  return { method: (init?.method ?? request.method ?? "GET").toUpperCase(), url: stripQuery(url) };
}

export function instrumentFetch(win: BrowserEnv["window"], add: AddCrumb, ignore: (url: string) => boolean): Uninstall {
  const original = win.fetch;
  if (!original) return () => {};
  const wrapped = function (input: RequestInfo | URL, init?: RequestInit) {
    const { method, url } = requestOf(input, init);
    const started = Date.now();
    const callSite = captureCallSite();
    return original.call(win, input, init).then(
      (response) => {
        if (!ignore(url)) add("http", `${method} ${url}`, { status: response.status, durationMs: Date.now() - started });
        return response;
      },
      (error: unknown) => {
        if (!ignore(url)) add("http", `${method} ${url}`, { error: "network", durationMs: Date.now() - started });
        rememberCallSite(error, callSite);
        throw error;
      },
    );
  };
  win.fetch = wrapped as typeof fetch;
  return () => {
    win.fetch = original;
  };
}
