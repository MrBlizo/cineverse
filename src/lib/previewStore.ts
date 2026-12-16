/**
 * Browser-preview stand-in for the Rust backend, kept in localStorage.
 * It follows the same rules as src-tauri/src/library.rs closely enough for
 * design work; the real app never uses it.
 */
import type { Backend } from "./backend";
import type {
  DiaryRow,
  ListInfo,
  ListItem,
  EntryState,
  Person,
  StatsData,
  LibraryItem,
  NextEpisode,
  SeasonInput,
  Status,
  TitleInput,
  TitleState,
  WatchItem,
} from "./types";
import { episodeCode } from "./types";

interface PEpisode {
  episodeNumber: number;
  name: string | null;
  airDate: string | null;
  runtime: number | null;
  watches: { at: string; backfill: boolean }[];
}
interface PSeason {
  seasonNumber: number;
  name: string | null;
  episodeCount: number | null;
  airDate: string | null;
  posterPath: string | null;
  episodes: PEpisode[];
}
interface PTitle extends TitleInput {
  id: number;
  seasons: PSeason[];
  entry: (EntryState & { updatedAt: string }) | null;
  log: { id: number; watchedOn: string; rating: number | null; note: string | null; isRewatch: boolean }[];
  lastSkippedAt: string | null;
  people?: Person[];
}
interface PList {
  id: number;
  name: string;
  createdAt: string;
  items: { titleId: number; position: number }[];
}
interface PStore {
  settings: Record<string, string>;
  titles: PTitle[];
  nextId: number;
  lists?: PList[];
  cache?: Record<string, { value: string; fetchedAt: string }>;
  marks?: Record<string, "seen" | "dismissed">;
}

const KEY = "cineverse.preview.v2";
const now = () => new Date().toISOString().slice(0, 19).replace("T", " ");
const today = () => new Date().toISOString().slice(0, 10);

function load(): PStore {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as PStore;
  } catch {
    /* fall through */
  }
  return { settings: {}, titles: [], nextId: 1 };
}
function save(s: PStore) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* preview only */
  }
}
function mutate<T>(fn: (s: PStore) => T): T {
  const s = load();
  const r = fn(s);
  save(s);
  return r;
}
function byId(s: PStore, id: number): PTitle {
  const t = s.titles.find((x) => x.id === id);
  if (!t) throw new Error(`Title ${id} not found in the preview store.`);
  return t;
}
function ensureEntry(t: PTitle) {
  t.entry ??= { status: "planned", onWatchlist: false, priority: false, rating: null, notes: null, addedAt: now(), updatedAt: now() };
  return t.entry;
}
const aired = (e: PEpisode) => !!e.airDate && e.airDate <= today();
const mainEpisodes = (t: PTitle) => t.seasons.filter((s) => s.seasonNumber > 0).flatMap((s) => s.episodes.map((e) => ({ s, e })));

function counts(t: PTitle) {
  const eps = mainEpisodes(t);
  return { watched: eps.filter(({ e }) => e.watches.length).length, aired: eps.filter(({ e }) => aired(e)).length };
}
function nextEp(t: PTitle): NextEpisode | null {
  const n = mainEpisodes(t)
    .sort((a, b) => a.s.seasonNumber - b.s.seasonNumber || a.e.episodeNumber - b.e.episodeNumber)
    .find(({ e }) => !e.watches.length);
  return n
    ? { seasonNumber: n.s.seasonNumber, episodeNumber: n.e.episodeNumber, name: n.e.name, airDate: n.e.airDate, aired: aired(n.e) }
    : null;
}
function reconcile(t: PTitle) {
  const e = ensureEntry(t);
  const { watched, aired: a } = counts(t);
  const finished = t.showStatus === "Ended" || t.showStatus === "Canceled";
  if (watched === 0) {
    if (e.status === "watching" || e.status === "completed") e.status = "planned";
  } else if (a > 0 && watched >= a && finished) e.status = "completed";
  else if (e.status === "planned" || e.status === "completed") e.status = "watching";
  if (watched > 0) e.onWatchlist = false;
  e.updatedAt = now();
}
function state(t: PTitle): TitleState {
  const { watched, aired: a } = counts(t);
  const seasons = [...t.seasons].sort((x, y) => (x.seasonNumber === 0 ? 1 : 0) - (y.seasonNumber === 0 ? 1 : 0) || x.seasonNumber - y.seasonNumber);
  return {
    titleId: t.id,
    entry: t.entry ? { ...t.entry } : null,
    seasons: seasons.map((s) => ({
      ...s,
      episodes: s.episodes.map((e) => ({
        episodeNumber: e.episodeNumber,
        name: e.name,
        airDate: e.airDate,
        runtime: e.runtime,
        aired: aired(e),
        watchCount: e.watches.length,
        lastWatchedAt: e.watches.at(-1)?.at ?? null,
      })),
    })),
    log: [...t.log].sort((x, y) => y.watchedOn.localeCompare(x.watchedOn) || y.id - x.id),
    nextEpisode: nextEp(t),
    watchedEpisodes: watched,
    airedEpisodes: a,
  };
}
function upsert(s: PStore, item: TitleInput): PTitle {
  let t = s.titles.find((x) => x.tmdbId === item.tmdbId && x.mediaType === item.mediaType);
  if (!t) {
    t = { ...item, id: s.nextId++, seasons: [], entry: null, log: [], lastSkippedAt: null };
    s.titles.push(t);
  } else {
    Object.assign(t, {
      ...item,
      runtime: item.runtime ?? t.runtime,
      genres: item.genres.length ? item.genres : t.genres,
      showStatus: item.showStatus ?? t.showStatus,
    });
  }
  return t;
}

