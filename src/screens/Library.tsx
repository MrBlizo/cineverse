import { useEffect, useMemo, useState } from "react";
import { Icon } from "../components/Icon";
import { PosterCard } from "../components/PosterCard";
import { Segmented } from "../components/Segmented";
import { StarRating } from "../components/StarRating";
import { backend } from "../lib/backend";
import { imageUrl } from "../lib/tmdb";
import { episodeCode, STATUS_LABEL, type DiaryRow, type LibraryItem, type Status } from "../lib/types";
import { useApp } from "../state/AppContext";

type View = "titles" | "diary";
type StatusFilter = "all" | Status;
type Sort = "recent" | "rating" | "az";

export function libraryProgress(item: LibraryItem): { subtitle: string; progress?: number } {
  if (item.mediaType === "movie") {
    const parts = [item.rating ? `★ ${item.rating.toFixed(1)}` : null, item.watchCount > 1 ? `Watched ${item.watchCount}×` : item.watchCount ? "Watched" : STATUS_LABEL[item.status]];
    return { subtitle: parts.filter(Boolean).join(" · ") };
  }
  const pct = item.airedEpisodes ? Math.round((item.watchedEpisodes / item.airedEpisodes) * 100) : undefined;
  const next = item.nextEpisode;
  const state =
    item.status === "completed"
      ? "Completed"
      : next?.aired
        ? `Next ${episodeCode(next.seasonNumber, next.episodeNumber)}`
        : next
          ? "Waiting for new episodes"
          : item.watchedEpisodes
            ? "Caught up"
            : STATUS_LABEL[item.status];
  return { subtitle: [item.rating ? `★ ${item.rating.toFixed(1)}` : null, state].filter(Boolean).join(" · "), progress: pct };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function monthLabel(day: string) {
  const d = new Date(day + "T12:00:00");
  return d.toLocaleDateString(undefined, { month: "long", year: "numeric" });
}

function Diary() {
  const { openTitle, library } = useApp();
  const [rows, setRows] = useState<DiaryRow[] | null>(null);

  useEffect(() => {
    backend.diaryList(1000).then(setRows).catch(() => setRows([]));
  }, [library]);

  if (!rows) return null;
  if (rows.length === 0) {
    return (
      <div className="empty glass">
        <Icon name="clock" size={36} />
        <h2>Your diary is empty</h2>
        <p>Every movie you log and every episode you tick off shows up here, by date.</p>
      </div>
    );
  }
  const groups: { month: string; rows: DiaryRow[] }[] = [];
  for (const r of rows) {
    const m = monthLabel(r.day);
    if (groups.at(-1)?.month !== m) groups.push({ month: m, rows: [] });
    groups.at(-1)!.rows.push(r);
  }
  return (
    <div className="diary">
      {groups.map((g) => (
        <section key={g.month}>
          <h2 className="diary-month">{g.month}</h2>
          <ul>
            {g.rows.map((r) => {
              const thumb = imageUrl(r.posterPath, "w92");
              const d = new Date(r.day + "T12:00:00");
              return (
                <li key={`${r.kind}-${r.logId ?? r.titleId}-${r.day}`}>
                  <button
                    className="diary-row glass"
                    onClick={() =>
                      openTitle({ tmdbId: r.tmdbId, mediaType: r.mediaType, title: r.title, year: null, posterPath: r.posterPath, backdropPath: null })
                    }
                  >
                    <span className="diary-day">
                      <b>{d.getDate()}</b>
                      <em>{d.toLocaleDateString(undefined, { weekday: "short" })}</em>
                    </span>
                    <span className="thumb">{thumb ? <img src={thumb} alt="" /> : <Icon name={r.mediaType === "tv" ? "tv" : "film"} />}</span>
                    <span className="diary-main">
                      <strong>{r.title}</strong>
                      <span className="muted-small">
                        {r.kind === "episodes"
                          ? r.episodeCount === 1
                            ? r.firstEpisode
                            : `${r.firstEpisode} – ${r.lastEpisode} · ${r.episodeCount} episodes`
                          : r.isRewatch
                            ? "Movie · Rewatch"
                            : "Movie"}
                      </span>
                      {r.note && <span className="diary-note">“{r.note}”</span>}
                    </span>
                    {r.rating ? <StarRating value={r.rating} readOnly size={15} /> : <span />}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function Library() {
  const { library, openTitle, setSearchOpen, setAmbient } = useApp();
  const [view, setView] = useState<View>("titles");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [type, setType] = useState<"any" | "movie" | "tv">("any");
  const [sort, setSort] = useState<Sort>("recent");

  const stats = useMemo(() => {
    const movies = library.filter((i) => i.mediaType === "movie" && (i.watchCount > 0 || i.status === "completed")).length;
    const episodes = library.reduce((s, i) => s + i.watchedEpisodes, 0);
    const hours = Math.round(library.reduce((s, i) => s + i.watchedMinutes, 0) / 60);
    const watching = library.filter((i) => i.status === "watching").length;
    return { movies, episodes, hours, watching };
  }, [library]);

  const shown = useMemo(() => {
    const list = library.filter((i) => (status === "all" || i.status === status) && (type === "any" || i.mediaType === type));
    const cmp: Record<Sort, (a: LibraryItem, b: LibraryItem) => number> = {
      recent: (a, b) => b.lastActivity.localeCompare(a.lastActivity),
      rating: (a, b) => (b.rating ?? -1) - (a.rating ?? -1) || a.title.localeCompare(b.title),
      az: (a, b) => a.title.localeCompare(b.title),
    };
    return list.sort(cmp[sort]);
  }, [library, status, type, sort]);

  return (
    <div className="screen-inner">
      <header className="page-head">
        <div>
          <h1>Library</h1>
          <p>
            {plural(stats.movies, "movie")} · {plural(stats.episodes, "episode")} · about {stats.hours} h watched
            {stats.watching ? ` · ${stats.watching} series in progress` : ""}
          </p>
        </div>
        <div className="page-actions">
          <Segmented
            label="View"
            value={view}
            onChange={setView}
            options={[
              { value: "titles", label: "Titles" },
              { value: "diary", label: "Diary" },
            ]}
          />
          <button className="btn glass" onClick={() => setSearchOpen(true)}>
            <Icon name="plus" size={16} /> Add
          </button>
        </div>
      </header>

      {view === "diary" ? (
        <Diary />
      ) : library.length === 0 ? (
        <div className="empty glass">
          <Icon name="library" size={36} />
          <h2>Nothing watched yet</h2>
          <p>Open any movie or series and press “Mark watched”, or tick off episodes. Everything you've seen collects here.</p>
          <button className="btn accent" onClick={() => setSearchOpen(true)}>
            <Icon name="search" size={16} /> Find a title
          </button>
        </div>
      ) : (
        <>
          <div className="toolbar">
            <div className="toolbar-group">
              <Segmented
                label="Status"
                value={status}
                onChange={setStatus}
                options={[
                  { value: "all", label: "All" },
                  { value: "watching", label: "Watching" },
                  { value: "completed", label: "Completed" },
                  { value: "on_hold", label: "On hold" },
                  { value: "dropped", label: "Dropped" },
                ]}
              />
              <Segmented
                label="Type"
                value={type}
                onChange={setType}
                options={[
                  { value: "any", label: "Both" },
                  { value: "movie", label: "Movies" },
                  { value: "tv", label: "Series" },
                ]}
              />
            </div>
            <select className="glass select" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">
              <option value="recent">Recent activity</option>
              <option value="rating">Your rating</option>
              <option value="az">A–Z</option>
            </select>
          </div>
          {shown.length === 0 ? (
            <p className="muted-small center">Nothing here with these filters.</p>
          ) : (
            <div className="poster-grid">
              {shown.map((i) => {
                const p = libraryProgress(i);
                return (
                  <PosterCard
                    key={i.id}
                    title={i.title}
                    year={i.year}
                    mediaType={i.mediaType}
                    posterPath={i.posterPath}
                    subtitle={p.subtitle}
                    progress={p.progress}
                    onHover={() => setAmbient(imageUrl(i.backdropPath, "w780") ?? imageUrl(i.posterPath, "w342"))}
                    onClick={() => openTitle(i)}
                  />
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
