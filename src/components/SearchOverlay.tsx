import { useEffect, useRef, useState } from "react";
import { LiquidGlass } from "../glass/LiquidGlass";
import { imageUrl, search, TmdbError } from "../lib/tmdb";
import type { TmdbItem } from "../lib/types";
import { useApp } from "../state/AppContext";
import { Icon } from "./Icon";

export function SearchOverlay() {
  const { setSearchOpen, settings, inWatchlist, addToWatchlist, setScreen, openTitle } = useApp();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<TmdbItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => input.current?.focus(), []);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      setError(null);
      return;
    }
    let live = true;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const r = await search(settings.tmdbKey, q, settings.language);
        if (live) {
          setResults(r.slice(0, 12));
          setError(null);
        }
      } catch (e) {
        if (live) setError(e instanceof TmdbError ? e.message : String(e));
      } finally {
        if (live) setLoading(false);
      }
    }, 280);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [query, settings.tmdbKey, settings.language]);

  const add = async (item: TmdbItem) => {
    const key = `${item.mediaType}-${item.tmdbId}`;
    setBusy(key);
    await addToWatchlist(item);
    setBusy(null);
  };

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && setSearchOpen(false)}>
      <LiquidGlass className="search-panel" radius={26} bezel={20} strength={46} blur={18} tint="strong">
        <div className="search-input">
          <Icon name="search" size={20} />
          <input
            ref={input}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search movies & series…"
            spellCheck={false}
          />
          {loading && <span className="spinner" />}
          <kbd>Esc</kbd>
        </div>

        {error && (
          <div className="search-message error">
            <p>{error}</p>
            {!settings.tmdbKey && (
              <button
                className="btn glass"
                onClick={() => {
                  setSearchOpen(false);
                  setScreen("settings");
                }}
              >
                Open Settings
              </button>
            )}
          </div>
        )}

        {!error && query.trim().length >= 2 && !loading && results.length === 0 && (
          <div className="search-message">No movies or series match “{query.trim()}”.</div>
        )}

        <ul className="search-results">
          {results.map((r) => {
            const saved = inWatchlist(r);
            const key = `${r.mediaType}-${r.tmdbId}`;
            const thumb = imageUrl(r.posterPath, "w92");
            return (
              <li key={key}>
                <button className="result-open" onClick={() => openTitle(r)} aria-label={`Open ${r.title}`} />
                <div className="thumb">{thumb ? <img src={thumb} alt="" /> : <Icon name={r.mediaType === "tv" ? "tv" : "film"} />}</div>
                <div className="meta">
                  <strong>{r.title}</strong>
                  <span>
                    {r.mediaType === "tv" ? "Series" : "Movie"}
                    {r.year ? ` · ${r.year}` : ""}
                    {r.voteAverage ? ` · ★ ${r.voteAverage.toFixed(1)}` : ""}
                  </span>
                </div>
                <button
                  className={`btn ${saved ? "glass" : "accent"}`}
                  disabled={!!saved || busy === key}
                  onClick={() => add(r)}
                >
                  <Icon name={saved ? "check" : "plus"} size={16} />
                  {saved ? "On watchlist" : busy === key ? "Adding…" : "Watchlist"}
                </button>
              </li>
            );
          })}
        </ul>
      </LiquidGlass>
    </div>
  );
}
