import {
  PLAIN_QUOTED_NAME,
  SIGNED_VALUE,
  SQL_TOKEN,
  TRAILING_SEMICOLONS,
  VALUE_LIST,
  VALUE_ROWS,
} from "./normalize-query.constants";

function maskToken(token: string): string {
  if (token.startsWith("--") || token.startsWith("/*")) return " ";
  if (token.startsWith("'")) return "?";
  if (token.startsWith('"') || token.startsWith("`")) return token.replace(PLAIN_QUOTED_NAME, "$1");
  return "?";
}

export function normalizeQueryText(query: string): string {
  const text = query.trim();
  if (!text) return "";
  return text
    .replace(SQL_TOKEN, maskToken)
    .replace(SIGNED_VALUE, "$1 ?")
    .replace(VALUE_LIST, "in (?)")
    .replace(VALUE_ROWS, "values $1")
    .replace(/\s+/g, " ")
    .replace(TRAILING_SEMICOLONS, "")
    .trim()
    .toLowerCase();
}
