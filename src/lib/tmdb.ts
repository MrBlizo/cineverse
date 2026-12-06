/**
 * TMDB client. Accepts either a v3 "API Key" or a v4 "API Read Access Token"
 * (themoviedb.org → Settings → API). Data and images: The Movie Database (TMDB).
 */
import type { MediaType, Person, Provider, SeasonInput, TitleDetails, TitleInput, TitleRef, TmdbItem, WatchProviders } from "./types";
import { DEMO, demoDetails, demoFullDetails, demoGenreMap, demoResolve, demoSearch, demoSeasons, demoTrending } from "./demo";

const API = "https://api.themoviedb.org/3";

export type PosterSize = "w92" | "w185" | "w342" | "w500" | "w780" | "original";
export type BackdropSize = "w300" | "w780" | "w1280" | "original";

export function imageUrl(path: string | null | undefined, size: PosterSize | BackdropSize = "w342"): string | null {
  if (!path) return null;
  if (path.startsWith("data:")) return path;
  return `https://image.tmdb.org/t/p/${size}${path}`;
}

export class TmdbError extends Error {}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function request<T>(path: string, key: string, params: Record<string, string> = {}, attempt = 0): Promise<T> {
  const token = key.trim();
  if (!token) {
    throw new TmdbError("No TMDB key yet. Paste your free TMDB API key in Settings to load posters and search.");
  }
  const url = new URL(API + path);
  const isBearer = token.startsWith("eyJ");
  if (!isBearer) url.searchParams.set("api_key", token);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  let res: Response;
  try {
    res = await fetch(url, {
      headers: isBearer ? { Authorization: `Bearer ${token}`, Accept: "application/json" } : { Accept: "application/json" },
    });
  } catch {
    throw new TmdbError("Could not reach TMDB. Check your internet connection and try again.");
  }
  if (res.status === 401) {
    throw new TmdbError(
      "TMDB rejected the key (401). In Settings, paste the \"API Key\" or the \"API Read Access Token\" from themoviedb.org → Settings → API.",
    );
  }
  if (res.status === 429) {
    if (attempt < 4) {
      await sleep(1200 * (attempt + 1));
      return request<T>(path, key, params, attempt + 1);
    }
    throw new TmdbError("TMDB is rate-limiting requests (429). Wait a few seconds and try again.");
  }
  if (!res.ok) {
    throw new TmdbError(`TMDB request failed with status ${res.status}. Try again later; if it persists, TMDB may be down.`);
  }
  return (await res.json()) as T;
}

interface RawResult {
  id: number;
  media_type?: string;
  title?: string;
  name?: string;
  release_date?: string;
  first_air_date?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  overview?: string;
  genre_ids?: number[];
  vote_average?: number;
}

function normalize(r: RawResult, fallback: MediaType): TmdbItem {
  const type: MediaType = r.media_type === "tv" || r.media_type === "movie" ? r.media_type : fallback;
  const date = r.release_date || r.first_air_date || "";
  return {
    tmdbId: r.id,
    mediaType: type,
    title: r.title || r.name || "Untitled",
    year: date ? Number(date.slice(0, 4)) || null : null,
    posterPath: r.poster_path ?? null,
    backdropPath: r.backdrop_path ?? null,
    overview: r.overview ?? "",
    genreIds: r.genre_ids ?? [],
    voteAverage: typeof r.vote_average === "number" ? r.vote_average : null,
  };
}

export async function trending(key: string, type: MediaType, language: string): Promise<TmdbItem[]> {
  if (DEMO) return demoTrending(type);
  const data = await request<{ results: RawResult[] }>(`/trending/${type}/week`, key, { language });
  return data.results.map((r) => normalize(r, type));
}

export async function search(key: string, query: string, language: string): Promise<TmdbItem[]> {
  if (DEMO) return demoSearch(query);
  const data = await request<{ results: RawResult[] }>("/search/multi", key, {
    query,
    language,
    include_adult: "false",
  });
  return data.results
    .filter((r) => r.media_type === "movie" || r.media_type === "tv")
    .map((r) => normalize(r, "movie"));
}

