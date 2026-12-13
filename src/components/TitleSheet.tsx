import { useCallback, useEffect, useMemo, useState } from "react";
import { LiquidGlass } from "../glass/LiquidGlass";
import { backend } from "../lib/backend";
import { openExternal } from "../lib/open";
import { regionName } from "../lib/regions";
import { details as fetchDetails, imageUrl, seasonsWithEpisodes, TmdbError, toInput } from "../lib/tmdb";
import {
  episodeCode,
  STATUS_LABEL,
  type SeasonRow,
  type Status,
  type TitleDetails,
  type TitleInput,
  type TitleRef,
  type TitleState,
  type WatchProviders,
} from "../lib/types";
import { useApp } from "../state/AppContext";
import { Icon } from "./Icon";
import { PosterCard } from "./PosterCard";
import { StarRating } from "./StarRating";
import { ListsSection, ManageSection } from "./TitleManage";

const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export function formatDate(iso: string | null | undefined, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }) {
  if (!iso) return "";
  const d = new Date(iso.length === 10 ? iso + "T12:00:00" : iso.replace(" ", "T") + "Z");
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, opts);
}

function refInput(r: TitleRef): TitleInput {
  return {
    tmdbId: r.tmdbId,
    mediaType: r.mediaType,
    title: r.title,
    year: r.year,
    runtime: null,
    genres: [],
    posterPath: r.posterPath,
    backdropPath: r.backdropPath,
    overview: r.overview ?? null,
  };
}

