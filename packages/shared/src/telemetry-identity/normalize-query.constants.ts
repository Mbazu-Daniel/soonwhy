export const SQL_TOKEN =
  /'(?:''|[^'])*'|"(?:""|[^"])*"|`[^`]*`|--[^\r\n]*|\/\*[\s\S]*?\*\/|\$\d+|\b0x[0-9a-f]+\b|\b\d+(?:\.\d+)?(?:e[+-]?\d+)?\b/gi;

export const PLAIN_QUOTED_NAME = /^["`]([a-z_][a-z0-9_]*)["`]$/;
export const SIGNED_VALUE = /([=<>(,]|\b(?:in|limit|offset|between|and|or|by)\b)\s*-\s*\?/gi;
export const VALUE_ROWS = /\bvalues\s*(\([^()]*\))(?:\s*,\s*\([^()]*\))+/gi;
export const VALUE_LIST = /\bin\s*\([^()]*\)/gi;
export const TRAILING_SEMICOLONS = /[;\s]+$/;
