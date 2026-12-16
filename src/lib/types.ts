export type MediaType = "movie" | "tv";

/** A movie or series as returned by TMDB lists and search. */
export interface TmdbItem {
  tmdbId: number;
  mediaType: MediaType;
  title: string;
  year: number | null;
  posterPath: string | null;
  backdropPath: string | null;
  overview: string;
  genreIds: number[];
  voteAverage: number | null;
}

/** Data saved when a title is added to the library. */
export interface TitleInput {
  tmdbId: number;
  mediaType: MediaType;
  title: string;
  year: number | null;
  runtime: number | null;
  genres: string[];
  posterPath: string | null;
  backdropPath: string | null;
  overview: string | null;
  voteAverage?: number | null;
  showStatus?: string | null;
}

/** Enough to open a title's detail sheet. */
export interface TitleRef {
  tmdbId: number;
  mediaType: MediaType;
  title: string;
  year: number | null;
  posterPath: string | null;
  backdropPath: string | null;
  overview?: string | null;
}

export interface SeasonSummary {
  seasonNumber: number;
  name: string;
  episodeCount: number;
  airDate: string | null;
  posterPath: string | null;
}

export interface CastMember {
  name: string;
  character: string;
  profilePath: string | null;
}

export interface Provider {
  id: number;
  name: string;
  logoPath: string | null;
}

/** Where a title can be watched in one region (data from JustWatch via TMDB). */
export interface WatchProviders {
  link: string | null;
  stream: Provider[];
  free: Provider[];
  ads: Provider[];
  rent: Provider[];
  buy: Provider[];
}

export interface Trailer {
  key: string;
  name: string;
}

/** Full TMDB details for the detail sheet. */
export interface TitleDetails extends TitleInput {
  /** Cast (top billed) and directors/creators, for Stats. */
  people: Person[];
  tagline: string;
  seasons: SeasonSummary[];
  cast: CastMember[];
  /** Directors (movies) or creators (series). */
  makers: string[];
  numberOfEpisodes: number | null;
  trailer: Trailer | null;
  providers: WatchProviders | null;
  recommendations: TmdbItem[];
}

export interface EpisodeInput {
  episodeNumber: number;
  name: string | null;
  airDate: string | null;
  runtime: number | null;
}

export interface SeasonInput {
  seasonNumber: number;
  name: string | null;
  episodeCount: number | null;
  airDate: string | null;
  posterPath: string | null;
  episodes: EpisodeInput[];
}

export type Status = "planned" | "watching" | "completed" | "on_hold" | "dropped";

export const STATUS_LABEL: Record<Status, string> = {
  planned: "Plan to watch",
  watching: "Watching",
  completed: "Completed",
  on_hold: "On hold",
  dropped: "Dropped",
};

export interface EntryState {
  status: Status;
  onWatchlist: boolean;
  priority: boolean;
  rating: number | null;
  notes: string | null;
  addedAt: string;
}

export interface EpisodeRow {
  episodeNumber: number;
  name: string | null;
  airDate: string | null;
  runtime: number | null;
  aired: boolean;
  watchCount: number;
  lastWatchedAt: string | null;
}

export interface SeasonRow {
  seasonNumber: number;
  name: string | null;
  episodeCount: number | null;
  airDate: string | null;
  posterPath: string | null;
  episodes: EpisodeRow[];
}

export interface NextEpisode {
  seasonNumber: number;
  episodeNumber: number;
  name: string | null;
  airDate: string | null;
  aired: boolean;
}

export interface LogRow {
  id: number;
  watchedOn: string;
  rating: number | null;
  note: string | null;
  isRewatch: boolean;
}

export interface TitleState {
  titleId: number;
  entry: EntryState | null;
  seasons: SeasonRow[];
  log: LogRow[];
  nextEpisode: NextEpisode | null;
  watchedEpisodes: number;
  airedEpisodes: number;
}

export interface LibraryItem {
  id: number;
  tmdbId: number;
  mediaType: MediaType;
  title: string;
  year: number | null;
  runtime: number | null;
  genres: string[];
  posterPath: string | null;
  backdropPath: string | null;
  status: Status;
  rating: number | null;
  watchCount: number;
  watchedEpisodes: number;
  airedEpisodes: number;
  watchedMinutes: number;
  nextEpisode: NextEpisode | null;
  lastActivity: string;
}

export interface DiaryRow {
  kind: "movie" | "episodes";
  logId: number | null;
  titleId: number;
  tmdbId: number;
  mediaType: MediaType;
  title: string;
  posterPath: string | null;
  day: string;
  rating: number | null;
  note: string | null;
  isRewatch: boolean;
  episodeCount: number;
  firstEpisode: string | null;
  lastEpisode: string | null;
}

export interface StatTitle {
  id: number;
  tmdbId: number;
  mediaType: MediaType;
  title: string;
  year: number | null;
  runtime: number | null;
  genres: string[];
  posterPath: string | null;
  backdropPath: string | null;
  status: Status;
  rating: number | null;
}