function WhereToWatch({ providers, region }: { providers: WatchProviders | null; region: string }) {
  const groups = providers
    ? ([
        ["Stream", providers.stream],
        ["Free", providers.free],
        ["With ads", providers.ads],
        ["Rent", providers.rent],
        ["Buy", providers.buy],
      ] as const).filter(([, list]) => list.length > 0)
    : [];
  return (
    <section className="sheet-section">
      <div className="section-head">
        <h2>Where to watch</h2>
        <span className="muted-small">{regionName(region)}</span>
      </div>
      {groups.length === 0 ? (
        <p className="muted-small">Not available to stream, rent or buy in {regionName(region)} right now.</p>
      ) : (
        <div className="providers">
          {groups.map(([label, list]) => (
            <div key={label} className="provider-group">
              <span className="label">{label}</span>
              <div className="provider-logos">
                {list.map((p) => {
                  const logo = imageUrl(p.logoPath, "w92");
                  return (
                    <button
                      key={p.id}
                      className="provider"
                      title={`${p.name}: open on JustWatch`}
                      onClick={() => providers?.link && openExternal(providers.link)}
                    >
                      {logo ? <img src={logo} alt={p.name} /> : <span>{p.name.slice(0, 2)}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="justwatch">Availability by JustWatch</p>
    </section>
  );
}

function LogForm({ onSave, onCancel }: { onSave: (date: string, rating: number | null, note: string) => void; onCancel: () => void }) {
  const [date, setDate] = useState(todayLocal());
  const [rating, setRating] = useState<number | null>(null);
  const [note, setNote] = useState("");
  return (
    <div className="log-form glass">
      <div className="log-row">
        <label>
          <span>Watched on</span>
          <input type="date" className="glass input" value={date} max={todayLocal()} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label>
          <span>Rating</span>
          <StarRating value={rating} onChange={setRating} />
        </label>
      </div>
      <textarea className="glass input note" placeholder="A few words about it (optional)" value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
      <div className="log-actions">
        <button className="btn glass" onClick={onCancel}>
          Cancel
        </button>
        <button className="btn accent" disabled={!date} onClick={() => onSave(date, rating, note)}>
          <Icon name="check" size={16} /> Save to diary
        </button>
      </div>
    </div>
  );
}

function Season({
  season,
  open,
  onToggleOpen,
  onEpisode,
  onSeason,
  onUpTo,
}: {
  season: SeasonRow;
  open: boolean;
  onToggleOpen: () => void;
  onEpisode: (episode: number, watched: boolean) => void;
  onSeason: (watched: boolean) => void;
  onUpTo: (episode: number) => void;
}) {
  const aired = season.episodes.filter((e) => e.aired).length;
  const watched = season.episodes.filter((e) => e.watchCount > 0).length;
  const done = aired > 0 && watched >= aired;
  const pct = aired ? Math.round((watched / aired) * 100) : 0;
  return (
    <div className={`season glass ${open ? "open" : ""}`}>
      <div className="season-head">
        <button className="season-title" onClick={onToggleOpen} aria-expanded={open}>
          <span className="chev">›</span>
          <strong>{season.seasonNumber === 0 ? "Specials" : season.name || `Season ${season.seasonNumber}`}</strong>
          <span className="muted-small">
            {season.episodes.length || season.episodeCount || 0} episodes{season.airDate ? ` · ${season.airDate.slice(0, 4)}` : ""}
          </span>
        </button>
        <div className="season-progress" title={`${watched} of ${aired} aired episodes watched`}>
          <span className="bar">
            <span style={{ width: `${pct}%` }} />
          </span>
          <span className="count">
            {watched}/{aired}
          </span>
        </div>
        <button
          className={`check ${done ? "on" : ""}`}
          disabled={aired === 0}
          aria-label={done ? "Mark season unwatched" : "Mark all aired episodes watched"}
          title={done ? "Mark season unwatched" : "Mark season watched"}
          onClick={() => onSeason(!done)}
        >
          <Icon name="check" size={15} />
        </button>
      </div>
      {open && (
        <ol className="episodes">
          {season.episodes.length === 0 && <li className="muted-small">Episode list not loaded yet.</li>}
          {season.episodes.map((e) => (
            <li key={e.episodeNumber} className={`${e.watchCount ? "seen" : ""} ${e.aired ? "" : "future"}`}>
              <button
                className={`check ${e.watchCount ? "on" : ""}`}
                disabled={!e.aired && !e.watchCount}
                aria-label={`${e.watchCount ? "Unmark" : "Mark"} episode ${e.episodeNumber}`}
                onClick={() => onEpisode(e.episodeNumber, !e.watchCount)}
              >
                <Icon name="check" size={14} />
              </button>
              <span className="ep-num">E{e.episodeNumber}</span>
              <span className="ep-name">{e.name || `Episode ${e.episodeNumber}`}</span>
              <span className="ep-meta">
                {e.aired ? formatDate(e.airDate) : e.airDate ? `Airs ${formatDate(e.airDate)}` : "Date to be announced"}
                {e.runtime ? ` · ${e.runtime} min` : ""}
              </span>
              {e.aired && season.seasonNumber > 0 && (
                <button className="link up-to" onClick={() => onUpTo(e.episodeNumber)} title="Mark every episode up to this one as seen earlier (they won't be added to your diary)">
                  Up to here
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export function TitleSheet({ titleRef }: { titleRef: TitleRef }) {
  const { settings, closeTitle, refreshAll, toast, setAmbient, openTitle } = useApp();
  const [info, setInfo] = useState<TitleDetails | null>(null);
  const [state, setState] = useState<TitleState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [openSeason, setOpenSeason] = useState<number | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  const [notes, setNotes] = useState("");
  const isTv = titleRef.mediaType === "tv";

  useEffect(() => {
    let live = true;
    (async () => {
      let d: TitleDetails | null = null;
      try {
        d = await fetchDetails(settings.tmdbKey, titleRef, settings.language, settings.region);
        if (live) setInfo(d);
      } catch (e) {
        if (live) setError(e instanceof TmdbError ? e.message : String(e));
      }
      try {
        const st = await backend.titleOpen(d ? toInput(d) : refInput(titleRef));
        if (!live) return;
        setState(st);
        if (d?.people.length) backend.peopleSync(st.titleId, d.people).catch(() => undefined);
        setNotes(st.entry?.notes ?? "");
        if (d && isTv && d.seasons.length) {
          setSyncing(true);
          const seasons = await seasonsWithEpisodes(settings.tmdbKey, d.tmdbId, d.seasons.map((s) => s.seasonNumber), settings.language);
          const synced = await backend.seriesSync(st.titleId, seasons);
          if (!live) return;
          setState(synced);
          setOpenSeason(synced.nextEpisode?.seasonNumber ?? synced.seasons.find((s) => s.seasonNumber > 0)?.seasonNumber ?? null);
        } else if (isTv) {
          setOpenSeason(st.nextEpisode?.seasonNumber ?? st.seasons.find((s) => s.seasonNumber > 0)?.seasonNumber ?? null);
        }
      } catch (e) {
        if (live) toast(e instanceof Error ? e.message : String(e), "error");
      } finally {
        if (live) setSyncing(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [titleRef, settings.tmdbKey, settings.language, settings.region, isTv, toast]);

  useEffect(() => {
    const art = imageUrl(info?.backdropPath ?? titleRef.backdropPath, "w780");
    if (art) setAmbient(art);
  }, [info, titleRef, setAmbient]);

  const apply = useCallback(
    async (op: Promise<TitleState | null>, message?: string) => {
      try {
        const next = await op;
        if (next) setState(next);
        await refreshAll();
        if (message) toast(message);
      } catch (e) {
        toast(e instanceof Error ? e.message : String(e), "error");
      }
    },
    [refreshAll, toast],
  );

  const entry = state?.entry ?? null;
  const status: Status = entry?.status ?? "planned";
  const title = info?.title ?? titleRef.title;
  const poster = imageUrl(info?.posterPath ?? titleRef.posterPath, "w342");
  const backdrop = imageUrl(info?.backdropPath ?? titleRef.backdropPath, "w1280");
  const input = info ? toInput(info) : refInput(titleRef);

  const save = (next: { status?: Status; rating?: number | null; notes?: string }) => {
    if (!state) return;
    const rating = next.rating !== undefined ? next.rating : entry?.rating ?? null;
    let st = next.status ?? status;
    // Rating a movie you haven't logged yet counts as having seen it.
    if (next.rating && !isTv && st === "planned") st = "completed";
    apply(backend.entrySave(state.titleId, st, rating, next.notes !== undefined ? next.notes : entry?.notes ?? null));
  };

  const toggleWatchlist = async () => {
    if (!state) return;
    if (entry?.onWatchlist) {
      await apply(backend.watchlistRemove(state.titleId).then(() => backend.titleState(state.titleId)), `Removed “${title}” from your watchlist`);
    } else {
      await apply(backend.watchlistAdd(input).then(() => backend.titleState(state.titleId)), `Added “${title}” to your watchlist`);
    }
  };

  const meta = useMemo(
    () =>
      [
        info?.year ?? titleRef.year,
        info?.runtime ? (isTv ? `${info.runtime} min episodes` : `${Math.floor(info.runtime / 60)} h ${info.runtime % 60} min`) : null,
        info?.genres.slice(0, 3).join(", "),
        info?.voteAverage ? `TMDB ★ ${info.voteAverage.toFixed(1)}` : null,
      ].filter(Boolean),
    [info, titleRef.year, isTv],
  );

  const next = state?.nextEpisode;
  const progressPct = state && state.airedEpisodes ? Math.round((state.watchedEpisodes / state.airedEpisodes) * 100) : 0;

  return (
    <div className="overlay sheet-overlay" onMouseDown={(e) => e.target === e.currentTarget && closeTitle()}>
      <LiquidGlass className="title-sheet" radius={34} bezel={24} strength={48} blur={20} tint="strong">
        <div className="sheet-scroll">
          <header className="sheet-hero">
            {backdrop && <img className="sheet-backdrop" src={backdrop} alt="" />}
            <div className="sheet-hero-shade" />
            <button className="glass round sheet-close" aria-label="Close" onClick={closeTitle}>
              <Icon name="x" size={16} />
            </button>
            <div className="sheet-headline">
              <div className="sheet-poster">{poster ? <img src={poster} alt="" /> : <Icon name={isTv ? "tv" : "film"} size={40} />}</div>
              <div className="sheet-titles">
                <span className={`type-chip ${titleRef.mediaType}`}>
                  {isTv ? "Series" : "Movie"}
                  {info?.showStatus ? ` · ${info.showStatus}` : ""}
                </span>
                <h1>{title}</h1>
                <p className="sub">{meta.join(" · ")}</p>
                {info?.tagline && <p className="tagline">“{info.tagline}”</p>}
                {info?.makers.length ? (
                  <p className="makers">
                    {isTv ? "Created by" : "Directed by"} {info.makers.slice(0, 3).join(", ")}
                  </p>
                ) : null}
              </div>
            </div>
          </header>

          {error && <div className="banner glass error sheet-banner">{error} Showing what's saved locally.</div>}

          <div className="sheet-actions">
            {info?.trailer && (
              <button
                className="btn glass"
                title={info.trailer.name}
                onClick={() => openExternal(`https://www.youtube.com/watch?v=${info.trailer!.key}`)}
              >
                <Icon name="play" size={15} filled /> Trailer
              </button>
            )}
            <button className="btn glass" onClick={toggleWatchlist} disabled={!state}>
              <Icon name={entry?.onWatchlist ? "check" : "bookmark"} size={16} />
              {entry?.onWatchlist ? "On watchlist" : "Watchlist"}
            </button>
            {!isTv && (
              <button className="btn accent" onClick={() => setLogOpen((o) => !o)} disabled={!state}>
                <Icon name="eye" size={16} />
                {state?.log.length ? `Watched ×${state.log.length} · Log again` : "Mark watched"}
              </button>
            )}
            {isTv && next && next.aired && (
              <button
                className="btn accent"
                onClick={() =>
                  state &&
                  apply(
                    backend.episodeSetWatched(state.titleId, next.seasonNumber, next.episodeNumber, true),
                    `Watched ${episodeCode(next.seasonNumber, next.episodeNumber)}`,
                  )
                }
              >
                <Icon name="check" size={16} /> Watched {episodeCode(next.seasonNumber, next.episodeNumber)}
              </button>
            )}
            <select
              className="glass select status-select"
              value={status}
              disabled={!state}
              onChange={(e) => save({ status: e.target.value as Status })}
              aria-label="Status"
            >
              {(Object.keys(STATUS_LABEL) as Status[]).map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </select>
            <div className="sheet-rating">
              <span className="label">Your rating</span>
              <StarRating value={entry?.rating ?? null} onChange={(r) => save({ rating: r })} />
            </div>
          </div>

          {logOpen && state && (
            <LogForm
              onCancel={() => setLogOpen(false)}
              onSave={(date, rating, note) => {
                setLogOpen(false);
                apply(backend.movieLogWatch(state.titleId, date, rating, note || null), `Logged “${title}” in your diary`);
              }}
            />
          )}

          <div className="sheet-body">
            <div className="sheet-main">
              {(info?.overview || titleRef.overview) && <p className="sheet-overview">{info?.overview || titleRef.overview}</p>}

              {isTv && state && (
                <section className="sheet-section">
                  <div className="section-head">
                    <h2>Episodes</h2>
                    {syncing ? (
                      <span className="muted-small sync">
                        <span className="spinner" /> Updating from TMDB…
                      </span>
                    ) : (
                      <span className="muted-small">
                        {state.watchedEpisodes} of {state.airedEpisodes} aired episodes · {progressPct}%
                      </span>
                    )}
                  </div>
                  {next && (
                    <div className="up-next glass">
                      <span className="label">{next.aired ? "Up next" : "Next episode"}</span>
                      <strong>
                        {episodeCode(next.seasonNumber, next.episodeNumber)} · {next.name || `Episode ${next.episodeNumber}`}
                      </strong>
                      <span className="muted-small">
                        {next.aired ? `Aired ${formatDate(next.airDate)}` : next.airDate ? `Airs ${formatDate(next.airDate)}` : "Date to be announced"}
                      </span>
                    </div>
                  )}
                  {!next && state.watchedEpisodes > 0 && (
                    <div className="up-next glass done">
                      <span className="label">All caught up</span>
                      <strong>You've seen every episode so far.</strong>
                    </div>
                  )}
                  <div className="seasons">
                    {state.seasons.map((s) => (
                      <Season
                        key={s.seasonNumber}
                        season={s}
                        open={openSeason === s.seasonNumber}
                        onToggleOpen={() => setOpenSeason((o) => (o === s.seasonNumber ? null : s.seasonNumber))}
                        onEpisode={(ep, w) => apply(backend.episodeSetWatched(state.titleId, s.seasonNumber, ep, w))}
                        onSeason={(w) =>
                          apply(
                            backend.seasonSetWatched(state.titleId, s.seasonNumber, w),
                            w ? `Marked ${s.name || `season ${s.seasonNumber}`} watched` : undefined,
                          )
                        }
                        onUpTo={(ep) =>
                          apply(
                            backend.episodesMarkUpTo(state.titleId, s.seasonNumber, ep),
                            `Marked everything up to ${episodeCode(s.seasonNumber, ep)} watched`,
                          )
                        }
                      />
                    ))}
                    {state.seasons.length === 0 && !syncing && <p className="muted-small">No season information yet.</p>}
                  </div>
                </section>
              )}

              {!isTv && state && state.log.length > 0 && (
                <section className="sheet-section">
                  <div className="section-head">
                    <h2>Your viewings</h2>
                  </div>
                  <ul className="viewings">
                    {state.log.map((l) => (
                      <li key={l.id} className="glass">
                        <span className="date">{formatDate(l.watchedOn)}</span>
                        {l.rating ? <StarRating value={l.rating} readOnly size={14} /> : <span className="muted-small">No rating</span>}
                        {l.isRewatch && <span className="chip">Rewatch</span>}
                        <span className="note">{l.note}</span>
                        <button
                          className="glass round small"
                          title="Delete this viewing"
                          aria-label="Delete this viewing"
                          onClick={() => apply(backend.logDelete(l.id), "Removed from your diary")}
                        >
                          <Icon name="x" size={14} />
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {info && info.recommendations.length > 0 && (
                <section className="sheet-section">
                  <div className="section-head">
                    <h2>More like this</h2>
                  </div>
                  <div className="similar-row">
                    {info.recommendations.map((r) => (
                      <PosterCard
                        key={`${r.mediaType}-${r.tmdbId}`}
                        title={r.title}
                        year={r.year}
                        mediaType={r.mediaType}
                        posterPath={r.posterPath}
                        onClick={() => openTitle(r)}
                      />
                    ))}
                  </div>
                </section>
              )}
            </div>

            <aside className="sheet-side">
              {info && <WhereToWatch providers={info.providers} region={settings.region} />}
              <section className="sheet-section">
                <div className="section-head">
                  <h2>Your notes</h2>
                </div>
                <textarea
                  className="glass input notes"
                  rows={4}
                  placeholder="Thoughts, who recommended it, where to stream it…"
                  value={notes}
                  disabled={!state}
                  onChange={(e) => setNotes(e.target.value)}
                  onBlur={() => notes !== (entry?.notes ?? "") && save({ notes })}
                />
              </section>
              <ListsSection titleId={state?.titleId ?? null} input={input} />
              {info && info.cast.length > 0 && (
                <section className="sheet-section">
                  <div className="section-head">
                    <h2>Cast</h2>
                  </div>
                  <ul className="cast">
                    {info.cast.slice(0, 8).map((c) => {
                      const photo = imageUrl(c.profilePath, "w185");
                      return (
                        <li key={c.name + c.character}>
                          <span className="avatar">{photo ? <img src={photo} alt="" loading="lazy" /> : c.name.slice(0, 1)}</span>
                          <span>
                            <strong>{c.name}</strong>
                            <em>{c.character}</em>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}
              <ManageSection state={state} title={title} input={input} />
            </aside>
          </div>
        </div>
      </LiquidGlass>
    </div>
  );
}
