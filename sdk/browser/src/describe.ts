import { LABELLED_TAGS, WEB_PROTOCOL_PATTERN, MAX_CRUMB_MESSAGE_LENGTH, MAX_CRUMB_TEXT_LENGTH, TEXT_ENTRY_TAGS } from "./constants.js";
import type { ElementLike } from "./types.js";

const ANCESTOR_DEPTH = 3;

function classesOf(element: ElementLike): string {
  const raw = element.className;
  const text = typeof raw === "string" ? raw : "";
  return text
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((name) => `.${name}`)
    .join("");
}

function isLabelled(element: ElementLike): boolean {
  const tag = (element.tagName ?? "").toUpperCase();
  return LABELLED_TAGS.has(tag) || element.getAttribute?.("role") === "button";
}

function targetOf(element: ElementLike): ElementLike {
  let current: ElementLike | null | undefined = element;
  for (let depth = 0; current && depth <= ANCESTOR_DEPTH; depth += 1) {
    if (isLabelled(current)) return current;
    current = current.parentElement;
  }
  return element;
}

function labelOf(element: ElementLike): string {
  const tag = (element.tagName ?? "").toUpperCase();
  if (TEXT_ENTRY_TAGS.has(tag) || element.isContentEditable) return "";
  const explicit = element.getAttribute?.("aria-label") ?? element.getAttribute?.("title");
  if (explicit) return explicit.slice(0, MAX_CRUMB_TEXT_LENGTH);
  if (!isLabelled(element)) return "";
  return (element.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_CRUMB_TEXT_LENGTH);
}

export function describeClick(element: ElementLike): string {
  const target = targetOf(element);
  const tag = (target.tagName ?? "unknown").toLowerCase();
  const id = target.id ? `#${target.id}` : "";
  const testId = target.getAttribute?.("data-testid");
  const selector = `${tag}${id}${classesOf(target)}${testId ? `[data-testid=${testId}]` : ""}`;
  const label = labelOf(target);
  return (label ? `${selector} "${label}"` : selector).slice(0, MAX_CRUMB_MESSAGE_LENGTH);
}

export function stripQuery(url: string): string {
  return url.split(/[?#]/)[0] ?? "";
}

export function pageUrlOf(href: string): string | undefined {
  return WEB_PROTOCOL_PATTERN.test(href) ? stripQuery(href) : undefined;
}
