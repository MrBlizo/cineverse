/**
 * Preview-only sample catalogue: invented titles with generated artwork.
 * Active only in a plain browser with `?demo=1` in the URL, never inside the
 * Tauri app, so your real library never contains sample data.
 */
import type { MediaType, SeasonInput, TitleRef, TmdbItem } from "./types";

export const DEMO =
  typeof window !== "undefined" &&
  !("__TAURI_INTERNALS__" in window) &&
  new URLSearchParams(window.location.search).has("demo");

export const demoGenreMap: Record<number, string> = {
  1: "Drama",
  2: "Science Fiction",
  3: "Thriller",
  4: "Comedy",
  5: "Mystery",
  6: "Adventure",
  7: "Animation",
  8: "Crime",
};

const palettes = [
  ["#1b1f5e", "#6f4bff", "#ff8a65"],
  ["#03263a", "#0f9bb5", "#f8e16c"],
  ["#2a0b2e", "#c2185b", "#ffb74d"],
  ["#0d2b1d", "#2e9d68", "#e8f5a2"],
  ["#20123a", "#8e44ad", "#5dd6ff"],
  ["#2d1a0a", "#e0752d", "#ffe0a3"],
  ["#081a33", "#2f6fdc", "#ff5f7a"],
  ["#1e1e1e", "#5c5c6e", "#f0c75e"],
];

const catalogue: { title: string; type: MediaType; year: number; genres: number[]; runtime: number }[] = [
  { title: "Glass Harbor", type: "movie", year: 2026, genres: [1, 5], runtime: 118 },
  { title: "Night Orbit", type: "movie", year: 2025, genres: [2, 6], runtime: 141 },
  { title: "The Quiet Signal", type: "tv", year: 2024, genres: [3, 2], runtime: 52 },
  { title: "Saffron Road", type: "movie", year: 2026, genres: [6, 1], runtime: 104 },
  { title: "Paper Lanterns", type: "tv", year: 2026, genres: [4, 1], runtime: 28 },
  { title: "Low Tide", type: "movie", year: 2023, genres: [3, 8], runtime: 96 },
  { title: "Atlas of Echoes", type: "tv", year: 2025, genres: [5, 2], runtime: 47 },
  { title: "Small Hours", type: "movie", year: 2026, genres: [1], runtime: 88 },
  { title: "Copper Sky", type: "movie", year: 2024, genres: [6, 2], runtime: 132 },
  { title: "Velvet Static", type: "tv", year: 2026, genres: [8, 3], runtime: 58 },
  { title: "Moth & Ember", type: "movie", year: 2025, genres: [7, 6], runtime: 97 },
  { title: "North of Nowhere", type: "tv", year: 2023, genres: [4, 6], runtime: 31 },
  { title: "The Lighthouse Clause", type: "movie", year: 2026, genres: [5, 3], runtime: 112 },
  { title: "Blue Hour Club", type: "tv", year: 2024, genres: [1, 4], runtime: 44 },
  { title: "Fever Garden", type: "movie", year: 2025, genres: [3, 5], runtime: 125 },
  { title: "Long Way Home", type: "tv", year: 2026, genres: [1, 6], runtime: 55 },
];

