/**
 * New-episode alerts: refreshes the latest seasons of the series you follow
 * from TMDB, stores them (so Up next / Coming up stay current) and reports
 * episodes that aired since the last check and that you haven't ticked.
 */
import { backend } from "./backend";
import { pool } from "./importer";
import { seasonsWithEpisodes, titleBasics } from "./tmdb";
import { episodeCode, type LibraryItem } from "./types";

export interface NewEpisodes {
  item: LibraryItem;
  codes: string[];
}

export const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Series worth checking: ones you're watching, paused, or finished but still running. */
export const followed = (library: LibraryItem[]) =>
  library.filter((i) => i.mediaType === "tv" && (i.status === "watching" || i.status === "on_hold" || i.status === "completed"));

export async function checkNewEpisodes(
  key: string,
  language: string,
  library: LibraryItem[],
  since: string,
  onProgress?: (done: number, total: number) => void,
): Promise<NewEpisodes[]> {
  const today = localToday();
  const shows = followed(library);
  const found: NewEpisodes[] = [];
  let done = 0;
  await pool(shows, 4, async (item) => {
    try {
      const { input, seasonNumbers } = await titleBasics(
        key,
        { ...item, overview: "", genreIds: [], voteAverage: null },
        language,
      );
      await backend.titleOpen(input);
      const ended = input.showStatus === "Ended" || input.showStatus === "Canceled";
      const latest = seasonNumbers.filter((n) => n > 0).sort((a, b) => a - b).slice(-2);
      if (!ended && latest.length) {
        const seasons = await seasonsWithEpisodes(key, item.tmdbId, latest, language);
        const state = await backend.seriesSync(item.id, seasons);
        if (since) {
          const codes = state.seasons
            .filter((s) => s.seasonNumber > 0)
            .flatMap((s) =>
              s.episodes
                .filter((e) => e.aired && e.watchCount === 0 && e.airDate && e.airDate > since && e.airDate <= today)
                .map((e) => episodeCode(s.seasonNumber, e.episodeNumber)),
            );
          if (codes.length) found.push({ item, codes });
        }
      }
    } catch {
      /* one show failing (network, removed from TMDB) must not stop the rest */
    } finally {
      onProgress?.(++done, shows.length);
    }
  });
  return found;
}

export function describe(n: NewEpisodes): string {
  return n.codes.length === 1 ? n.codes[0] : `${n.codes.length} episodes (${n.codes[0]} – ${n.codes.at(-1)})`;
}
