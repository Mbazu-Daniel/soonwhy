import { CLIENT_EVENTS_PATH, MAX_BATCH_BYTES, MAX_BATCH_EVENTS, RETRY_DELAY_MS } from "./constants.js";
import type { BrowserEvent } from "./types.js";

export interface TransportOptions {
  apiUrl: string;
  apiKey: string;
  fetch: typeof fetch;
  retryDelayMs?: number;
}

export interface Transport {
  send(events: BrowserEvent[], keepalive?: boolean): Promise<void>;
  readonly url: string;
}

const encoder = new TextEncoder();
const ENVELOPE_BYTES = 16;

function sizeOf(event: BrowserEvent): number {
  return encoder.encode(JSON.stringify(event)).length;
}

function shrink(event: BrowserEvent): BrowserEvent | null {
  if (sizeOf(event) <= MAX_BATCH_BYTES) return event;
  const lean = { ...event, breadcrumbs: [] };
  if (sizeOf(lean) <= MAX_BATCH_BYTES) return lean;
  const { stack: _stack, ...withoutStack } = lean;
  return sizeOf(withoutStack) <= MAX_BATCH_BYTES ? withoutStack : null;
}

export function chunkEvents(events: BrowserEvent[]): BrowserEvent[][] {
  const chunks: BrowserEvent[][] = [];
  let current: BrowserEvent[] = [];
  let bytes = ENVELOPE_BYTES;
  for (const original of events) {
    const event = shrink(original);
    if (!event) continue;
    const size = sizeOf(event);
    if (current.length > 0 && (current.length >= MAX_BATCH_EVENTS || bytes + size + 1 > MAX_BATCH_BYTES)) {
      chunks.push(current);
      current = [];
      bytes = ENVELOPE_BYTES;
    }
    current.push(event);
    bytes += size + 1;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

async function post(options: TransportOptions, url: string, chunk: BrowserEvent[], keepalive: boolean): Promise<"sent" | "retry" | "drop"> {
  try {
    const response = await options.fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${options.apiKey}` },
      body: JSON.stringify({ events: chunk }),
      keepalive,
    });
    if (response.ok) return "sent";
    return response.status >= 500 || response.status === 429 ? "retry" : "drop";
  } catch {
    return "retry";
  }
}

export function createTransport(options: TransportOptions): Transport {
  const url = `${options.apiUrl.replace(/\/+$/, "")}${CLIENT_EVENTS_PATH}`;
  const delay = options.retryDelayMs ?? RETRY_DELAY_MS;
  return {
    url,
    async send(events, keepalive = false) {
      for (const chunk of chunkEvents(events)) {
        const first = await post(options, url, chunk, keepalive);
        if (first !== "retry" || keepalive) continue;
        await new Promise((resolve) => setTimeout(resolve, delay));
        await post(options, url, chunk, false);
      }
    },
  };
}
