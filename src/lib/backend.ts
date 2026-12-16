/**
 * Bridge to the Rust backend (SQLite). When the UI runs in a plain browser
 * (`npm run dev` without Tauri), `previewStore` stands in so the screens stay
 * usable for design work. The app itself always uses the Rust side.
 */
import { invoke } from "@tauri-apps/api/core";
import { previewBackend } from "./previewStore";
import type {
  BackupInfo,
  CacheEntry,
  DiaryRow,
  LibraryItem,
  ListInfo,
  ListItem,
  Person,
  RadarMarks,
  RemovedTitle,
  ReplaceResult,
  SeasonInput,
  StatsData,
  Status,
  TitleInput,
  TitleState,
  WatchItem,
} from "./types";

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export interface Backend {
  getSettings(): Promise<Record<string, string>>;
  setSetting(key: string, value: string): Promise<void>;
  watchlistList(): Promise<WatchItem[]>;
  watchlistAdd(item: TitleInput): Promise<number>;
  watchlistRemove(titleId: number): Promise<void>;
  watchlistSetPriority(titleId: number, priority: boolean): Promise<void>;
  pickRecord(titleId: number, outcome: "accepted" | "skipped" | "watched"): Promise<void>;
  titleOpen(item: TitleInput): Promise<TitleState>;
  titleState(titleId: number): Promise<TitleState>;
  seriesSync(titleId: number, seasons: SeasonInput[]): Promise<TitleState>;
  episodeSetWatched(titleId: number, season: number, episode: number, watched: boolean): Promise<TitleState>;
  seasonSetWatched(titleId: number, season: number, watched: boolean): Promise<TitleState>;
  episodesMarkUpTo(titleId: number, season: number, episode: number): Promise<TitleState>;
  movieLogWatch(titleId: number, watchedOn: string, rating: number | null, note: string | null): Promise<TitleState>;
  logDelete(logId: number): Promise<TitleState | null>;
  entrySave(titleId: number, status: Status, rating: number | null, notes: string | null): Promise<TitleState>;
  libraryList(): Promise<LibraryItem[]>;
  diaryList(limit?: number): Promise<DiaryRow[]>;
  statsData(): Promise<StatsData>;
  peopleSync(titleId: number, people: Person[]): Promise<void>;
  backupSave(path: string): Promise<void>;
  backupToFolder(dir: string, keep?: number): Promise<string>;
  backupList(dir: string): Promise<BackupInfo[]>;
  backupInspect(path: string): Promise<BackupInfo>;
  /** Returns the path of the safety copy made before restoring. */
  backupRestore(path: string): Promise<string>;
  /** Opens the folder that holds the library database in File Explorer. */
  openDataDir(): Promise<void>;
  /** Deletes status, rating, notes and watch history; returns what Undo needs. */
  libraryRemove(titleIds: number[]): Promise<RemovedTitle[]>;
  libraryRestore(removed: RemovedTitle[]): Promise<void>;
  /** Moves everything recorded for a title to another TMDB title (fix a wrong match). */
  titleReplace(oldTitleId: number, item: TitleInput, seasons: SeasonInput[] | null): Promise<ReplaceResult>;
  listsAll(): Promise<ListInfo[]>;
  listCreate(name: string): Promise<number>;
  listRename(listId: number, name: string): Promise<void>;
  listDelete(listId: number): Promise<void>;
  /** Returns the title id. */
  listAdd(listId: number, item: TitleInput): Promise<number>;
  listRemoveItem(listId: number, titleId: number): Promise<void>;
  listItems(listId: number): Promise<ListItem[]>;
  titleLists(titleId: number): Promise<number[]>;
  /** Writes the library to a CSV file; returns the number of titles. */
  libraryExportCsv(path: string): Promise<number>;
  /** Release radar cache: entries whose key starts with prefix. */
  cacheGet(prefix: string): Promise<CacheEntry[]>;
  cachePut(entries: CacheEntry[]): Promise<void>;
  radarMarks(): Promise<RadarMarks>;
  radarMark(keys: string[], state: "seen" | "dismissed"): Promise<void>;
  radarUndismiss(keys: string[]): Promise<void>;
}

const tauriBackend: Backend = {
  getSettings: () => invoke("get_settings"),
  setSetting: (key, value) => invoke("set_setting", { key, value }),
  watchlistList: () => invoke("watchlist_list"),
  watchlistAdd: (item) => invoke("watchlist_add", { item }),
  watchlistRemove: (titleId) => invoke("watchlist_remove", { titleId }),
  watchlistSetPriority: (titleId, priority) => invoke("watchlist_set_priority", { titleId, priority }),
  pickRecord: (titleId, outcome) => invoke("pick_record", { titleId, outcome }),
  titleOpen: (item) => invoke("title_open", { item }),
  titleState: (titleId) => invoke("title_state", { titleId }),
  seriesSync: (titleId, seasons) => invoke("series_sync", { titleId, seasons }),
  episodeSetWatched: (titleId, season, episode, watched) =>
    invoke("episode_set_watched", { titleId, season, episode, watched }),
  seasonSetWatched: (titleId, season, watched) => invoke("season_set_watched", { titleId, season, watched }),
  episodesMarkUpTo: (titleId, season, episode) => invoke("episodes_mark_up_to", { titleId, season, episode }),
  movieLogWatch: (titleId, watchedOn, rating, note) => invoke("movie_log_watch", { titleId, watchedOn, rating, note }),
  logDelete: (logId) => invoke("log_delete", { logId }),
  entrySave: (titleId, status, rating, notes) => invoke("entry_save", { titleId, status, rating, notes }),
  libraryList: () => invoke("library_list"),
  diaryList: (limit) => invoke("diary_list", { limit: limit ?? null }),
  statsData: () => invoke("stats_data"),
  peopleSync: (titleId, people) => invoke("people_sync", { titleId, people }),
  backupSave: (path) => invoke("backup_save", { path }),
  backupToFolder: (dir, keep) => invoke("backup_to_folder", { dir, keep: keep ?? null }),
  backupList: (dir) => invoke("backup_list", { dir }),
  backupInspect: (path) => invoke("backup_inspect", { path }),
  backupRestore: (path) => invoke("backup_restore", { path }),
  openDataDir: () => invoke("open_data_dir"),
  libraryRemove: (titleIds) => invoke("library_remove", { titleIds }),
  libraryRestore: (removed) => invoke("library_restore", { removed }),
  titleReplace: (oldTitleId, item, seasons) => invoke("title_replace", { oldTitleId, item, seasons }),
  listsAll: () => invoke("lists_all"),
  listCreate: (name) => invoke("list_create", { name }),
  listRename: (listId, name) => invoke("list_rename", { listId, name }),
  listDelete: (listId) => invoke("list_delete", { listId }),
  listAdd: (listId, item) => invoke("list_add", { listId, item }),
  listRemoveItem: (listId, titleId) => invoke("list_remove_item", { listId, titleId }),
  listItems: (listId) => invoke("list_items", { listId }),
  titleLists: (titleId) => invoke("title_lists", { titleId }),
  libraryExportCsv: (path) => invoke("library_export_csv", { path }),
  cacheGet: (prefix) => invoke("cache_get", { prefix }),
  cachePut: (entries) => invoke("cache_put", { entries }),
  radarMarks: () => invoke("radar_marks"),
  radarMark: (keys, state) => invoke("radar_mark", { keys, state }),
  radarUndismiss: (keys) => invoke("radar_undismiss", { keys }),
};

export const backend: Backend = isTauri ? tauriBackend : previewBackend;