interface RawDetails {
  status?: string;
  vote_average?: number;
  seasons?: { season_number: number }[];
  runtime?: number | null;
  episode_run_time?: number[];
  last_episode_to_air?: { runtime?: number | null } | null;
  genres?: { id: number; name: string }[];
}

/** Fetches runtime and genre names, then returns what the library stores. */
export async function toTitleInput(key: string, item: TmdbItem, language: string): Promise<TitleInput> {
  const d: RawDetails = DEMO
    ? demoDetails(item)
    : await request<RawDetails>(`/${item.mediaType}/${item.tmdbId}`, key, { language });
  const runtime =
    item.mediaType === "movie"
      ? d.runtime ?? null
      : d.episode_run_time?.[0] ?? d.last_episode_to_air?.runtime ?? null;
  return {
    tmdbId: item.tmdbId,
    mediaType: item.mediaType,
    title: item.title,
    year: item.year,
    runtime: runtime && runtime > 0 ? runtime : null,
    genres: (d.genres ?? []).map((g) => g.name),
    posterPath: item.posterPath,
    backdropPath: item.backdropPath,
    overview: item.overview || null,
  };
}

export type GenreMap = Record<number, string>;

export async function genreMap(key: string, language: string): Promise<GenreMap> {
  if (DEMO) return demoGenreMap;
  const [movie, tv] = await Promise.all(
    (["movie", "tv"] as const).map((t) =>
      request<{ genres: { id: number; name: string }[] }>(`/genre/${t}/list`, key, { language }),
    ),
  );
  const map: GenreMap = {};
  for (const g of [...movie.genres, ...tv.genres]) map[g.id] = g.name;
  return map;
}

/** Cheap call used by Settings → Test connection. */
export async function testKey(key: string): Promise<void> {
  if (DEMO) return;
  await request("/configuration", key);
}

interface RawFullDetails extends RawDetails {
  id: number;
  title?: string;
  name?: string;
  release_date?: string;
  first_air_date?: string;
  overview?: string;
  tagline?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  vote_average?: number;
  status?: string;
  number_of_episodes?: number;
  seasons?: { season_number: number; name: string; episode_count: number; air_date: string | null; poster_path: string | null }[];
  created_by?: { name: string }[];
  credits?: {
    cast?: { name: string; character: string; profile_path: string | null }[];
    crew?: { name: string; job: string }[];
  };
  videos?: { results?: { site: string; type: string; key: string; name: string; official?: boolean }[] };
  "watch/providers"?: { results?: Record<string, RawRegionProviders> };
  recommendations?: { results?: RawResult[] };
}

interface RawProvider {
  provider_id: number;
  provider_name: string;
  logo_path: string | null;
  display_priority?: number;
}
interface RawRegionProviders {
  link?: string;
  flatrate?: RawProvider[];
  free?: RawProvider[];
  ads?: RawProvider[];
  rent?: RawProvider[];
  buy?: RawProvider[];
}

function providers(raw: RawRegionProviders | undefined): WatchProviders | null {
  if (!raw) return null;
  const list = (l?: RawProvider[]): Provider[] =>
    [...(l ?? [])]
      .sort((a, b) => (a.display_priority ?? 99) - (b.display_priority ?? 99))
      .map((p) => ({ id: p.provider_id, name: p.provider_name, logoPath: p.logo_path }));
  return { link: raw.link ?? null, stream: list(raw.flatrate), free: list(raw.free), ads: list(raw.ads), rent: list(raw.rent), buy: list(raw.buy) };
}

/** Best YouTube trailer: official trailers first, then any trailer, then teasers. */
function pickTrailer(videos: RawFullDetails["videos"]) {
  const yt = (videos?.results ?? []).filter((v) => v.site === "YouTube");
  const rank = (v: (typeof yt)[number]) => (v.type === "Trailer" ? 0 : v.type === "Teaser" ? 2 : 4) + (v.official ? 0 : 1);
  const best = [...yt].filter((v) => v.type === "Trailer" || v.type === "Teaser").sort((a, b) => rank(a) - rank(b))[0];
  return best ? { key: best.key, name: best.name } : null;
}

