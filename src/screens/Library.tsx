import { useEffect, useMemo, useState } from "react";
import { Icon } from "../components/Icon";
import { PosterCard } from "../components/PosterCard";
import { Segmented } from "../components/Segmented";
import { StarRating } from "../components/StarRating";
import { backend, isTauri } from "../lib/backend";
import { pickCsvSavePath } from "../lib/system";
import { imageUrl } from "../lib/tmdb";
import { episodeCode, STATUS_LABEL, type DiaryRow, type LibraryItem, type Status } from "../lib/types";
import { useApp } from "../state/AppContext";
import { ListsView } from "./Lists";

type View = "titles" | "lists" | "diary";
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

/** Bottom bar in select mode: add the selection to a list, or remove it from the library. */
function SelectionBar({ items, onDone }: { items: LibraryItem[]; onDone: () => void }) {
  const { lists, refreshLists, removeFromLibrary, toast } = useApp();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const n = items.length;

  const addTo = async (listId: number) => {
    const list = lists.find((l) => l.id === listId);
    setBusy(true);
    try {
      for (const i of items) await backend.listAdd(listId, { ...i, overview: null });
      await refreshLists();
      toast(`Added ${n} title${n === 1 ? "" : "s"} to “${list?.name}”`);
      onDone();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="selection-bar glass" role="toolbar" aria-label="Selected titles">
      {confirm ? (
        <>
          <span>
            <b>Remove {n} title{n === 1 ? "" : "s"} from your library?</b> Their status, rating, notes and watch history go. You can undo right after.
          </span>
          <button className="btn glass" onClick={() => setConfirm(false)} disabled={busy}>
            Cancel
          </button>
          <button
            className="btn danger-solid"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const ok = await removeFromLibrary(items.map((i) => i.id));
              setBusy(false);
              if (ok) onDone();
            }}
          >
            <Icon name="trash" size={15} /> Remove {n}
          </button>
        </>
      ) : (
        <>
          <span>
            <b>{n}</b> selected
          </span>
          <select
            className="glass select"
            value=""
            disabled={!n || busy || !lists.length}
            aria-label="Add the selected titles to a list"
            onChange={(e) => e.target.value && addTo(Number(e.target.value))}
          >
            <option value="">{lists.length ? "Add to list…" : "No lists yet"}</option>
            {lists.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
          <button className="btn glass danger" disabled={!n || busy} onClick={() => setConfirm(true)}>
            <Icon name="trash" size={15} /> Remove from library
          </button>
          <button className="btn glass" onClick={onDone}>
            Done
          </button>
        </>
      )}
    </div>
  );
}

export function Library() {
  const { library, openTitle, setSearchOpen, setAmbient, toast, lists } = useApp();
  const [view, setView] = useState<View>("titles");
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const stopSelecting = () => {
    setSelecting(false);
    setSelected(new Set());
  };
  const exportCsv = async () => {
    try {
      const d = new Date();
      const path = await pickCsvSavePath(`Cineverse library ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}.csv`);
      if (!path) return;
      const n = await backend.libraryExportCsv(path);
      toast(`Exported ${n} titles to ${path.split(/[\\/]/).pop()}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "error");
    }
  };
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
              { value: "lists", label: lists.length ? `Lists · ${lists.length}` : "Lists" },
              { value: "diary", label: "Diary" },
            ]}
          />
          {view === "titles" && library.length > 0 && (
            <button className={`btn glass ${selecting ? "on" : ""}`} aria-pressed={selecting} onClick={() => (selecting ? stopSelecting() : setSelecting(true))}>
              <Icon name="select" size={16} /> {selecting ? "Cancel" : "Select"}
            </button>
          )}
          {isTauri && library.length > 0 && (
            <button className="btn glass" onClick={exportCsv} title="Save your library as a CSV file (Excel, Google Sheets, Letterboxd)">
              <Icon name="export" size={16} /> Export
            </button>
          )}
          <button className="btn glass" onClick={() => setSearchOpen(true)}>
            <Icon name="plus" size={16} /> Add
          </button>
        </div>
      </header>

      {view === "diary" ? (
        <Diary />
      ) : view === "lists" ? (
        <ListsView />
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
                    selected={selecting ? selected.has(i.id) : undefined}
                    onHover={() => setAmbient(imageUrl(i.backdropPath, "w780") ?? imageUrl(i.posterPath, "w342"))}
                    onClick={() =>
                      selecting
                        ? setSelected((s) => {
                            const n = new Set(s);
                            if (n.has(i.id)) n.delete(i.id);
                            else n.add(i.id);
                            return n;
                          })
                        : openTitle(i)
                    }
                  />
                );
              })}
            </div>
          )}
          {selecting && (
            <SelectionBar items={shown.filter((i) => selected.has(i.id))} onDone={stopSelecting} />
          )}
        </>
      )}
    </div>
  );
}
