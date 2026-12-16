import { useEffect, useMemo, useState } from "react";
import { Icon } from "../components/Icon";
import { PosterCard, PosterRow } from "../components/PosterCard";
import { UpdateBanner } from "../components/UpdateCard";
import logo from "../assets/logo.svg";
import { LiquidGlass } from "../glass/LiquidGlass";
import { DEMO } from "../lib/demo";
import { openExternal } from "../lib/open";
import { backend } from "../lib/backend";
import { imageUrl, TmdbError, trending } from "../lib/tmdb";
import { episodeCode, type LibraryItem, type TmdbItem } from "../lib/types";
import { libraryProgress } from "./Library";
import type { RadarItem, RadarKind } from "../lib/radar";
import { useApp } from "../state/AppContext";

function AddButton({ item }: { item: TmdbItem }) {
  const { inWatchlist, addToWatchlist } = useApp();
  const [busy, setBusy] = useState(false);
  const saved = !!inWatchlist(item);
  return (
    <button
      className={`glass round small ${saved ? "saved" : ""}`}
      aria-label={saved ? "On your watchlist" : `Add ${item.title} to watchlist`}
      title={saved ? "On your watchlist" : "Add to watchlist"}
      disabled={saved || busy}
      onClick={async (e) => {
        e.stopPropagation();
        setBusy(true);
        await addToWatchlist(item);
        setBusy(false);
      }}
    >
      <Icon name={saved ? "check" : "plus"} size={16} />
    </button>
  );
}

const RADAR_BADGE: Record<RadarKind, string> = {
  "season-new": "New season",
  "season-soon": "Season soon",
  "sequel-new": "New sequel",
  "sequel-soon": "Sequel",
  "collection-gap": "You missed",
  universe: "",
};
type RadarFilter = "all" | "seasons" | "sequels" | string;

/** Release radar: new seasons, sequels, parts you missed and universe releases. */
function RadarRow() {
  const { radar, radarStatus, scanRadarNow, dismissRadar, openTitle, setAmbient, settings } = useApp();
  const [filter, setFilter] = useState<RadarFilter>("all");
  const universes = [...new Set(radar.filter((r) => r.kind === "universe").map((r) => r.reason))];
  const shown = radar.filter((r) =>
    filter === "all"
      ? true
      : filter === "seasons"
        ? r.kind.startsWith("season")
        : filter === "sequels"
          ? r.kind.startsWith("sequel") || r.kind === "collection-gap"
          : r.kind === "universe" && r.reason === filter,
  );
  if (!settings.radar || (!radar.length && !radarStatus.scanning)) return null;
  const chips: { id: RadarFilter; label: string; n: number }[] = [
    { id: "all", label: "All", n: radar.length },
    { id: "seasons", label: "New seasons", n: radar.filter((r) => r.kind.startsWith("season")).length },
    { id: "sequels", label: "Sequels & collections", n: radar.filter((r) => r.kind.startsWith("sequel") || r.kind === "collection-gap").length },
    ...universes.map((u) => ({ id: u, label: u, n: radar.filter((r) => r.kind === "universe" && r.reason === u).length })),
  ].filter((c) => c.id === "all" || c.n > 0);
  return (
    <PosterRow
      title="Release radar"
      extra={
        <>
          {chips.length > 2 &&
            chips.map((c) => (
              <button key={c.id} className={`chip-toggle ${filter === c.id ? "on" : ""}`} aria-pressed={filter === c.id} onClick={() => setFilter(c.id)}>
                {c.label}
              </button>
            ))}
          <button
            className="glass round small"
            title={radarStatus.scanning ? "Checking…" : "Check for new seasons and sequels now"}
            aria-label="Refresh release radar"
            disabled={radarStatus.scanning}
            onClick={() => scanRadarNow(true)}
          >
            {radarStatus.scanning ? <span className="spinner" /> : <Icon name="refresh" size={14} />}
          </button>
        </>
      }
      empty={
        radarStatus.scanning && !radar.length ? (
          <div className="radar-scanning glass">
            <span className="spinner" />
            <span>
              Looking for new seasons, sequels and universe releases
              {radarStatus.total ? ` · ${radarStatus.done} of ${radarStatus.total} titles` : "…"}
            </span>
          </div>
        ) : null
      }
    >
      {shown.map((r: RadarItem) => (
        <PosterCard
          key={r.key}
          title={r.item.title}
          year={r.item.year}
          mediaType={r.item.mediaType}
          posterPath={r.item.posterPath}
          badge={RADAR_BADGE[r.kind] || r.reason}
          subtitle={r.label}
          note={r.kind === "universe" ? undefined : r.reason}
          onHover={() => setAmbient(imageUrl(r.item.backdropPath, "w780") ?? imageUrl(r.item.posterPath, "w342"))}
          onClick={() => openTitle(r.item)}
          actions={
            <>
              {!r.kind.startsWith("season") && <AddButton item={r.item} />}
              <button
                className="glass round small"
                aria-label={`Hide ${r.item.title} from the radar`}
                title="Not interested: hide from the radar"
                onClick={(e) => {
                  e.stopPropagation();
                  dismissRadar(r);
                }}
              >
                <Icon name="x" size={14} />
              </button>
            </>
          }
        />
      ))}
    </PosterRow>
  );
}