function peopleOf(d: RawFullDetails, mediaType: MediaType): Person[] {
  const cast = (d.credits?.cast ?? []).slice(0, 10).map((c, i): Person => ({ name: c.name, role: "cast", ord: i }));
  const makers =
    mediaType === "movie"
      ? (d.credits?.crew ?? []).filter((c) => c.job === "Director").map((c, i): Person => ({ name: c.name, role: "director", ord: i }))
      : (d.created_by ?? []).map((c, i): Person => ({ name: c.name, role: "creator", ord: i }));
  return [...cast, ...makers];
}

/** Cast and directors/creators only (used to fill Stats for titles never opened). */
export async function peopleFor(key: string, item: { tmdbId: number; mediaType: MediaType }, language: string): Promise<Person[]> {
  const d: RawFullDetails = DEMO
    ? demoFullDetails({ ...item, title: "", year: null, posterPath: null, backdropPath: null })
    : await request<RawFullDetails>(`/${item.mediaType}/${item.tmdbId}`, key, { language, append_to_response: "credits" });
  return peopleOf(d, item.mediaType);
}

/** Everything the detail sheet shows, in one request. */
export async function details(key: string, ref: TitleRef, language: string, region = "CH"): Promise<TitleDetails> {
  const d: RawFullDetails = DEMO
    ? demoFullDetails(ref)
    : await request<RawFullDetails>(`/${ref.mediaType}/${ref.tmdbId}`, key, {
        language,
        // Trailers in any language, falling back to English ones.
        include_video_language: `${language.slice(0, 2)},en,null`,
        append_to_response: "credits,videos,watch/providers,recommendations",
      });
  const date = d.release_date || d.first_air_date || "";
  const runtime =
    ref.mediaType === "movie" ? d.runtime ?? null : d.episode_run_time?.[0] ?? d.last_episode_to_air?.runtime ?? null;
  return {
    tmdbId: ref.tmdbId,
    mediaType: ref.mediaType,
    title: d.title || d.name || ref.title,
    year: date ? Number(date.slice(0, 4)) || null : ref.year,
    runtime: runtime && runtime > 0 ? runtime : null,
    genres: (d.genres ?? []).map((g) => g.name),
    posterPath: d.poster_path ?? ref.posterPath,
    backdropPath: d.backdrop_path ?? ref.backdropPath,
    overview: d.overview || ref.overview || null,
    voteAverage: typeof d.vote_average === "number" && d.vote_average > 0 ? d.vote_average : null,
    showStatus: ref.mediaType === "tv" ? d.status ?? null : null,
    tagline: d.tagline ?? "",
    seasons: (d.seasons ?? []).map((x) => ({
      seasonNumber: x.season_number,
      name: x.name,
      episodeCount: x.episode_count,
      airDate: x.air_date,
      posterPath: x.poster_path,
    })),
    cast: (d.credits?.cast ?? []).slice(0, 12).map((c) => ({ name: c.name, character: c.character, profilePath: c.profile_path })),
    makers:
      ref.mediaType === "movie"
        ? (d.credits?.crew ?? []).filter((c) => c.job === "Director").map((c) => c.name)
        : (d.created_by ?? []).map((c) => c.name),
    numberOfEpisodes: d.number_of_episodes ?? null,
    people: peopleOf(d, ref.mediaType),
    trailer: pickTrailer(d.videos),
    providers: providers(d["watch/providers"]?.results?.[region]),
    recommendations: (d.recommendations?.results ?? [])
      .filter((r) => (r.media_type ?? ref.mediaType) === "movie" || (r.media_type ?? ref.mediaType) === "tv")
      .slice(0, 18)
      .map((r) => normalize(r, ref.mediaType)),
  };
}

interface RawSeason {
  season_number: number;
  name: string;
  air_date: string | null;
  poster_path: string | null;
  episodes?: { episode_number: number; name: string; air_date: string | null; runtime: number | null }[];
}

