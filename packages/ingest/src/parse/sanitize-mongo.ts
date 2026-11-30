import { MONGO_NOISE_KEYS, MONGO_PLACEHOLDER } from "./sanitize-sql.constants";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

const noise = new Set(MONGO_NOISE_KEYS.map((key) => key.toLowerCase()));

function maskList(list: Json[]): Json[] {
  const masked = list.map(maskValue);
  return masked.filter((item, index) => index === 0 || JSON.stringify(item) !== JSON.stringify(masked[index - 1]));
}

function maskFields(object: { [key: string]: Json }, keys: string[]): { [key: string]: Json } {
  const result: { [key: string]: Json } = {};
  for (const key of [...keys].sort()) result[key] = maskValue(object[key]!);
  return result;
}

function maskObject(object: { [key: string]: Json }): { [key: string]: Json } {
  return maskFields(object, Object.keys(object));
}

function maskCommand(object: { [key: string]: Json }): { [key: string]: Json } {
  const [first, ...rest] = Object.keys(object).filter((key) => !noise.has(key.toLowerCase()));
  if (first === undefined) return {};
  const head = object[first]!;
  return { [first]: typeof head === "string" ? head : maskValue(head), ...maskFields(object, rest) };
}

function maskValue(value: Json): Json {
  if (Array.isArray(value)) return maskList(value);
  if (value !== null && typeof value === "object") return maskObject(value);
  return MONGO_PLACEHOLDER;
}

export function maskMongoCommand(text: string): string | undefined {
  try {
    const parsed = JSON.parse(text) as Json;
    if (parsed === null || typeof parsed !== "object") return undefined;
    const isCommand = !Array.isArray(parsed);
    return JSON.stringify(isCommand ? maskCommand(parsed as { [key: string]: Json }) : maskValue(parsed));
  } catch {
    return undefined;
  }
}
