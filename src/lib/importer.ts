/**
 * Import pipeline: read a list (Cineverse JSON or IMDb CSV export), match each
 * row to a TMDB title, then write the confirmed rows to the library/watchlist.
 */
import { backend } from "./backend";
import { findByImdb, searchTyped, seasonsWithEpisodes, titleBasics } from "./tmdb";
import type { ImportAction, ImportFile, ImportItem, LibraryItem, TmdbItem } from "./types";

export type MatchState = "found" | "check" | "missing" | "error";

export interface ImportRow {
  id: number;
  item: ImportItem;
  state: MatchState | "pending";
  match: TmdbItem | null;
  include: boolean;
  /** Why the row is switched off by default. */
  skipReason?: string;
  error?: string;
}

export const importId = (f: ImportFile) => `${f.name}|${f.createdAt}|${f.items.length}`;

/** Minimal RFC 4180 CSV parser (quoted fields, escaped quotes, newlines in quotes). */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  const [head, ...body] = rows.filter((r) => r.some((x) => x.trim() !== ""));
  if (!head) return [];
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? "").trim()])));
}

/** Turns an IMDb list or ratings export into an import file. */
export function fromImdbCsv(text: string, fileName: string, action: ImportAction): ImportFile {
  const rows = parseCsv(text);
  if (!rows.length || !("Const" in rows[0])) {
    throw new Error(
      `“${fileName}” doesn't look like an IMDb export (no “Const” column). On IMDb, open the list, choose ⋯ → Export, and pick the downloaded .csv.`,
    );
  }
  const items: ImportItem[] = rows
    .filter((r) => /^tt\d+$/.test(r.Const))
    .map((r) => {
      const your = Number(r["Your Rating"]);
      const kind = (r["Title Type"] || "").toLowerCase();
      return {
        title: r.Title,
        year: Number(r.Year) || null,
        type: kind.startsWith("tv series") || kind.startsWith("tv mini") ? "tv" : "movie",
        imdbId: r.Const,
        action,
        rating: your >= 1 && your <= 10 ? your / 2 : null,
        source: `IMDb · ${fileName}`,
      };
    });
  return { version: 1, name: fileName, createdAt: new Date().toISOString().slice(0, 10), items };
}

/**
 * Letterboxd export (unzip it first). Works with diary.csv (dated viewings,
 * kept as diary entries), reviews.csv, ratings.csv, watched.csv and
 * watchlist.csv: the file is recognised by its columns and name.
 */
export function fromLetterboxdCsv(text: string, fileName: string): ImportFile {
  const rows = parseCsv(text);
  if (!rows.length || !("Letterboxd URI" in rows[0])) {
    throw new Error(
      `“${fileName}” doesn't look like a Letterboxd export (no “Letterboxd URI” column). On letterboxd.com: Settings → Import & Export → Export your data, unzip it, then pick diary.csv, ratings.csv, watched.csv or watchlist.csv.`,
    );
  }
  const lower = fileName.toLowerCase();
  const dated = "Watched Date" in rows[0];
  const action: ImportAction = lower.includes("watchlist") ? "watchlist" : "watched";
  const items: ImportItem[] = rows
    .filter((r) => r.Name)
    .map((r) => {
      const rating = Number(r.Rating);
      const watchedOn = dated && /^\d{4}-\d{2}-\d{2}$/.test(r["Watched Date"]) ? r["Watched Date"] : null;
      return {
        title: r.Name,
        year: Number(r.Year) || null,
        type: "movie" as const,
        action,
        rating: action === "watched" && rating >= 0.5 && rating <= 5 ? Math.round(rating * 2) / 2 : null,
        note: r.Review ? r.Review.slice(0, 500) : null,
        watchedOn,
        source: `Letterboxd · ${fileName}`,
      };
    });
  return { version: 1, name: fileName, createdAt: new Date().toISOString().slice(0, 10), items };
}

/** Picks the right reader for a .csv export (IMDb or Letterboxd). */
export function fromCsv(text: string, fileName: string, imdbAction: ImportAction): ImportFile {
  const head = parseCsv(text.split(/\r?\n/).slice(0, 2).join("\n"))[0] ?? {};
  if ("Letterboxd URI" in head) return fromLetterboxdCsv(text, fileName);
  if ("Const" in head) return fromImdbCsv(text, fileName, imdbAction);
  throw new Error(`“${fileName}” isn't an IMDb or Letterboxd export. Pick the .csv you downloaded from IMDb (⋯ → Export) or from Letterboxd's data export.`);
}

export function fromJson(text: string, fileName: string): ImportFile {
  let data: ImportFile;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`“${fileName}” is not valid JSON. Use a Cineverse import file or an IMDb .csv export.`);
  }
  if (data?.version !== 1 || !Array.isArray(data.items)) {
    throw new Error(`“${fileName}” is not a Cineverse import file (expected "version": 1 and an "items" list).`);
  }
  return data;
}

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/^the |^a /, "")
    .replace(/[^a-z0-9]/g, "");

