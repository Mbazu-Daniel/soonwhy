export function setBoundedTimestamp(
  state: Map<string, number>,
  key: string,
  value: number,
  maxEntries: number,
): void {
  state.delete(key);
  state.set(key, value);
  while (state.size > maxEntries) {
    const oldest = state.keys().next().value as string | undefined;
    if (oldest === undefined) break;
    state.delete(oldest);
  }
}