export type PersonRole = "cast" | "director" | "creator";

export interface Person {
  name: string;
  role: PersonRole;
  ord: number;
}

export interface StatsData {
  titles: StatTitle[];
  movieViews: { titleId: number; day: string }[];
  /** `day` is null for episodes marked as seen earlier (import, "Up to here"). */
  episodeViews: { titleId: number; day: string | null; runtime: number | null }[];
  people: { titleId: number; name: string; role: PersonRole }[];
  peopleSynced: number[];
}

export const episodeCode = (s: number, e: number) => `S${String(s).padStart(2, "0")}E${String(e).padStart(2, "0")}`;

/** A watchlist row from the local database. */
export interface WatchItem extends TitleInput {
  id: number;
  priority: boolean;
  /** SQLite UTC timestamp, "YYYY-MM-DD HH:MM:SS". */
  addedAt: string;
  lastSkippedAt: string | null;
}

export type ThemeSetting = "dark" | "light" | "system";
export type PickMode = "fair" | "pure";

export type ImportAction = "watched" | "watchlist";

/** One row of a Cineverse import file (see public/import/). */
export interface ImportItem {
  title: string;
  originalTitle?: string;
  year?: number | null;
  type: MediaType | null;
  imdbId?: string | null;
  action: ImportAction;
  /** Stars, 0.5–5. */
  rating?: number | null;
  note?: string | null;
  /** YYYY-MM-DD: a dated viewing (Letterboxd diary); becomes a diary entry. */
  watchedOn?: string | null;
  source: string;
}

export interface ImportFile {
  version: 1;
  name: string;
  createdAt: string;
  items: ImportItem[];
}

export interface Settings {
  tmdbKey: string;
  region: string;
  language: string;
  theme: ThemeSetting;
  reduceTransparency: boolean;
  refraction: boolean;
  pickMode: PickMode;
  cooldownDays: number;
  /** Comma-separated ids of import files already applied. */
  importsDone: string;
  /** Folder for automatic backups (e.g. inside OneDrive or Google Drive). */
  backupDir: string;
  backupKeep: number;
  /** ISO timestamp of the last automatic backup. */
  lastBackupAt: string;
  alerts: boolean;
  /** YYYY-MM-DD: episodes that aired after this day are "new". */
  alertsLastCheck: string;
  /** Look for a new version of Cineverse at start-up (at most once a day). */
  autoUpdate: boolean;
  /** ISO timestamp of the last update check. */
  updateLastCheck: string;
  /** Version that ran last time; a different one at start-up means an update was installed. */
  lastRunVersion: string;
  /** Last version announced with a Windows notification (one notification per version). */
  updateNotifiedVersion: string;
  /** Release radar: look for new seasons, sequels and universe releases. */
  radar: boolean;
  /** Release radar: Windows notification for new finds. */
  radarNotify: boolean;
  /** ISO time of the last radar scan. */
  radarLastScan: string;
}

export interface BackupInfo {
  path: string;
  fileName: string;
  modified: number;
  bytes: number;
  titles: number;
  schema: number;
}

export const DEFAULT_SETTINGS: Settings = {
  tmdbKey: "",
  region: "CH",
  language: "en-US",
  theme: "dark",
  reduceTransparency: false,
  refraction: true,
  pickMode: "fair",
  cooldownDays: 14,
  importsDone: "",
  backupDir: "",
  backupKeep: 10,
  lastBackupAt: "",
  alerts: true,
  alertsLastCheck: "",
  autoUpdate: true,
  updateLastCheck: "",
  lastRunVersion: "",
  updateNotifiedVersion: "",
  radar: true,
  radarNotify: true,
  radarLastScan: "",
};

/** What "Remove from library" deleted for one title; passed back as-is for Undo. */
export interface RemovedTitle {
  titleId: number;
  title: string;
  entry: unknown;
  logs: unknown[];
  episodeWatches: unknown[];
}

export interface ReplaceResult {
  newTitleId: number;
  movedViewings: number;
  movedEpisodes: number;
  /** Watched episodes with no episode of the same season and number in the new title. */
  unmatchedEpisodes: number;
  /** Movie viewings that couldn't move to a series. */
  droppedViewings: number;
}

export interface ListInfo {
  id: number;
  name: string;
  count: number;
  /** Up to four posters for the cover. */
  posters: string[];
  createdAt: string;
}

export interface ListItem extends TitleInput {
  titleId: number;
  /** "planned" when the title isn't in the library. */
  status: Status;
  rating: number | null;
  position: number;
}

/** A cached TMDB answer (Release radar). fetchedAt is "YYYY-MM-DD HH:MM:SS" UTC. */
export interface CacheEntry {
  key: string;
  value: string;
  fetchedAt: string;
}

export interface RadarMarks {
  /** Already announced with a notification. */
  seen: string[];
  /** Hidden by the user. */
  dismissed: string[];
}
