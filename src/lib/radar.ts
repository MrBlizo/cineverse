import { backend } from "./backend";
import { DEMO, demoTrending } from "./demo";
import { collectionParts, companyId, radarMeta, releasesByCompanies, type DatedItem, type RadarMeta } from "./tmdb";
import type { CacheEntry, LibraryItem, MediaType, TmdbItem, WatchItem } from "./types";

/**
 * Release radar: news about what you watch.
 * - New seasons of series in your library.
 * - New and upcoming parts of movie collections (sequels, trilogies) you've
 *   watched or saved, and the next part you haven't seen yet.
 * - New releases from universes you follow (Marvel, DC, Lucasfilm) once two
 *   or more of your titles come from them.
 */
export type RadarKind = "season-new" | "season-soon" | "sequel-new" | "sequel-soon" | "collection-gap" | "universe";

export interface RadarItem {
  /** Stable id used for dismissing and for "already notified". */
  key: string;
  kind: RadarKind;
  /** The title to open or add (for seasons: the series). */
  item: TmdbItem;
  /** e.g. "Season 3 · 12 Mar 2027", "Coming 18 Dec 2026". */
  label: string;
  /** e.g. "Dune Collection", "Marvel", "You're watching it". */
  reason: string;
  /** Release or air date (YYYY-MM-DD) used for sorting. */
  date: string | null;
}

export interface Universe {
  id: string;
  name: string;
  /** TMDB company names; ids are looked up once and cached. */
  companies: string[];
}

export const UNIVERSES: Universe[] = [
  { id: "marvel", name: "Marvel", companies: ["Marvel Studios"] },
  { id: "dc", name: "DC", companies: ["DC Studios", "DC Films", "DC Entertainment"] },
  { id: "lucasfilm", name: "Star Wars & Lucasfilm", companies: ["Lucasfilm Ltd."] },
];

/** A universe counts as followed from this many titles in your library or watchlist. */
const FOLLOW_AT = 2;
const DAY = 86_400_000;
const AGE = { movie: 14 * DAY, tv: 3 * DAY, collection: 7 * DAY, company: 60 * DAY, universe: DAY };

export const KIND_LABEL: Record<RadarKind, string> = {
  "season-new": "New season",
  "season-soon": "Season coming",
  "sequel-new": "New in a collection",
  "sequel-soon": "Sequel coming",
  "collection-gap": "Not seen yet",
  universe: "Universe",
};

const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
export function formatDate(date: string | null, language = "en-US"): string {
  if (!date) return "Date to be announced";
  const d = new Date(`${date}T12:00:00`);
  // The year only when it isn't this year: keeps the card's date line short.
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(language, sameYear ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" });
}

interface ScanInput {
  key: string;
  language: string;
  library: LibraryItem[];
  watchlist: WatchItem[];
  onProgress?: (done: number, total: number) => void;
}

export interface ScanResult {
  items: RadarItem[];
  /** Universes you follow, with how many of your titles come from each. */
  followed: { universe: Universe; count: number }[];
}

/** Runs `fn` over `items` with at most `n` in flight. */
async function pool<T, R>(items: T[], n: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    }),
  );
  return out;
}

/** Reads cached values under a prefix, dropping entries older than maxAge. */
async function cached<T>(prefix: string, maxAge: number): Promise<Map<string, T>> {
  const rows = await backend.cacheGet(prefix);
  const now = Date.now();
  const m = new Map<string, T>();
  for (const r of rows) {
    const t = Date.parse(r.fetchedAt.replace(" ", "T") + "Z");
    if (Number.isFinite(t) && now - t < maxAge) {
      try {
        m.set(r.key, JSON.parse(r.value) as T);
      } catch {
        /* a broken entry is simply fetched again */
      }
    }
  }
  return m;
}