function NextEpisodeButton({ item }: { item: LibraryItem }) {
  const { refreshAll, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const n = item.nextEpisode!;
  const code = episodeCode(n.seasonNumber, n.episodeNumber);
  return (
    <button
      className="glass round small"
      title={`Mark ${code} watched`}
      aria-label={`Mark ${item.title} ${code} watched`}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await backend.episodeSetWatched(item.id, n.seasonNumber, n.episodeNumber, true);
          await refreshAll();
          toast(`Watched ${item.title} ${code}`);
        } catch (e) {
          toast(e instanceof Error ? e.message : String(e), "error");
        } finally {
          setBusy(false);
        }
      }}
    >
      <Icon name="check" size={16} />
    </button>
  );
}

function Welcome() {
  const { setScreen } = useApp();
  return (
    <div className="welcome">
      <LiquidGlass className="welcome-card" radius={34} bezel={24} strength={50}>
        <img className="welcome-logo" src={logo} alt="Cineverse logo" draggable={false} />
        <h1>Welcome to Cineverse</h1>
        <p className="lead">Track every movie and series you watch, keep a watchlist, and let Cineverse pick what's next.</p>
        <ol className="steps">
          <li>
            <b>1</b> Create a free account on themoviedb.org.
          </li>
          <li>
            <b>2</b> In your TMDB account, open Settings → API and request a free Developer key.
          </li>
          <li>
            <b>3</b> Paste the API Key (or the API Read Access Token) into Cineverse's Settings.
          </li>
        </ol>
        <div className="welcome-actions">
          <button className="btn glass" onClick={() => openExternal("https://www.themoviedb.org/settings/api")}>
            <Icon name="external" size={16} /> Open TMDB API page
          </button>
          <button className="btn accent" onClick={() => setScreen("settings")}>
            <Icon name="settings" size={16} /> Paste my key
          </button>
        </div>
      </LiquidGlass>
    </div>
  );
}

