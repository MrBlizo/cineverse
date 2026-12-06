/**
 * Turns the raw viewing data (StatsData) into everything the Stats screen and
 * Year in Review show. Pure functions: easy to test, shared by app and preview.
 *
 * Scope "all" counts everything, including imported titles without dates.
 * A year counts only dated activity in that year (diary viewings and episodes
 * ticked one by one or by season), because imports have no watch date.
 */
import type { StatsData, StatTitle } from "./types";

export type Scope = "all" | number;

export interface MonthRow {
  key: string;
  label: string;
  movieMinutes: number;
  episodeMinutes: number;
  movies: number;
  episodes: number;
}

export interface Ranked {
  name: string;
  count: number;
  titles: string[];
}

export interface YearReview {
  daysActive: number;
  longestStreak: { days: number; from: string; to: string } | null;
  busiestMonth: MonthRow | null;
  busiestDay: { day: string; minutes: number; movies: number; episodes: number } | null;
  first: { title: StatTitle; day: string } | null;
  last: { title: StatTitle; day: string } | null;
  newTitles: number;
}

export interface Stats {
  scope: Scope;
  years: number[];
  minutes: number;
  movies: number;
  movieViews: number;
  episodes: number;
  series: number;
  avgRating: number | null;
  rated: number;
  months: MonthRow[];
  ratings: { value: number; count: number }[];
  genres: Ranked[];
  decades: { label: string; count: number }[];
  topSeries: { title: StatTitle; episodes: number; minutes: number }[];
  favourites: StatTitle[];
  cast: Ranked[];
  makers: Ranked[];
  people: { synced: number; total: number; missing: StatTitle[] };
  review: YearReview | null;
  /** In a year view: titles watched before Cineverse tracked dates (imports) aren't counted. */
  undatedExcluded: number;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function rank(counts: Map<string, Set<string>>, limit: number): Ranked[] {
  return [...counts.entries()]
    .map(([name, titles]) => ({ name, count: titles.size, titles: [...titles] }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, limit);
}

function addDays(iso: string, n: number) {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function computeStats(data: StatsData, scope: Scope, today = new Date()): Stats {
  const byId = new Map(data.titles.map((t) => [t.id, t]));
  const inScope = (day: string | null) => scope === "all" || (day !== null && day.startsWith(`${scope}-`));

  const movieViews = data.movieViews.filter((v) => inScope(v.day) && byId.has(v.titleId));
  const episodeViews = data.episodeViews.filter((v) => inScope(v.day) && byId.has(v.titleId));

  // Which titles count as "watched" in this scope.
  const watched = new Set<number>();
  const movieViewCount = new Map<number, number>();
  for (const v of movieViews) {
    watched.add(v.titleId);
    movieViewCount.set(v.titleId, (movieViewCount.get(v.titleId) ?? 0) + 1);
  }
  const episodeCount = new Map<number, number>();
  const episodeMinutes = new Map<number, number>();
  for (const v of episodeViews) {
    watched.add(v.titleId);
    episodeCount.set(v.titleId, (episodeCount.get(v.titleId) ?? 0) + 1);
    episodeMinutes.set(v.titleId, (episodeMinutes.get(v.titleId) ?? 0) + (v.runtime ?? byId.get(v.titleId)?.runtime ?? 0));
  }
  if (scope === "all") {
    for (const t of data.titles) if (t.status === "completed") watched.add(t.id);
  }
  const watchedTitles = [...watched].map((id) => byId.get(id)!).filter(Boolean);

  let minutes = 0;
  for (const t of watchedTitles) {
    if (t.mediaType === "movie") {
      const views = movieViewCount.get(t.id) ?? 0;
      minutes += (scope === "all" && t.status === "completed" ? Math.max(1, views) : views) * (t.runtime ?? 0);
    } else {
      minutes += episodeMinutes.get(t.id) ?? 0;
    }
  }

  const years = [
    ...new Set(
      [...data.movieViews.map((v) => v.day), ...data.episodeViews.map((v) => v.day)]
        .filter((d): d is string => !!d)
        .map((d) => Number(d.slice(0, 4))),
    ),
  ].sort((a, b) => b - a);

  // Months: the chosen year, or the last 12 months for all time.
  const monthKeys: string[] = [];
  if (scope === "all") {
    for (let i = 11; i >= 0; i--) {
      const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - i, 1));
      monthKeys.push(d.toISOString().slice(0, 7));
    }
  } else {
    for (let m = 1; m <= 12; m++) monthKeys.push(`${scope}-${String(m).padStart(2, "0")}`);
  }
  const months = new Map<string, MonthRow>(
    monthKeys.map((k) => [k, { key: k, label: MONTHS[Number(k.slice(5, 7)) - 1], movieMinutes: 0, episodeMinutes: 0, movies: 0, episodes: 0 }]),
  );
  const dayTotals = new Map<string, { minutes: number; movies: number; episodes: number }>();
  const dayOf = (day: string) => {
    let d = dayTotals.get(day);
    if (!d) dayTotals.set(day, (d = { minutes: 0, movies: 0, episodes: 0 }));
    return d;
  };
  const dated: { day: string; titleId: number }[] = [];
  for (const v of data.movieViews) {
    const rt = byId.get(v.titleId)?.runtime ?? 0;
    const m = months.get(v.day.slice(0, 7));
    if (m) {
      m.movieMinutes += rt;
      m.movies++;
    }
    if (inScope(v.day)) {
      const d = dayOf(v.day);
      d.minutes += rt;
      d.movies++;
      dated.push({ day: v.day, titleId: v.titleId });
    }
  }
  for (const v of data.episodeViews) {
    if (!v.day) continue;
    const rt = v.runtime ?? byId.get(v.titleId)?.runtime ?? 0;
    const m = months.get(v.day.slice(0, 7));
    if (m) {
      m.episodeMinutes += rt;
      m.episodes++;
    }
    if (inScope(v.day)) {
      const d = dayOf(v.day);
      d.minutes += rt;
      d.episodes++;
      dated.push({ day: v.day, titleId: v.titleId });
    }
  }

  const ratedTitles = watchedTitles.filter((t) => t.rating != null);
  const ratings = Array.from({ length: 10 }, (_, i) => ({ value: (i + 1) / 2, count: 0 }));
  for (const t of ratedTitles) ratings[Math.round(t.rating! * 2) - 1].count++;

  const genreMap = new Map<string, Set<string>>();
  for (const t of watchedTitles) for (const g of t.genres) (genreMap.get(g) ?? genreMap.set(g, new Set()).get(g)!).add(t.title);

  const decadeMap = new Map<number, number>();
  for (const t of watchedTitles) if (t.year) decadeMap.set(Math.floor(t.year / 10) * 10, (decadeMap.get(Math.floor(t.year / 10) * 10) ?? 0) + 1);
  const decadeKeys = [...decadeMap.keys()].sort((a, b) => a - b);
  const decades = decadeKeys.length
    ? Array.from({ length: (decadeKeys.at(-1)! - decadeKeys[0]) / 10 + 1 }, (_, i) => {
        const d = decadeKeys[0] + i * 10;
        return { label: `${d}s`, count: decadeMap.get(d) ?? 0 };
      })
    : [];

  const topSeries = watchedTitles
    .filter((t) => t.mediaType === "tv" && (episodeCount.get(t.id) ?? 0) > 0)
    .map((t) => ({ title: t, episodes: episodeCount.get(t.id)!, minutes: episodeMinutes.get(t.id) ?? 0 }))
    .sort((a, b) => b.episodes - a.episodes || a.title.title.localeCompare(b.title.title))
    .slice(0, 8);

  const favourites = [...ratedTitles].sort((a, b) => b.rating! - a.rating! || a.title.localeCompare(b.title)).slice(0, 12);

  const synced = new Set(data.peopleSynced);
  const castMap = new Map<string, Set<string>>();
  const makerMap = new Map<string, Set<string>>();
  for (const p of data.people) {
    const t = byId.get(p.titleId);
    if (!t || !watched.has(t.id)) continue;
    const map = p.role === "cast" ? castMap : makerMap;
    (map.get(p.name) ?? map.set(p.name, new Set()).get(p.name)!).add(t.title);
  }

  let review: YearReview | null = null;
  if (scope !== "all") {
    const days = [...dayTotals.keys()].sort();
    let longest: YearReview["longestStreak"] = null;
    let start = days[0];
    for (let i = 0; i < days.length; i++) {
      if (i > 0 && days[i] !== addDays(days[i - 1], 1)) start = days[i];
      const len = Math.round((Date.parse(days[i]) - Date.parse(start)) / 86_400_000) + 1;
      if (!longest || len > longest.days) longest = { days: len, from: start, to: days[i] };
    }
    const busiestMonth = [...months.values()].reduce<MonthRow | null>(
      (best, m) => (m.movieMinutes + m.episodeMinutes > (best ? best.movieMinutes + best.episodeMinutes : 0) ? m : best),
      null,
    );
    const busiestDay = [...dayTotals.entries()].reduce<YearReview["busiestDay"]>(
      (best, [day, d]) => (!best || d.minutes > best.minutes ? { day, ...d } : best),
      null,
    );
    const sortedDated = [...dated].sort((a, b) => a.day.localeCompare(b.day));
    const firstEver = new Map<number, string>();
    for (const v of [...data.movieViews, ...data.episodeViews]) {
      if (!v.day) continue;
      const prev = firstEver.get(v.titleId);
      if (!prev || v.day < prev) firstEver.set(v.titleId, v.day);
    }
    review = {
      daysActive: days.length,
      longestStreak: longest,
      busiestMonth,
      busiestDay,
      first: sortedDated[0] ? { title: byId.get(sortedDated[0].titleId)!, day: sortedDated[0].day } : null,
      last: sortedDated.at(-1) ? { title: byId.get(sortedDated.at(-1)!.titleId)!, day: sortedDated.at(-1)!.day } : null,
      newTitles: [...watched].filter((id) => firstEver.get(id)?.startsWith(`${scope}-`)).length,
    };
  }

  const undatedExcluded =
    scope === "all"
      ? 0
      : data.titles.filter(
          (t) =>
            t.status === "completed" &&
            !data.movieViews.some((v) => v.titleId === t.id) &&
            !data.episodeViews.some((v) => v.titleId === t.id && v.day),
        ).length;

  return {
    scope,
    years,
    minutes,
    movies: watchedTitles.filter((t) => t.mediaType === "movie").length,
    movieViews: movieViews.length,
    episodes: episodeViews.length,
    series: watchedTitles.filter((t) => t.mediaType === "tv").length,
    avgRating: ratedTitles.length ? ratedTitles.reduce((s, t) => s + t.rating!, 0) / ratedTitles.length : null,
    rated: ratedTitles.length,
    months: [...months.values()],
    ratings,
    genres: rank(genreMap, 8),
    decades,
    topSeries,
    favourites,
    cast: rank(castMap, 10),
    makers: rank(makerMap, 8),
    people: {
      synced: watchedTitles.filter((t) => synced.has(t.id)).length,
      total: watchedTitles.length,
      missing: watchedTitles.filter((t) => !synced.has(t.id)),
    },
    review,
    undatedExcluded,
  };
}

export function formatHours(minutes: number): string {
  const h = minutes / 60;
  if (h >= 100) return `${Math.round(h).toLocaleString()} h`;
  if (h >= 1) return `${h.toFixed(1).replace(/\.0$/, "")} h`;
  return `${minutes} min`;
}