function escapeXml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function art(i: number, w: number, h: number, title: string | null): string {
  const [a, b, c] = palettes[i % palettes.length];
  const cx = 30 + ((i * 37) % 40);
  const cy = 25 + ((i * 53) % 35);
  const words = title ? title.toUpperCase().split(" ") : [];
  const lines = words.reduce<string[]>((acc, word) => {
    const last = acc[acc.length - 1];
    if (last && (last + " " + word).length <= 12) acc[acc.length - 1] = last + " " + word;
    else acc.push(word);
    return acc;
  }, []);
  const text = lines
    .map(
      (l, k) =>
        `<text x="${w / 2}" y="${h * 0.74 + k * 30}" text-anchor="middle" font-family="Georgia, serif" font-size="26" letter-spacing="3" fill="white" fill-opacity="0.92">${escapeXml(l)}</text>`,
    )
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<defs><linearGradient id="g" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="${b}"/><stop offset="1" stop-color="${a}"/></linearGradient>
<radialGradient id="s" cx="${cx}%" cy="${cy}%" r="45%"><stop offset="0" stop-color="${c}" stop-opacity="0.95"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient></defs>
<rect width="100%" height="100%" fill="url(#g)"/><rect width="100%" height="100%" fill="url(#s)"/>
<circle cx="${(cx / 100) * w}" cy="${(cy / 100) * h}" r="${Math.min(w, h) * 0.16}" fill="${c}" fill-opacity="0.85"/>
<path d="M0 ${h * 0.62} Q ${w * 0.3} ${h * 0.5} ${w * 0.55} ${h * 0.6} T ${w} ${h * 0.55} V ${h} H 0 Z" fill="${a}" fill-opacity="0.75"/>
${text}</svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

const items: TmdbItem[] = catalogue.map((c, i) => ({
  tmdbId: 900000 + i,
  mediaType: c.type,
  title: c.title,
  year: c.year,
  posterPath: art(i, 342, 513, c.title),
  backdropPath: art(i + 3, 1280, 720, null),
  overview:
    "A sample title used only for the design preview. Real titles, posters and descriptions come from TMDB once your key is set.",
  genreIds: c.genres,
  voteAverage: 6.5 + ((i * 7) % 30) / 10,
}));

export function demoTrending(type: MediaType): TmdbItem[] {
  return items.filter((i) => i.mediaType === type);
}

export function demoSearch(query: string): TmdbItem[] {
  const q = query.toLowerCase();
  return items.filter((i) => i.title.toLowerCase().includes(q));
}

export function demoDetails(item: TmdbItem) {
  const c = catalogue[item.tmdbId - 900000];
  return {
    runtime: item.mediaType === "movie" ? c?.runtime : undefined,
    episode_run_time: item.mediaType === "tv" && c ? [c.runtime] : [],
    genres: item.genreIds.map((id) => ({ id, name: demoGenreMap[id] })),
  };
}

const castNames = ["Mara Ellison", "Tomás Reyes", "Aiko Brandt", "Jonah Pike", "Leila Haddad", "Ravi Okafor", "Nina Sørensen", "Felix Duarte"];

function seasonCount(i: number) {
  return 2 + (i % 2);
}

export function demoSeasons(tmdbId: number): SeasonInput[] {
  const i = tmdbId - 900000;
  const n = seasonCount(i);
  return Array.from({ length: n }, (_, k) => {
    const season = k + 1;
    const lastSeason = season === n && i % 3 !== 0;
    return {
      seasonNumber: season,
      name: `Season ${season}`,
      episodeCount: 8,
      airDate: `${2022 + k}-03-01`,
      posterPath: null,
      episodes: Array.from({ length: 8 }, (_, e) => ({
        episodeNumber: e + 1,
        name: ["Pilot", "The Long Night", "Static", "Crossing", "Glass Walls", "Undertow", "The Offer", "Homecoming"][e],
        airDate: lastSeason && e >= 5 ? `2027-0${e - 3}-10` : `${2022 + k}-0${1 + Math.floor(e / 3)}-${String(10 + e).padStart(2, "0")}`,
        runtime: catalogue[i]?.runtime ?? 45,
      })),
    };
  });
}

export function demoFullDetails(ref: TitleRef) {
  const i = ref.tmdbId - 900000;
  const c = catalogue[i];
  const item = items[i];
  const base = demoDetails(item ?? { ...ref, genreIds: [], overview: "", voteAverage: null } as TmdbItem);
  return {
    ...base,
    id: ref.tmdbId,
    title: c?.title,
    name: c?.title,
    release_date: `${c?.year ?? 2025}-05-01`,
    overview: item?.overview,
    tagline: "Every story starts somewhere.",
    poster_path: item?.posterPath,
    backdrop_path: item?.backdropPath,
    vote_average: item?.voteAverage ?? 7,
    status: ref.mediaType === "tv" ? (i % 3 === 0 ? "Ended" : "Returning Series") : "Released",
    number_of_episodes: ref.mediaType === "tv" ? seasonCount(i) * 8 : undefined,
    seasons:
      ref.mediaType === "tv"
        ? demoSeasons(ref.tmdbId).map((s) => ({
            season_number: s.seasonNumber,
            name: s.name ?? "",
            episode_count: 8,
            air_date: s.airDate,
            poster_path: null,
          }))
        : [],
    created_by: [{ name: "Sample Creator" }],
    videos: { results: [{ site: "YouTube", type: "Trailer", key: "dQw4w9WgXcQ", name: "Official Trailer", official: true }] },
    "watch/providers": {
      results: {
        CH: {
          link: "https://www.themoviedb.org/",
          flatrate: [
            { provider_id: 8, provider_name: "Netflix", logo_path: null, display_priority: 1 },
            { provider_id: 337, provider_name: "Disney Plus", logo_path: null, display_priority: 2 },
          ],
          rent: [{ provider_id: 2, provider_name: "Apple TV", logo_path: null, display_priority: 3 }],
          buy: [{ provider_id: 2, provider_name: "Apple TV", logo_path: null, display_priority: 3 }],
        },
      },
    },
    recommendations: {
      results: items
        .filter((x) => x.tmdbId !== ref.tmdbId)
        .slice(0, 8)
        .map((x) => ({ id: x.tmdbId, media_type: x.mediaType, title: x.title, name: x.title, poster_path: x.posterPath, backdrop_path: x.backdropPath, release_date: `${x.year}-01-01`, overview: x.overview })),
    },
    credits: {
      cast: castNames.map((name, k) => ({ name, character: ["Ada", "Marco", "Yuki", "Sam", "Noor", "Dev", "Ingrid", "Paulo"][k], profile_path: null })),
      crew: [{ name: "Sample Director", job: "Director" }],
    },
  };
}

/** Preview only: maps any import row to a sample title so the review screen can be tried. */
export function demoResolve(query: string, type: MediaType): TmdbItem | null {
  let h = 0;
  for (const ch of query) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  if (h % 11 === 0) return null;
  const pool = items.filter((i) => i.mediaType === type);
  const base = pool[h % pool.length];
  return { ...base, title: query.startsWith("tt") ? base.title : query };
}