export function Home() {
  const { settings, watchlist, library, setAmbient, genres, addToWatchlist, inWatchlist, openTitle, pendingImport, openImport, setScreen, setStatsYear } = useApp();
  const [movies, setMovies] = useState<TmdbItem[]>([]);
  const [series, setSeries] = useState<TmdbItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [featuredIndex, setFeaturedIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const hasSource = Boolean(settings.tmdbKey) || DEMO;

  useEffect(() => {
    if (!hasSource) return;
    let live = true;
    Promise.all([trending(settings.tmdbKey, "movie", settings.language), trending(settings.tmdbKey, "tv", settings.language)])
      .then(([m, s]) => {
        if (!live) return;
        setMovies(m);
        setSeries(s);
        setError(null);
      })
      .catch((e) => live && setError(e instanceof TmdbError ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, [hasSource, settings.tmdbKey, settings.language]);

  const featured = useMemo(() => {
    const pool: TmdbItem[] = [];
    for (let i = 0; i < 3; i++) {
      if (movies[i]?.backdropPath) pool.push(movies[i]);
      if (series[i]?.backdropPath) pool.push(series[i]);
    }
    return pool;
  }, [movies, series]);

  useEffect(() => {
    if (paused || featured.length < 2) return;
    const t = setInterval(() => setFeaturedIndex((i) => (i + 1) % featured.length), 9000);
    return () => clearInterval(t);
  }, [paused, featured.length]);

  const hero = featured[featuredIndex % Math.max(1, featured.length)];

  useEffect(() => {
    if (hero) setAmbient(imageUrl(hero.backdropPath, "w780"));
  }, [hero, setAmbient]);

  if (!hasSource) return <Welcome />;

  const heroSaved = hero ? !!inWatchlist(hero) : false;
  const today = new Date().toISOString().slice(0, 10);
  const comingUp = library
    .filter((i) => i.mediaType === "tv" && i.nextEpisode && !i.nextEpisode.aired && i.nextEpisode.airDate && i.nextEpisode.airDate >= today)
    .sort((a, b) => a.nextEpisode!.airDate!.localeCompare(b.nextEpisode!.airDate!))
    .slice(0, 20);
  const continuing = library
    .filter((i) => i.mediaType === "tv" && i.status === "watching" && i.nextEpisode?.aired)
    .sort((a, b) => b.lastActivity.localeCompare(a.lastActivity));

  return (
    <div className="screen-inner">
      {error && <div className="banner glass error">{error}</div>}

      <UpdateBanner />

      {new Date().getMonth() === 11 && library.some((i) => i.lastActivity.startsWith(String(new Date().getFullYear()))) && (
        <div className="import-banner glass review-banner">
          <Icon name="stats" size={22} />
          <div>
            <strong>Your {new Date().getFullYear()} in review is ready</strong>
            <span className="muted-small">Hours watched, your streaks, busiest month and favourites of the year.</span>
          </div>
          <button
            className="btn accent"
            onClick={() => {
              setStatsYear(new Date().getFullYear());
              setScreen("stats");
            }}
          >
            See my year
          </button>
        </div>
      )}

      {pendingImport && (
        <div className="import-banner glass">
          <Icon name="library" size={22} />
          <div>
            <strong>Your lists are ready to import</strong>
            <span className="muted-small">
              {pendingImport.items.filter((i) => i.action === "watched").length} watched ·{" "}
              {pendingImport.items.filter((i) => i.action === "watchlist").length} for your watchlist, from {pendingImport.name}
            </span>
          </div>
          <button className="btn accent" onClick={() => openImport(pendingImport)}>
            Review & import
          </button>
        </div>
      )}

      {hero && (
        <section className="hero" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
          {featured.map((f, i) => (
            <img
              key={`${f.mediaType}-${f.tmdbId}`}
              className={`hero-img ${i === featuredIndex % featured.length ? "on" : ""}`}
              src={imageUrl(f.backdropPath, "w1280") ?? ""}
              alt=""
            />
          ))}
          <div className="hero-shade" />
          <LiquidGlass className="hero-card" radius={28} bezel={22} strength={56} blur={3}>
            <span className={`type-chip ${hero.mediaType}`}>{hero.mediaType === "tv" ? "Trending series" : "Trending movie"}</span>
            <h1>{hero.title}</h1>
            <p className="sub">
              {[hero.year, hero.genreIds.map((g) => genres[g]).filter(Boolean).slice(0, 3).join(", "), hero.voteAverage ? `★ ${hero.voteAverage.toFixed(1)}` : null]
                .filter(Boolean)
                .join(" · ")}
            </p>
            <p className="overview">{hero.overview}</p>
            <div className="hero-actions">
              <button className="btn accent" disabled={heroSaved} onClick={() => addToWatchlist(hero)}>
                <Icon name={heroSaved ? "check" : "plus"} size={16} />
                {heroSaved ? "On your watchlist" : "Add to watchlist"}
              </button>
              <button className="btn glass on-art" onClick={() => openTitle(hero)}>
                Details
              </button>
            </div>
          </LiquidGlass>
          <div className="hero-dots glass">
            {featured.map((f, i) => (
              <button
                key={`${f.mediaType}-${f.tmdbId}`}
                aria-label={`Show ${f.title}`}
                className={i === featuredIndex % featured.length ? "on" : ""}
                onClick={() => setFeaturedIndex(i)}
              />
            ))}
          </div>
        </section>
      )}

      {continuing.length > 0 && (
        <PosterRow title="Continue watching">
          {continuing.map((i) => {
            const n = i.nextEpisode!;
            return (
              <PosterCard
                key={i.id}
                title={i.title}
                year={i.year}
                mediaType="tv"
                posterPath={i.posterPath}
                subtitle={`Next ${episodeCode(n.seasonNumber, n.episodeNumber)}${n.name ? ` · ${n.name}` : ""}`}
                progress={libraryProgress(i).progress}
                actions={<NextEpisodeButton item={i} />}
                onClick={() => openTitle(i)}
              />
            );
          })}
        </PosterRow>
      )}

      {comingUp.length > 0 && (
        <PosterRow title="Coming up">
          {comingUp.map((i) => {
            const n = i.nextEpisode!;
            const d = new Date(n.airDate + "T12:00:00");
            return (
              <PosterCard
                key={i.id}
                title={i.title}
                year={i.year}
                mediaType="tv"
                posterPath={i.posterPath}
                subtitle={`${episodeCode(n.seasonNumber, n.episodeNumber)} · ${d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}`}
                onClick={() => openTitle(i)}
              />
            );
          })}
        </PosterRow>
      )}

      <RadarRow />

      {watchlist.length > 0 && (
        <PosterRow title="Up next on your watchlist">
          {watchlist.slice(0, 20).map((w) => (
            <PosterCard
              key={w.id}
              title={w.title}
              year={w.year}
              mediaType={w.mediaType}
              posterPath={w.posterPath}
              subtitle={[w.year, w.runtime ? `${w.runtime} min` : null].filter(Boolean).join(" · ")}
              onHover={() => setAmbient(imageUrl(w.backdropPath, "w780") ?? imageUrl(w.posterPath, "w342"))}
              onClick={() => openTitle(w)}
            />
          ))}
        </PosterRow>
      )}

      <PosterRow title="Trending movies this week">
        {movies.map((m) => (
          <PosterCard key={m.tmdbId} title={m.title} year={m.year} mediaType="movie" posterPath={m.posterPath} actions={<AddButton item={m} />} onClick={() => openTitle(m)} />
        ))}
      </PosterRow>

      <PosterRow title="Trending series this week">
        {series.map((s) => (
          <PosterCard key={s.tmdbId} title={s.title} year={s.year} mediaType="tv" posterPath={s.posterPath} actions={<AddButton item={s} />} onClick={() => openTitle(s)} />
        ))}
      </PosterRow>

      <p className="attribution">Data and images from The Movie Database (TMDB).</p>
    </div>
  );
}
