const SEPARATOR = "|";
const ESCAPE = "\\";

export function joinCompositeKey(parts: readonly string[]): string {
  return parts.map((part) => part.replace(/[\\|]/g, "\\$&")).join(SEPARATOR);
}

export function splitCompositeKey(key: string): string[] {
  const parts: string[] = [];
  let current = "";
  for (let index = 0; index < key.length; index += 1) {
    const char = key[index]!;
    if (char === ESCAPE && index + 1 < key.length) {
      index += 1;
      current += key[index];
    } else if (char === SEPARATOR) {
      parts.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  parts.push(current);
  return parts;
}
