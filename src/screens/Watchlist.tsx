import { useMemo, useState } from "react";
import { Icon } from "../components/Icon";
import { PosterCard } from "../components/PosterCard";
import { Segmented } from "../components/Segmented";
import { imageUrl } from "../lib/tmdb";
import type { WatchItem } from "../lib/types";
import { useApp } from "../state/AppContext";

type Sort = "priority" | "recent" | "shortest" | "az";

const sorters: Record<Sort, (a: WatchItem, b: WatchItem) => number> = {
  priority: (a, b) => Number(b.priority) - Number(a.priority) || b.addedAt.localeCompare(a.addedAt),
  recent: (a, b) => b.addedAt.localeCompare(a.addedAt),
  shortest: (a, b) => (a.runtime ?? 9999) - (b.runtime ?? 9999),
  az: (a, b) => a.title.localeCompare(b.title),
};

export function Watchlist() {
  const { watchlist, setPriority, removeFromWatchlist, setPickOpen, setSearchOpen, setAmbient, openTitle } = useApp();
  const [type, setType] = useState<"any" | "movie" | "tv">("any");
  const [sort, setSort] = useState<Sort>("priority");

  const shown = useMemo(
    () => watchlist.filter((w) => type === "any" || w.mediaType === type).sort(sorters[sort]),
    [watchlist, type, sort],
  );
  const movies = watchlist.filter((w) => w.mediaType === "movie");
  const movieHours = Math.round(movies.reduce((s, m) => s + (m.runtime ?? 0), 0) / 60);

  return (
    <div className="screen-inner">
      <header className="page-head">
        <div>
          <h1>Watchlist</h1>
          <p>
            {watchlist.length} titles · {movies.length} movies · {watchlist.length - movies.length} series
            {movieHours > 0 && ` · about ${movieHours} h of movies`}
          </p>
        </div>
        <div className="page-actions">
          <button className="btn glass" onClick={() => setSearchOpen(true)}>
            <Icon name="plus" size={16} /> Add
          </button>
          <button className="btn accent" onClick={() => setPickOpen(true)} disabled={watchlist.length === 0}>
            <Icon name="dice" size={16} /> Pick for me
          </button>
        </div>
      </header>

      {watchlist.length === 0 ? (
        <div className="empty glass">
          <Icon name="bookmark" size={36} />
          <h2>Nothing saved yet</h2>
          <p>Search for a movie or series, or add one from the trending rows on Home.</p>
          <button className="btn accent" onClick={() => setSearchOpen(true)}>
            <Icon name="search" size={16} /> Search
          </button>
        </div>
      ) : (
        <>
          <div className="toolbar">
            <Segmented
              label="Show"
              value={type}
              onChange={setType}
              options={[
                { value: "any", label: "All" },
                { value: "movie", label: "Movies" },
                { value: "tv", label: "Series" },
              ]}
            />
            <select className="glass select" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">
              <option value="priority">Starred first</option>
              <option value="recent">Recently added</option>
              <option value="shortest">Shortest first</option>
              <option value="az">A–Z</option>
            </select>
          </div>
          <div className="poster-grid">
            {shown.map((w) => (
              <PosterCard
                key={w.id}
                title={w.title}
                year={w.year}
                mediaType={w.mediaType}
                posterPath={w.posterPath}
                subtitle={[w.year, w.runtime ? `${w.runtime} min${w.mediaType === "tv" ? "/ep" : ""}` : null].filter(Boolean).join(" · ")}
                onHover={() => setAmbient(imageUrl(w.backdropPath, "w780") ?? imageUrl(w.posterPath, "w342"))}
                onClick={() => openTitle(w)}
                actions={
                  <>
                    <button
                      className={`glass round small ${w.priority ? "starred" : ""}`}
                      title={w.priority ? "Starred: twice as likely in Fair mode" : "Star (twice as likely to be picked)"}
                      aria-pressed={w.priority}
                      onClick={() => setPriority(w.id, !w.priority)}
                    >
                      <Icon name="star" size={15} filled={w.priority} />
                    </button>
                    <button className="glass round small" title="Remove from watchlist" onClick={() => removeFromWatchlist(w.id)}>
                      <Icon name="x" size={15} />
                    </button>
                  </>
                }
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