/** Spellings to try when the title as written finds nothing. */
function variants(title: string): string[] {
  const parts = title.split(/\s*[:\u2013\u2014]\s*|\s-\s/).filter(Boolean);
  const plain = title.replace(/[^\p{L}\p{N}' ]+/gu, " ").replace(/\s+/g, " ").trim();
  const list = [title, plain, parts[0], parts.at(-1) ?? "", parts.length > 1 ? parts.slice(1).join(" ") : ""];
  return [...new Set(list.map((v) => v.trim()))].filter((v) => v.length >= 3);
}

/** Finds the TMDB title for one row: IMDb id first, then the title and its
 *  variants for the expected type, then the other type. Anything not found by
 *  the exact title is marked "check" so it shows up on the review screen. */
export async function resolveRow(key: string, item: ImportItem, language: string): Promise<{ state: MatchState; match: TmdbItem | null }> {
  if (item.imdbId) {
    const hit = await findByImdb(key, item.imdbId, language);
    if (hit) return { state: "found", match: hit };
  }
  const preferred = item.type ? [item.type] : (["movie", "tv"] as const);
  const others = (["movie", "tv"] as const).filter((t) => !preferred.includes(t));
  for (const [round, types] of [preferred, others].entries()) {
    for (const t of types) {
      for (const [i, q] of variants(item.title).entries()) {
        const results = await searchTyped(key, q, t, item.year, language);
        if (!results.length) continue;
        const exact = results.find((r) => norm(r.title) === norm(item.title) && (!item.year || r.year === item.year));
        const best = exact ?? results.find((r) => norm(r.title) === norm(item.title)) ?? results[0];
        const sameTitle = results.filter((r) => norm(r.title) === norm(item.title)).length;
        const sure = round === 0 && i === 0 && (!!exact || (norm(best.title) === norm(item.title) && sameTitle === 1));
        return { state: sure ? "found" : "check", match: best };
      }
    }
  }
  return { state: "missing", match: null };
}

/** Runs `fn` over `items` with at most `n` in flight. */
export async function pool<T>(items: T[], n: number, fn: (item: T, index: number) => Promise<void>, cancelled = () => false) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length && !cancelled()) {
        const i = next++;
        await fn(items[i], i);
      }
    }),
  );
}

/** Switches off watchlist rows that are already watched (in this import or in the library) and repeated matches. */
export function markDuplicates(rows: ImportRow[], library: LibraryItem[]): ImportRow[] {
  const k = (m: TmdbItem) => `${m.mediaType}-${m.tmdbId}`;
  const watchedHere = new Set(rows.filter((r) => r.item.action === "watched" && r.match).map((r) => k(r.match!)));
  const inLibrary = new Set(library.filter((l) => l.status !== "planned").map((l) => `${l.mediaType}-${l.tmdbId}`));
  const seen = new Set<string>();
  return rows.map((r) => {
    if (!r.match) return { ...r, include: false };
    // Dated viewings of the same film (Letterboxd diary) are all kept.
    const id = `${r.item.action}|${k(r.match)}|${r.item.watchedOn ?? ""}`;
    if (seen.has(id)) return { ...r, include: false, skipReason: "Same title appears earlier in this import" };
    seen.add(id);
    if (r.item.action === "watchlist" && (watchedHere.has(k(r.match)) || inLibrary.has(k(r.match)))) {
      return { ...r, include: false, skipReason: "Already watched" };
    }
    return { ...r, include: r.state !== "error", skipReason: undefined };
  });
}

const todayIso = () => new Date().toISOString().slice(0, 10);

/** Writes one confirmed row. Returns what happened, for the summary. */
export async function applyRow(key: string, row: ImportRow, language: string): Promise<"watched" | "watchlist"> {
  const m = row.match!;
  const { input, seasonNumbers } = await titleBasics(key, m, language);
  if (row.item.action === "watchlist") {
    await backend.watchlistAdd(input);
    return "watchlist";
  }
  const opened = await backend.titleOpen(input);
  const rating = row.item.rating ?? null;
  const note = row.item.note ?? null;
  if (m.mediaType === "movie" && row.item.watchedOn) {
    await backend.movieLogWatch(opened.titleId, row.item.watchedOn, rating, note);
    return "watched";
  }
  if (m.mediaType === "movie") {
    await backend.entrySave(opened.titleId, "completed", rating ?? opened.entry?.rating ?? null, note ?? opened.entry?.notes ?? null);
    return "watched";
  }
  const seasons = seasonNumbers.length ? await seasonsWithEpisodes(key, m.tmdbId, seasonNumbers, language) : [];
  let state = seasons.length ? await backend.seriesSync(opened.titleId, seasons) : opened;
  const today = todayIso();
  const last = seasons
    .filter((s) => s.seasonNumber > 0)
    .flatMap((s) => s.episodes.filter((e) => e.airDate && e.airDate <= today).map((e) => ({ s: s.seasonNumber, e: e.episodeNumber })))
    .sort((a, b) => a.s - b.s || a.e - b.e)
    .at(-1);
  if (last) state = await backend.episodesMarkUpTo(opened.titleId, last.s, last.e);
  const status = last ? state.entry?.status ?? "watching" : "completed";
  if (!last || rating != null || note) {
    await backend.entrySave(opened.titleId, status, rating ?? state.entry?.rating ?? null, note ?? state.entry?.notes ?? null);
  }
  return "watched";
}