function listName(s: PStore, name: string, exceptId?: number) {
  const n = name.trim();
  if (!n) throw new Error("A list needs a name. Type one, then save.");
  if (n.length > 60) throw new Error("List names can be up to 60 characters. Shorten it, then save.");
  if ((s.lists ?? []).some((l) => l.id !== exceptId && l.name.toLowerCase() === n.toLowerCase()))
    throw new Error(`You already have a list called “${n}”. Pick another name.`);
  return n;
}
function list(s: PStore, id: number): PList {
  const l = (s.lists ?? []).find((x) => x.id === id);
  if (!l) throw new Error(`List ${id} not found in the preview store.`);
  return l;
}
interface PRemoved {
  entry: PTitle["entry"];
  log: PTitle["log"];
  watches: { season: number; episode: number; watches: PEpisode["watches"] }[];
}

async function notInPreview(): Promise<never> {
  throw new Error("Backups work in the Cineverse app, not in the browser preview.");
}

export const previewBackend: Backend = {
  async getSettings() {
    return load().settings;
  },
  async setSetting(key, value) {
    mutate((s) => (s.settings[key] = value));
  },
  async watchlistList() {
    return load()
      .titles.filter((t) => t.entry?.onWatchlist)
      .map<WatchItem>((t) => ({ ...t, priority: t.entry!.priority, addedAt: t.entry!.addedAt, lastSkippedAt: t.lastSkippedAt }))
      .sort((a, b) => Number(b.priority) - Number(a.priority) || b.addedAt.localeCompare(a.addedAt));
  },
  async watchlistAdd(item) {
    return mutate((s) => {
      const t = upsert(s, item);
      ensureEntry(t).onWatchlist = true;
      return t.id;
    });
  },
  async watchlistRemove(id) {
    mutate((s) => {
      const t = byId(s, id);
      if (!t.entry) return;
      t.entry.onWatchlist = false;
      t.entry.priority = false;
      if (t.entry.status === "planned" && t.entry.rating == null && !t.entry.notes && !t.log.length && !counts(t).watched) t.entry = null;
    });
  },
  async watchlistSetPriority(id, priority) {
    mutate((s) => {
      const t = byId(s, id);
      if (t.entry) t.entry.priority = priority;
    });
  },
  async pickRecord(id, outcome) {
    mutate((s) => {
      if (outcome === "skipped") byId(s, id).lastSkippedAt = now();
    });
  },
  async titleOpen(item) {
    return mutate((s) => state(upsert(s, item)));
  },
  async titleState(id) {
    return state(byId(load(), id));
  },
  async seriesSync(id, seasons: SeasonInput[]) {
    return mutate((s) => {
      const t = byId(s, id);
      for (const si of seasons) {
        let season = t.seasons.find((x) => x.seasonNumber === si.seasonNumber);
        if (!season) {
          season = { ...si, episodes: [] };
          t.seasons.push(season);
        } else Object.assign(season, { ...si, episodes: season.episodes });
        for (const ei of si.episodes) {
          const ep = season.episodes.find((x) => x.episodeNumber === ei.episodeNumber);
          if (ep) Object.assign(ep, { ...ei, runtime: ei.runtime ?? ep.runtime });
          else season.episodes.push({ ...ei, watches: [] });
        }
        season.episodes.sort((a, b) => a.episodeNumber - b.episodeNumber);
      }
      return state(t);
    });
  },
  async episodeSetWatched(id, season, episode, watched) {
    return mutate((s) => {
      const t = byId(s, id);
      const ep = t.seasons.find((x) => x.seasonNumber === season)?.episodes.find((x) => x.episodeNumber === episode);
      if (!ep) throw new Error(`Season ${season} episode ${episode} isn't in the local episode list yet.`);
      ep.watches = watched ? (ep.watches.length ? ep.watches : [{ at: now(), backfill: false }]) : [];
      reconcile(t);
      return state(t);
    });
  },
  async seasonSetWatched(id, season, watched) {
    return mutate((s) => {
      const t = byId(s, id);
      for (const ep of t.seasons.find((x) => x.seasonNumber === season)?.episodes ?? []) {
        if (!watched) ep.watches = [];
        else if (aired(ep) && !ep.watches.length) ep.watches = [{ at: now(), backfill: false }];
      }
      reconcile(t);
      return state(t);
    });
  },
  async episodesMarkUpTo(id, season, episode) {
    return mutate((s) => {
      const t = byId(s, id);
      for (const { s: se, e } of mainEpisodes(t)) {
        const before = se.seasonNumber < season || (se.seasonNumber === season && e.episodeNumber <= episode);
        if (before && aired(e) && !e.watches.length) e.watches = [{ at: now(), backfill: true }];
      }
      reconcile(t);
      return state(t);
    });
  },
  async movieLogWatch(id, watchedOn, rating, note) {
    return mutate((s) => {
      const t = byId(s, id);
      const e = ensureEntry(t);
      t.log.push({ id: s.nextId++, watchedOn, rating, note: note?.trim() || null, isRewatch: t.log.length > 0 });
      Object.assign(e, { status: "completed", onWatchlist: false, priority: false, rating: rating ?? e.rating, updatedAt: now() });
      return state(t);
    });
  },
  async logDelete(logId) {
    return mutate((s) => {
      const t = s.titles.find((x) => x.log.some((l) => l.id === logId));
      if (!t) return null;
      t.log = t.log.filter((l) => l.id !== logId);
      const first = [...t.log].sort((a, b) => a.watchedOn.localeCompare(b.watchedOn) || a.id - b.id)[0];
      if (first) first.isRewatch = false;
      if (!t.log.length && t.mediaType === "movie" && t.entry?.status === "completed") t.entry.status = "planned";
      return state(t);
    });
  },
  async entrySave(id, status: Status, rating, notes) {
    return mutate((s) => {
      const t = byId(s, id);
      const e = ensureEntry(t);
      Object.assign(e, { status, rating, notes: notes?.trim() || null, updatedAt: now() });
      if (status === "watching" || status === "completed" || status === "dropped") e.onWatchlist = false;
      return state(t);
    });
  },
  async libraryList() {
    return load()
      .titles.filter((t) => t.entry && (t.entry.status !== "planned" || t.log.length))
      .map<LibraryItem>((t) => {
        const c = counts(t);
        const episodeMinutes = mainEpisodes(t).reduce((m, { e }) => m + e.watches.length * (e.runtime ?? t.runtime ?? 0), 0);
        const activity = [t.entry!.updatedAt, ...t.log.map((l) => l.watchedOn), ...mainEpisodes(t).flatMap(({ e }) => e.watches.map((w) => w.at))].sort().at(-1)!;
        return {
          id: t.id,
          tmdbId: t.tmdbId,
          mediaType: t.mediaType,
          title: t.title,
          year: t.year,
          runtime: t.runtime,
          genres: t.genres,
          posterPath: t.posterPath,
          backdropPath: t.backdropPath,
          status: t.entry!.status,
          rating: t.entry!.rating,
          watchCount: t.log.length,
          watchedEpisodes: t.mediaType === "tv" ? c.watched : 0,
          airedEpisodes: t.mediaType === "tv" ? c.aired : 0,
          watchedMinutes: episodeMinutes + (t.mediaType === "movie" && t.entry!.status === "completed" ? Math.max(1, t.log.length) : t.log.length) * (t.runtime ?? 0),
          nextEpisode: t.mediaType === "tv" ? nextEp(t) : null,
          lastActivity: activity,
        };
      })
      .sort((a, b) => b.lastActivity.localeCompare(a.lastActivity));
  },
  async diaryList(limit = 500) {
    const rows: DiaryRow[] = [];
    for (const t of load().titles) {
      for (const l of t.log)
        rows.push({ kind: "movie", logId: l.id, titleId: t.id, tmdbId: t.tmdbId, mediaType: t.mediaType, title: t.title, posterPath: t.posterPath, day: l.watchedOn, rating: l.rating, note: l.note, isRewatch: l.isRewatch, episodeCount: 0, firstEpisode: null, lastEpisode: null });
      const byDay = new Map<string, string[]>();
      for (const { s, e } of t.seasons.flatMap((s) => s.episodes.map((e) => ({ s, e }))))
        for (const w of e.watches.filter((x) => !x.backfill)) {
          const d = w.at.slice(0, 10);
          byDay.set(d, [...(byDay.get(d) ?? []), episodeCode(s.seasonNumber, e.episodeNumber)]);
        }
      for (const [day, codes] of byDay) {
        codes.sort();
        rows.push({ kind: "episodes", logId: null, titleId: t.id, tmdbId: t.tmdbId, mediaType: t.mediaType, title: t.title, posterPath: t.posterPath, day, rating: null, note: null, isRewatch: false, episodeCount: codes.length, firstEpisode: codes[0], lastEpisode: codes.at(-1)! });
      }
    }
    return rows.sort((a, b) => b.day.localeCompare(a.day)).slice(0, limit);
  },
  async statsData(): Promise<StatsData> {
    const titles = load().titles.filter((t) => t.entry);
    return {
      titles: titles.map((t) => ({
        id: t.id,
        tmdbId: t.tmdbId,
        mediaType: t.mediaType,
        title: t.title,
        year: t.year,
        runtime: t.runtime,
        genres: t.genres,
        posterPath: t.posterPath,
        backdropPath: t.backdropPath,
        status: t.entry!.status,
        rating: t.entry!.rating,
      })),
      movieViews: titles.flatMap((t) => t.log.map((l) => ({ titleId: t.id, day: l.watchedOn }))),
      episodeViews: titles.flatMap((t) =>
        mainEpisodes(t).flatMap(({ e }) => e.watches.map((w) => ({ titleId: t.id, day: w.backfill ? null : w.at.slice(0, 10), runtime: e.runtime ?? t.runtime }))),
      ),
      people: titles.flatMap((t) => (t.people ?? []).map((p) => ({ titleId: t.id, name: p.name, role: p.role }))),
      peopleSynced: titles.filter((t) => t.people).map((t) => t.id),
    };
  },
  backupSave: notInPreview,
  backupToFolder: notInPreview,
  backupList: async () => [],
  backupInspect: notInPreview,
  backupRestore: notInPreview,
  openDataDir: notInPreview,
  async libraryRemove(ids) {
    return mutate((s) =>
      ids.map((id) => {
        const t = byId(s, id);
        const saved: PRemoved = {
          entry: t.entry,
          log: t.log,
          watches: t.seasons.flatMap((se) =>
            se.episodes.filter((e) => e.watches.length).map((e) => ({ season: se.seasonNumber, episode: e.episodeNumber, watches: e.watches })),
          ),
        };
        t.entry = null;
        t.log = [];
        t.seasons.forEach((se) => se.episodes.forEach((e) => (e.watches = [])));
        return { titleId: id, title: t.title, entry: saved, logs: [], episodeWatches: [] };
      }),
    );
  },
  async libraryRestore(removed) {
    mutate((s) => {
      for (const r of removed) {
        const t = byId(s, r.titleId);
        const saved = r.entry as PRemoved;
        t.entry = saved.entry;
        t.log = saved.log;
        for (const w of saved.watches) {
          const e = t.seasons.find((x) => x.seasonNumber === w.season)?.episodes.find((x) => x.episodeNumber === w.episode);
          if (e) e.watches = w.watches;
        }
      }
    });
  },
  async titleReplace(oldId, item, seasons) {
    return mutate((s) => {
      const old = byId(s, oldId);
      const t = upsert(s, item);
      if (seasons) t.seasons = seasons.map((x) => ({ ...x, episodes: x.episodes.map((e) => ({ ...e, watches: [] })) }));
      const res = { newTitleId: t.id, movedViewings: 0, movedEpisodes: 0, unmatchedEpisodes: 0, droppedViewings: 0 };
      if (t.id === oldId) return res;
      if (old.entry) t.entry = { ...old.entry, onWatchlist: old.entry.onWatchlist || !!t.entry?.onWatchlist, updatedAt: now() };
      if (t.mediaType === "movie") {
        t.log = [...t.log, ...old.log].sort((a, b) => a.watchedOn.localeCompare(b.watchedOn)).map((l, i) => ({ ...l, isRewatch: i > 0 }));
        res.movedViewings = old.log.length;
      } else res.droppedViewings = old.log.length;
      for (const se of old.seasons)
        for (const e of se.episodes.filter((x) => x.watches.length)) {
          const target = t.mediaType === "tv" ? t.seasons.find((x) => x.seasonNumber === se.seasonNumber)?.episodes.find((x) => x.episodeNumber === e.episodeNumber) : undefined;
          if (target) {
            target.watches = e.watches;
            res.movedEpisodes++;
          } else res.unmatchedEpisodes++;
        }
      for (const l of s.lists ?? []) for (const i of l.items) if (i.titleId === oldId && !l.items.some((x) => x.titleId === t.id)) i.titleId = t.id;
      for (const l of s.lists ?? []) l.items = l.items.filter((i) => i.titleId !== oldId);
      s.titles = s.titles.filter((x) => x.id !== oldId);
      if (t.mediaType === "tv" && t.entry) reconcile(t);
      return res;
    });
  },
  async listsAll() {
    const s = load();
    return (s.lists ?? [])
      .map<ListInfo>((l) => ({
        id: l.id,
        name: l.name,
        createdAt: l.createdAt,
        count: l.items.length,
        posters: [...l.items]
          .sort((a, b) => a.position - b.position)
          .map((i) => s.titles.find((t) => t.id === i.titleId)?.posterPath)
          .filter((x): x is string => !!x)
          .slice(0, 4),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  },
  async listCreate(name) {
    return mutate((s) => {
      const n = listName(s, name);
      const id = Math.max(0, ...(s.lists ?? []).map((l) => l.id)) + 1;
      (s.lists ??= []).push({ id, name: n, createdAt: now(), items: [] });
      return id;
    });
  },
  async listRename(id, name) {
    mutate((s) => (list(s, id).name = listName(s, name, id)));
  },
  async listDelete(id) {
    mutate((s) => (s.lists = (s.lists ?? []).filter((l) => l.id !== id)));
  },
  async listAdd(id, item) {
    return mutate((s) => {
      const l = list(s, id);
      const t = upsert(s, item);
      if (!l.items.some((i) => i.titleId === t.id)) l.items.push({ titleId: t.id, position: Math.max(0, ...l.items.map((i) => i.position)) + 1 });
      return t.id;
    });
  },
  async listRemoveItem(id, titleId) {
    mutate((s) => {
      const l = list(s, id);
      l.items = l.items.filter((i) => i.titleId !== titleId);
    });
  },
  async listItems(id) {
    const s = load();
    return [...list(s, id).items]
      .sort((a, b) => a.position - b.position)
      .map<ListItem>((i) => {
        const t = byId(s, i.titleId);
        return { ...t, titleId: t.id, status: t.entry?.status ?? "planned", rating: t.entry?.rating ?? null, position: i.position };
      });
  },
  async titleLists(titleId) {
    return (load().lists ?? []).filter((l) => l.items.some((i) => i.titleId === titleId)).map((l) => l.id);
  },
  async cacheGet(prefix) {
    const c = load().cache ?? {};
    return Object.entries(c)
      .filter(([k]) => k.startsWith(prefix))
      .map(([key, v]) => ({ key, ...v }));
  },
  async cachePut(entries) {
    const stamp = new Date().toISOString().slice(0, 19).replace("T", " ");
    mutate((s) => {
      s.cache ??= {};
      for (const e of entries) s.cache[e.key] = { value: e.value, fetchedAt: stamp };
    });
  },
  async radarMarks() {
    const m = load().marks ?? {};
    return {
      seen: Object.keys(m).filter((k) => m[k] === "seen").sort(),
      dismissed: Object.keys(m).filter((k) => m[k] === "dismissed").sort(),
    };
  },
  async radarMark(keys, state) {
    mutate((s) => {
      s.marks ??= {};
      for (const k of keys) if (state === "dismissed" || s.marks[k] !== "dismissed") s.marks[k] = state;
    });
  },
  async radarUndismiss(keys) {
    mutate((s) => {
      for (const k of keys) if (s.marks?.[k] === "dismissed") s.marks[k] = "seen";
    });
  },
  libraryExportCsv: async () => {
    throw new Error("CSV export works in the Cineverse app, not in the browser preview.");
  },
  async peopleSync(id, people) {
    mutate((s) => {
      byId(s, id).people = people;
    });
  },
};
