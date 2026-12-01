import type { BrowserEnv } from "./types.js";

export interface FakeBrowser {
  env: BrowserEnv;
  window: EventTarget & { fetch?: typeof fetch };
  document: EventTarget & { visibilityState?: string };
  location: { href: string };
  logs: string[];
  fetchCalls: Array<{ url: string; init: RequestInit }>;
  posted: () => Array<Record<string, any>>;
  setHref(href: string): void;
}

export function fakeBrowser(respond: (url: string) => number = () => 200): FakeBrowser {
  const window = new EventTarget() as EventTarget & { fetch?: typeof fetch };
  const document = new EventTarget() as EventTarget & { visibilityState?: string };
  const location = { href: "https://shop.example.com/cart?coupon=SECRET#top" };
  const logs: string[] = [];
  const fetchCalls: FakeBrowser["fetchCalls"] = [];
  window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    fetchCalls.push({ url, init: init ?? {} });
    return new Response(null, { status: respond(url) });
  }) as typeof fetch;
  const history = {
    pushState: (_state: unknown, _title: string, url?: string) => {
      if (url) location.href = new URL(url, location.href).toString();
    },
    replaceState: (_state: unknown, _title: string, url?: string) => {
      if (url) location.href = new URL(url, location.href).toString();
    },
  };
  const consoleLike = {
    log: (...args: unknown[]) => void logs.push(`log:${args.join(" ")}`),
    info: (...args: unknown[]) => void logs.push(`info:${args.join(" ")}`),
    warn: (...args: unknown[]) => void logs.push(`warn:${args.join(" ")}`),
    error: (...args: unknown[]) => void logs.push(`error:${args.join(" ")}`),
    debug: (...args: unknown[]) => void logs.push(`debug:${args.join(" ")}`),
  };
  const env: BrowserEnv = { window, document, console: consoleLike, location, history, navigator: { userAgent: "TestAgent/1.0" } };
  return {
    env,
    window,
    document,
    location,
    logs,
    fetchCalls,
    posted: () =>
      fetchCalls
        .filter((call) => call.url.endsWith("/api/v1/client-events"))
        .flatMap((call) => (JSON.parse(String(call.init.body)) as { events: Array<Record<string, any>> }).events),
    setHref: (href) => {
      location.href = href;
    },
  };
}

export function fireError(target: EventTarget, error: unknown, message = "x"): void {
  const event = new Event("error") as Event & { error?: unknown; message?: string };
  event.error = error;
  event.message = message;
  target.dispatchEvent(event);
}

export function fireRejection(target: EventTarget, reason: unknown): void {
  const event = new Event("unhandledrejection") as Event & { reason?: unknown };
  event.reason = reason;
  target.dispatchEvent(event);
}

export function fireClick(target: EventTarget, element: Record<string, unknown>): void {
  const event = new Event("click") as Event & { target?: unknown };
  Object.defineProperty(event, "target", { value: element });
  target.dispatchEvent(event);
}