export async function scanRadar({ key, language, library, watchlist, onProgress }: ScanInput): Promise<ScanResult> {
  if (DEMO) return demoRadar();
  const today = iso(Date.now());
  const owned = new Set<string>([
    ...library.map((i) => `${i.mediaType}:${i.tmdbId}`),
    ...watchlist.map((i) => `${i.mediaType}:${i.tmdbId}`),
  ]);
  const watched = new Set(library.filter((i) => i.status !== "planned").map((i) => `${i.mediaType}:${i.tmdbId}`));
  const libraryBy = new Map(library.map((i) => [`${i.mediaType}:${i.tmdbId}`, i]));

  // 1. Franchise facts for every title in the library and watchlist.
  const titles = new Map<string, { tmdbId: number; mediaType: MediaType; title: string; posterPath: string | null; backdropPath: string | null; year: number | null }>();
  for (const t of [...library.filter((i) => i.status !== "dropped"), ...watchlist]) titles.set(`${t.mediaType}:${t.tmdbId}`, t);
  const movieMeta = await cached<RadarMeta>("meta:movie:", AGE.movie);
  const tvMeta = await cached<RadarMeta>("meta:tv:", AGE.tv);
  const meta = new Map<string, RadarMeta>([...movieMeta, ...tvMeta].map(([k, v]) => [k.slice(5), v]));
  const missing = [...titles.entries()].filter(([k]) => !meta.has(k));
  const fresh: CacheEntry[] = [];
  let done = titles.size - missing.length;
  onProgress?.(done, titles.size);
  await pool(missing, 8, async ([k, t]) => {
    try {
      const m = await radarMeta(key, t);
      meta.set(k, m);
      fresh.push({ key: `meta:${k}`, value: JSON.stringify(m), fetchedAt: "" });
    } catch {
      /* skip this title this time */
    }
    onProgress?.(++done, titles.size);
  });
  if (fresh.length) await backend.cachePut(fresh);

  const items: RadarItem[] = [];
  const add = (r: RadarItem) => items.push(r);

  // 2. New seasons of series you've watched.
  for (const [k, m] of meta) {
    if (!k.startsWith("tv:")) continue;
    const lib = libraryBy.get(k);
    const t = titles.get(k);
    if (!lib || lib.status === "planned" || lib.status === "dropped" || !t) continue;
    const soon = m.seasons.find((s) => s.number > 1 && s.airDate && s.airDate > today && s.airDate <= iso(Date.now() + 365 * DAY));
    const recent = [...m.seasons]
      .reverse()
      .find((s) => s.number > 1 && s.airDate && s.airDate <= today && s.airDate >= iso(Date.now() - 90 * DAY));
    const pick = recent ?? soon;
    if (!pick) continue;
    // Already past that season? Then it isn't news.
    if (lib.nextEpisode && lib.nextEpisode.seasonNumber > pick.number) continue;
    const isNew = pick === recent;
    add({
      key: `season:${t.tmdbId}:${pick.number}`,
      kind: isNew ? "season-new" : "season-soon",
      item: toItem(t, "tv"),
      label: isNew ? `Season ${pick.number} out ${formatDate(pick.airDate, language)}` : `Season ${pick.number} · ${formatDate(pick.airDate, language)}`,
      reason: lib.status === "completed" ? "You finished the earlier seasons" : "You're watching it",
      date: pick.airDate,
    });
  }

  // 3. Collections: sequels and parts you haven't seen.
  const collections = new Map<number, { name: string; members: string[] }>();
  for (const [k, m] of meta) {
    if (!k.startsWith("movie:") || !m.collection) continue;
    const c = collections.get(m.collection.id) ?? { name: m.collection.name, members: [] };
    c.members.push(k);
    collections.set(m.collection.id, c);
  }
  const collCache = await cached<{ name: string; parts: DatedItem[] }>("collection:", AGE.collection);
  const collFresh: CacheEntry[] = [];
  await pool([...collections.keys()], 6, async (id) => {
    if (collCache.has(`collection:${id}`)) return;
    try {
      const c = await collectionParts(key, id, language);
      collCache.set(`collection:${id}`, c);
      collFresh.push({ key: `collection:${id}`, value: JSON.stringify(c), fetchedAt: "" });
    } catch {
      /* try again next scan */
    }
  });
  if (collFresh.length) await backend.cachePut(collFresh);
  for (const [id, c] of collections) {
    const data = collCache.get(`collection:${id}`);
    if (!data) continue;
    const seen = data.parts.filter((p) => watched.has(`movie:${p.tmdbId}`)).length;
    let gapShown = false;
    data.parts.forEach((p, idx) => {
      const k = `movie:${p.tmdbId}`;
      if (owned.has(k)) return;
      const name = data.name || c.name;
      if (p.date && p.date > today && p.date <= iso(Date.now() + 3 * 365 * DAY)) {
        add({ key: `sequel:${p.tmdbId}`, kind: "sequel-soon", item: p, label: `Coming ${formatDate(p.date, language)}`, reason: name, date: p.date });
      } else if (!p.date) {
        add({ key: `sequel:${p.tmdbId}`, kind: "sequel-soon", item: p, label: "Announced", reason: name, date: null });
      } else if (p.date >= iso(Date.now() - 365 * DAY)) {
        add({ key: `sequel:${p.tmdbId}`, kind: "sequel-new", item: p, label: `Out ${formatDate(p.date, language)}`, reason: name, date: p.date });
      } else if (seen > 0 && !gapShown) {
        // Only the first part you're missing, so a long series doesn't flood the row.
        gapShown = true;
        add({
          key: `gap:${p.tmdbId}`,
          kind: "collection-gap",
          item: p,
          label: `Part ${idx + 1} of ${data.parts.length} · ${p.year ?? ""}`.trim(),
          reason: `${name}: you've seen ${seen}`,
          date: p.date,
        });
      }
    });
  }

  // 4. Universes you follow.
  const companies = await cached<number | null>("company:", AGE.company);
  const companyFresh: CacheEntry[] = [];
  for (const u of UNIVERSES)
    for (const name of u.companies) {
      if (companies.has(`company:${name}`)) continue;
      try {
        const id = await companyId(key, name);
        companies.set(`company:${name}`, id);
        companyFresh.push({ key: `company:${name}`, value: JSON.stringify(id), fetchedAt: "" });
      } catch {
        /* next scan */
      }
    }
  if (companyFresh.length) await backend.cachePut(companyFresh);
  const followed: ScanResult["followed"] = [];
  const uniCache = await cached<DatedItem[]>("universe:", AGE.universe);
  const uniFresh: CacheEntry[] = [];
  for (const u of UNIVERSES) {
    const ids = u.companies.map((n) => companies.get(`company:${n}`)).filter((x): x is number => typeof x === "number");
    if (!ids.length) continue;
    const count = [...meta.entries()].filter(([k, m]) => titles.has(k) && m.companies.some((c) => ids.includes(c))).length;
    if (count < FOLLOW_AT) continue;
    followed.push({ universe: u, count });
    for (const type of ["movie", "tv"] as const) {
      const ck = `universe:${u.id}:${type}`;
      let list = uniCache.get(ck);
      if (!list) {
        try {
          list = await releasesByCompanies(key, type, ids, iso(Date.now() - 60 * DAY), language);
          uniFresh.push({ key: ck, value: JSON.stringify(list), fetchedAt: "" });
        } catch {
          continue;
        }
      }
      for (const r of list.slice(0, 12)) {
        if (owned.has(`${r.mediaType}:${r.tmdbId}`)) continue;
        add({
          key: `universe:${r.mediaType}:${r.tmdbId}`,
          kind: "universe",
          item: r,
          label: r.date && r.date > today ? `Coming ${formatDate(r.date, language)}` : `Out ${formatDate(r.date, language)}`,
          reason: u.name,
          date: r.date,
        });
      }
    }
  }
  if (uniFresh.length) await backend.cachePut(uniFresh);

  return { items: rank(dedupe(items), today), followed };
}