/** Fetches episode lists for the given seasons, 20 seasons per request (TMDB's limit). */
export async function seasonsWithEpisodes(
  key: string,
  tvId: number,
  seasonNumbers: number[],
  language: string,
): Promise<SeasonInput[]> {
  if (DEMO) return demoSeasons(tvId);
  const out: SeasonInput[] = [];
  for (let i = 0; i < seasonNumbers.length; i += 20) {
    const chunk = seasonNumbers.slice(i, i + 20);
    const data = await request<Record<string, unknown>>(`/tv/${tvId}`, key, {
      language,
      append_to_response: chunk.map((n) => `season/${n}`).join(","),
    });
    for (const n of chunk) {
      const s = data[`season/${n}`] as RawSeason | undefined;
      if (!s) continue;
      out.push({
        seasonNumber: s.season_number,
        name: s.name,
        episodeCount: s.episodes?.length ?? null,
        airDate: s.air_date,
        posterPath: s.poster_path,
        episodes: (s.episodes ?? []).map((e) => ({
          episodeNumber: e.episode_number,
          name: e.name,
          airDate: e.air_date,
          runtime: e.runtime && e.runtime > 0 ? e.runtime : null,
        })),
      });
    }
  }
  return out;
}

export function toInput(d: TitleDetails): TitleInput {
  return {
    tmdbId: d.tmdbId,
    mediaType: d.mediaType,
    title: d.title,
    year: d.year,
    runtime: d.runtime,
    genres: d.genres,
    posterPath: d.posterPath,
    backdropPath: d.backdropPath,
    overview: d.overview,
    voteAverage: d.voteAverage,
    showStatus: d.showStatus,
  };
}

/** Looks a title up by its IMDb id (tt…). */
export async function findByImdb(key: string, imdbId: string, language: string): Promise<TmdbItem | null> {
  if (DEMO) return demoResolve(imdbId, "movie");
  const r = await request<{ movie_results: RawResult[]; tv_results: RawResult[] }>(`/find/${imdbId}`, key, {
    external_source: "imdb_id",
    language,
  });
  if (r.movie_results[0]) return normalize(r.movie_results[0], "movie");
  if (r.tv_results[0]) return normalize(r.tv_results[0], "tv");
  return null;
}

/** Searches one type, trying the year hint first and then without it. */
export async function searchTyped(
  key: string,
  query: string,
  type: MediaType,
  year: number | null | undefined,
  language: string,
): Promise<TmdbItem[]> {
  if (DEMO) {
    const hit = demoResolve(query, type);
    return hit ? [hit] : [];
  }
  const yearParam = type === "movie" ? "primary_release_year" : "first_air_date_year";
  const go = async (withYear: boolean) => {
    const params: Record<string, string> = { query, language, include_adult: "false" };
    if (withYear && year) params[yearParam] = String(year);
    const data = await request<{ results: RawResult[] }>(`/search/${type}`, key, params);
    return data.results.map((r) => normalize(r, type));
  };
  const first = year ? await go(true) : [];
  return first.length ? first : go(false);
}

/** Library data plus the list of season numbers (series). */
export async function titleBasics(
  key: string,
  item: TmdbItem,
  language: string,
): Promise<{ input: TitleInput; seasonNumbers: number[] }> {
  const d: RawDetails = DEMO ? { ...demoDetails(item), seasons: item.mediaType === "tv" ? demoSeasons(item.tmdbId).map((x) => ({ season_number: x.seasonNumber })) : [] } : await request<RawDetails>(`/${item.mediaType}/${item.tmdbId}`, key, { language });
  const runtime = item.mediaType === "movie" ? d.runtime ?? null : d.episode_run_time?.[0] ?? d.last_episode_to_air?.runtime ?? null;
  return {
    input: {
      tmdbId: item.tmdbId,
      mediaType: item.mediaType,
      title: item.title,
      year: item.year,
      runtime: runtime && runtime > 0 ? runtime : null,
      genres: (d.genres ?? []).map((g) => g.name),
      posterPath: item.posterPath,
      backdropPath: item.backdropPath,
      overview: item.overview || null,
      voteAverage: typeof d.vote_average === "number" && d.vote_average > 0 ? d.vote_average : null,
      showStatus: item.mediaType === "tv" ? d.status ?? null : null,
    },
    seasonNumbers: (d.seasons ?? []).map((x) => x.season_number),
  };
}
