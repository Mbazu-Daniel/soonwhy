import { BreadcrumbBuffer } from "./breadcrumbs.js";
import { DEFAULT_IGNORED_ERRORS, FLUSH_DELAY_MS, MAX_ENVIRONMENT_LENGTH, MAX_MESSAGE_LENGTH, MAX_QUEUE_EVENTS, MAX_RELEASE_LENGTH, MAX_SERVICE_LENGTH, MAX_STACK_LENGTH, MAX_TYPE_LENGTH } from "./constants.js";
import { pageUrlOf } from "./describe.js";
import { EventGate, isIgnored } from "./filters.js";
import { instrumentClicks, instrumentConsole, instrumentErrors, instrumentFetch, instrumentNavigation, toErrorInfo, type ErrorInfo, type Uninstall } from "./instrument.js";
import { newSessionId } from "./session.js";
import { createTransport } from "./transport.js";
import type { BrowserClient, BrowserEnv, BrowserEvent, BrowserSdkOptions, Severity } from "./types.js";

const NOOP_CLIENT: BrowserClient = {
  captureException: () => {},
  captureMessage: () => {},
  addBreadcrumb: () => {},
  setUser: () => {},
  flush: async () => {},
  close: async () => {},
};

function defaultEnv(): BrowserEnv | null {
  const scope = globalThis as unknown as Partial<{ window: BrowserEnv["window"] & { location: BrowserEnv["location"]; history: BrowserEnv["history"]; navigator: BrowserEnv["navigator"] }; document: BrowserEnv["document"]; console: BrowserEnv["console"] }>;
  if (!scope.window || !scope.document) return null;
  return { window: scope.window, document: scope.document, console: scope.console ?? console, location: scope.window.location, history: scope.window.history, navigator: scope.window.navigator };
}

function missingOption(options: BrowserSdkOptions): string | null {
  for (const key of ["apiKey", "apiUrl", "service", "release"] as const) {
    if (!options[key]) return key;
  }
  return null;
}

function attempt(action: () => void): void {
  try {
    action();
  } catch {
    return;
  }
}

export function init(options: BrowserSdkOptions): BrowserClient {
  const env = options.env ?? defaultEnv();
  if (!env) return NOOP_CLIENT;
  const missing = missingOption(options);
  if (missing) {
    env.console.warn(`[Soonwhy] The browser SDK is off: ${missing} is required.`);
    return NOOP_CLIENT;
  }
  const rawFetch = options.fetch ?? env.window.fetch?.bind(env.window);
  if (!rawFetch) {
    env.console.warn("[Soonwhy] The browser SDK is off: fetch is not available.");
    return NOOP_CLIENT;
  }

  const transport = createTransport({ apiUrl: options.apiUrl, apiKey: options.apiKey, fetch: rawFetch });
  const buffer = new BreadcrumbBuffer();
  const gate = new EventGate();
  const sessionId = newSessionId();
  const ignored = [...DEFAULT_IGNORED_ERRORS, ...(options.ignoreErrors ?? [])];
  const crumbs = { clicks: true, navigation: true, console: true, fetch: true, ...options.breadcrumbs };
  let userId = options.userId;
  let queue: BrowserEvent[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;

  const add = (type: string, message?: string, data?: Record<string, unknown>) => {
    if (!closed) buffer.add(type, message, data);
  };

  const flush = async (keepalive = false): Promise<void> => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    const events = queue;
    queue = [];
    if (events.length > 0) await transport.send(events, keepalive);
  };

  const schedule = () => {
    if (timer === undefined) timer = setTimeout(() => void flush(), options.flushDelayMs ?? FLUSH_DELAY_MS);
  };

  const accept = (type: string, info: ErrorInfo, severity: Severity, attributes?: Record<string, unknown>) => {
    if (closed || isIgnored(info.message, ignored)) return;
    const now = Date.now();
    if (!gate.allow(`${type}|${info.message}|${(info.stack ?? "").slice(0, 200)}`, now)) return;
    const url = pageUrlOf(env.location.href);
    let event: BrowserEvent | null = {
      type: type.slice(0, MAX_TYPE_LENGTH),
      message: info.message.slice(0, MAX_MESSAGE_LENGTH),
      severity,
      ...(info.stack ? { stack: info.stack.slice(0, MAX_STACK_LENGTH) } : {}),
      ...(url ? { url } : {}),
      ...(env.navigator?.userAgent ? { userAgent: env.navigator.userAgent } : {}),
      ...(userId ? { userId } : {}),
      sessionId,
      ...(attributes ? { attributes } : {}),
      service: options.service.slice(0, MAX_SERVICE_LENGTH),
      ...(options.environment ? { environment: options.environment.slice(0, MAX_ENVIRONMENT_LENGTH) } : {}),
      release: options.release.slice(0, MAX_RELEASE_LENGTH),
      breadcrumbs: buffer.snapshot(),
      timestamp: new Date(now).toISOString(),
    };
    if (options.beforeSend) {
      try {
        event = options.beforeSend(event);
      } catch {
        return;
      }
    }
    if (!event) return;
    queue.push(event);
    if (queue.length > MAX_QUEUE_EVENTS) queue.splice(0, queue.length - MAX_QUEUE_EVENTS);
    schedule();
  };

  const uninstall: Uninstall[] = [];
  uninstall.push(instrumentErrors(env.window, ({ type, info }) => attempt(() => accept(type, info, "high"))));
  if (crumbs.clicks) uninstall.push(instrumentClicks(env.document, add));
  if (crumbs.navigation) uninstall.push(instrumentNavigation(env, add));
  if (crumbs.console) uninstall.push(instrumentConsole(env.console, add));
  if (crumbs.fetch) uninstall.push(instrumentFetch(env.window, add, (url) => url === transport.url));

  const onHide = () => {
    if (env.document.visibilityState === undefined || env.document.visibilityState === "hidden") void flush(true);
  };
  env.window.addEventListener("pagehide", onHide);
  env.document.addEventListener("visibilitychange", onHide);

  return {
    captureException: (error, attributes) => attempt(() => accept("error", toErrorInfo(error), "medium", attributes)),
    captureMessage: (message, severity = "medium", attributes) =>
      attempt(() => accept(severity === "low" ? "message" : "error_message", { message }, severity, attributes)),
    addBreadcrumb: (type, message, data) => attempt(() => add(type, message, data)),
    setUser: (id) => {
      userId = id;
    },
    flush: () => flush(),
    close: async () => {
      if (closed) return;
      closed = true;
      await flush();
      for (const remove of uninstall.reverse()) attempt(remove);
      env.window.removeEventListener("pagehide", onHide);
      env.document.removeEventListener("visibilitychange", onHide);
    },
  };
}