function toItem(t: { tmdbId: number; mediaType: MediaType; title: string; posterPath: string | null; backdropPath: string | null; year: number | null }, type: MediaType): TmdbItem {
  return { tmdbId: t.tmdbId, mediaType: type, title: t.title, year: t.year, posterPath: t.posterPath, backdropPath: t.backdropPath, overview: "", genreIds: [], voteAverage: null };
}

/** One card per title: a sequel or season beats the same title seen through a universe. */
function dedupe(items: RadarItem[]): RadarItem[] {
  const order: RadarKind[] = ["season-new", "season-soon", "sequel-new", "sequel-soon", "collection-gap", "universe"];
  const best = new Map<string, RadarItem>();
  for (const r of items) {
    const k = r.kind.startsWith("season") ? r.key : `${r.item.mediaType}:${r.item.tmdbId}`;
    const cur = best.get(k);
    if (!cur || order.indexOf(r.kind) < order.indexOf(cur.kind)) best.set(k, r);
  }
  return [...best.values()];
}

/** Out now first (newest first), then coming soon (soonest first), then parts you missed. */
function rank(items: RadarItem[], today: string): RadarItem[] {
  const bucket = (r: RadarItem) => (r.kind === "collection-gap" ? 2 : r.date && r.date <= today ? 0 : 1);
  return items.sort((a, b) => {
    const d = bucket(a) - bucket(b);
    if (d) return d;
    if (bucket(a) === 0) return (b.date ?? "").localeCompare(a.date ?? "");
    return (a.date ?? "9999").localeCompare(b.date ?? "9999");
  });
}

/** Radar items that are news (not old parts of a collection) and haven't been notified yet. */
export function newsFor(items: RadarItem[], seen: Set<string>): RadarItem[] {
  return items.filter((r) => r.kind !== "collection-gap" && !seen.has(r.key));
}

function demoRadar(): ScanResult {
  const movies = demoTrending("movie");
  const shows = demoTrending("tv");
  const day = (n: number) => iso(Date.now() + n * DAY);
  const mk = (item: TmdbItem, kind: RadarKind, label: string, reason: string, date: string | null): RadarItem => ({
    key: `${kind}:${item.mediaType}:${item.tmdbId}`,
    kind,
    item,
    label,
    reason,
    date,
  });
  return {
    items: [
      mk(shows[0], "season-new", `Season 3 out ${formatDate(day(-4))}`, "You're watching it", day(-4)),
      mk(movies[1], "sequel-new", `Out ${formatDate(day(-20))}`, "Glass Harbor Collection", day(-20)),
      mk(movies[2], "universe", `Coming ${formatDate(day(12))}`, "Marvel", day(12)),
      mk(shows[1], "season-soon", `Season 2 · ${formatDate(day(45))}`, "You finished the earlier seasons", day(45)),
      mk(movies[3], "sequel-soon", `Coming ${formatDate(day(160))}`, "Northern Lights Collection", day(160)),
      mk(movies[4], "collection-gap", "Part 2 of 3 · 2019", "Northern Lights Collection: you've seen 1", "2019-05-01"),
    ].filter((r) => r.item),
    followed: [{ universe: UNIVERSES[0], count: 4 }],
  };
}
