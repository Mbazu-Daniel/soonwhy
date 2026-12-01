export type Severity = "low" | "medium" | "high" | "critical";

export interface Breadcrumb {
  type: string;
  message?: string;
  timestamp: string;
  data?: Record<string, unknown>;
}

export interface BrowserEvent {
  type: string;
  message: string;
  severity: Severity;
  stack?: string;
  url?: string;
  userAgent?: string;
  userId?: string;
  sessionId: string;
  attributes?: Record<string, unknown>;
  service: string;
  environment?: string;
  release: string;
  breadcrumbs: Breadcrumb[];
  timestamp: string;
}

export interface BreadcrumbOptions {
  clicks?: boolean;
  navigation?: boolean;
  console?: boolean;
  fetch?: boolean;
}

export interface ElementLike {
  tagName?: string;
  id?: string;
  className?: unknown;
  isContentEditable?: boolean;
  parentElement?: ElementLike | null;
  textContent?: string | null;
  getAttribute?(name: string): string | null;
}

export interface HistoryLike {
  pushState(...args: unknown[]): void;
  replaceState(...args: unknown[]): void;
}

export interface BrowserEnv {
  window: EventTarget & { fetch?: typeof fetch };
  document: EventTarget & { visibilityState?: string };
  console: Pick<Console, "log" | "info" | "warn" | "error" | "debug">;
  location: { href: string };
  history?: HistoryLike;
  navigator?: { userAgent?: string };
}

export interface BrowserSdkOptions {
  apiKey: string;
  apiUrl: string;
  service: string;
  release: string;
  environment?: string;
  userId?: string;
  ignoreErrors?: Array<string | RegExp>;
  beforeSend?: (event: BrowserEvent) => BrowserEvent | null;
  breadcrumbs?: BreadcrumbOptions;
  flushDelayMs?: number;
  fetch?: typeof fetch;
  env?: BrowserEnv;
}

export interface BrowserClient {
  captureException(error: unknown, attributes?: Record<string, unknown>): void;
  captureMessage(message: string, severity?: Severity, attributes?: Record<string, unknown>): void;
  addBreadcrumb(type: string, message?: string, data?: Record<string, unknown>): void;
  setUser(id: string | undefined): void;
  flush(): Promise<void>;
  close(): Promise<void>;
}
