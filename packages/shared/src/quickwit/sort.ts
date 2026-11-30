const DIRECTION_SUFFIX = /^(.+):(asc|desc)$/i;

export function quickwitSort(sortBy: readonly string[]): string {
  return sortBy
    .map((entry) => {
      const match = DIRECTION_SUFFIX.exec(entry);
      if (!match) return entry;
      return match[2]?.toLowerCase() === "asc" ? `-${match[1]}` : (match[1] ?? entry);
    })
    .join(",");
}
