import type { MediaType, PickMode, WatchItem } from "./types";

export interface PickFilters {
  type: "any" | MediaType;
  /** Minutes; for series this is the episode length. Titles with unknown runtime are kept. */
  maxRuntime: number | null;
  genre: string | null;
}

export function sqliteTime(ts: string | null): number {
  if (!ts) return NaN;
  return Date.parse(ts.includes("T") ? ts : ts.replace(" ", "T") + "Z");
}

export function filterCandidates(items: WatchItem[], f: PickFilters, exclude: Set<number> = new Set()): WatchItem[] {
  return items.filter(
    (i) =>
      !exclude.has(i.id) &&
      (f.type === "any" || i.mediaType === f.type) &&
      (f.maxRuntime == null || i.runtime == null || i.runtime <= f.maxRuntime) &&
      (f.genre == null || i.genres.includes(f.genre)),
  );
}

/**
 * Picks the next title.
 * - pure: every candidate has the same chance.
 * - fair: titles you skipped within `cooldownDays` sit out (unless nothing else
 *   is left), older watchlist entries weigh more (1 + √(months on the list),
 *   capped at a year, so a 6-month-old title is ~3.4× as likely as a new one)
 *   and starred titles count double.
 */
export function pickNext(
  pool: WatchItem[],
  mode: PickMode,
  cooldownDays: number,
  rng: () => number = Math.random,
  now: number = Date.now(),
): WatchItem | null {
  if (pool.length === 0) return null;
  if (mode === "pure") return pool[Math.floor(rng() * pool.length)];
  const day = 86_400_000;
  const rested = pool.filter((i) => {
    const t = sqliteTime(i.lastSkippedAt);
    return Number.isNaN(t) || now - t > cooldownDays * day;
  });
  const choices = rested.length ? rested : pool;
  const weights = choices.map((i) => {
    const added = sqliteTime(i.addedAt);
    const days = Number.isNaN(added) ? 0 : Math.max(0, (now - added) / day);
    return (1 + Math.sqrt(Math.min(days, 365) / 30)) * (i.priority ? 2 : 1);
  });
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rng() * total;
  for (let k = 0; k < choices.length; k++) {
    r -= weights[k];
    if (r < 0) return choices[k];
  }
  return choices[choices.length - 1];
}
