import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type TransitionEvent } from "react";
import { LiquidGlass } from "../glass/LiquidGlass";
import { filterCandidates, pickNext, type PickFilters } from "../lib/picker";
import { backend } from "../lib/backend";
import { imageUrl } from "../lib/tmdb";
import type { WatchItem } from "../lib/types";
import { useApp } from "../state/AppContext";
import { Icon } from "./Icon";
import { Segmented } from "./Segmented";

const TILE = 138;
const GAP = 14;
const STEP = TILE + GAP;
const WIN_INDEX = 32;

function shuffle<T>(a: T[]): T[] {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

function buildReel(pool: WatchItem[], winner: WatchItem): WatchItem[] {
  const reel: WatchItem[] = [];
  while (reel.length < WIN_INDEX + 6) reel.push(...shuffle(pool));
  reel.length = WIN_INDEX + 6;
  reel[WIN_INDEX] = winner;
  return reel;
}

export function PickForMe() {
  const { watchlist, settings, updateSetting, setPickOpen, recordPick, setScreen, setSearchOpen, toast, setAmbient, openTitle, lists, pickListId, setPickListId } =
    useApp();
  // Source: the watchlist, or the titles on a custom list you haven't finished.
  const [listPool, setListPool] = useState<WatchItem[] | null>(null);
  useEffect(() => {
    if (pickListId == null) return setListPool(null);
    let live = true;
    backend.listItems(pickListId).then(
      (items) =>
        live &&
        setListPool(
          items
            .filter((i) => i.status !== "completed" && i.status !== "dropped")
            .map((i) => ({ ...i, id: i.titleId, priority: false, addedAt: "", lastSkippedAt: null })),
        ),
      (e) => toast(e instanceof Error ? e.message : String(e), "error"),
    );
    return () => {
      live = false;
    };
  }, [pickListId, toast]);
  // Next time, Pick for me opens on the watchlist again.
  useEffect(() => () => setPickListId(null), [setPickListId]);
  const source = pickListId == null ? watchlist : (listPool ?? []);
  const sourceName = pickListId == null ? "watchlist" : `list “${lists.find((l) => l.id === pickListId)?.name ?? ""}”`;
  const [filters, setFilters] = useState<PickFilters>({ type: "any", maxRuntime: null, genre: null });
  const [excluded, setExcluded] = useState<Set<number>>(new Set());
  const [phase, setPhase] = useState<"idle" | "spinning" | "done">("idle");
  const [reel, setReel] = useState<WatchItem[]>([]);
  const [winner, setWinner] = useState<WatchItem | null>(null);
  const [offset, setOffset] = useState(0);
  const [animate, setAnimate] = useState(false);
  const [width, setWidth] = useState(0);
  const viewport = useRef<HTMLDivElement>(null);
  const pendingSpin = useRef(false);
  const spinRef = useRef<() => void>(() => undefined);
  const reduceMotion = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);

  const pool = useMemo(() => filterCandidates(source, filters, excluded), [source, filters, excluded]);
  const genres = useMemo(() => [...new Set(source.flatMap((w) => w.genres))].sort(), [source]);
  const centerOn = useCallback((i: number) => width / 2 - (i * STEP + TILE / 2), [width]);

  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Idle reel: a shuffled preview of the current candidates.
  useEffect(() => {
    if (phase === "spinning") return;
    if (phase === "done" && winner && pool.some((p) => p.id === winner.id)) return;
    const preview = pool.length ? shuffle(pool) : [];
    const filled: WatchItem[] = [];
    while (preview.length && filled.length < 14) filled.push(...preview);
    setReel(filled.slice(0, 14));
    setAnimate(false);
    setPhase("idle");
    setWinner(null);
    if (pendingSpin.current && pool.length) {
      pendingSpin.current = false;
      requestAnimationFrame(() => spinRef.current());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pool]);

  useEffect(() => {
    if (phase === "idle") setOffset(centerOn(Math.min(3, Math.max(0, reel.length - 1))));
    if (phase === "done" && winner) setOffset(centerOn(WIN_INDEX));
  }, [width, phase, reel.length, centerOn, winner]);

  const spin = useCallback(() => {
    const choice = pickNext(pool, settings.pickMode, settings.cooldownDays);
    if (!choice) return;
    const next = buildReel(pool, choice);
    setWinner(choice);
    setReel(next);
    setAnimate(false);
    setOffset(centerOn(2));
    setPhase("spinning");
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        setAnimate(true);
        setOffset(centerOn(WIN_INDEX) + (Math.random() - 0.5) * TILE * 0.5);
      }),
    );
  }, [pool, settings.pickMode, settings.cooldownDays, centerOn]);

  spinRef.current = spin;

  const onSettle = (e: TransitionEvent) => {
    if (e.target !== e.currentTarget || phase !== "spinning" || !winner) return;
    // Final nudge so the winner sits exactly under the lens.
    setOffset(centerOn(WIN_INDEX));
    setPhase("done");
    const backdrop = imageUrl(winner.backdropPath, "w1280") ?? imageUrl(winner.posterPath, "w500");
    if (backdrop) setAmbient(backdrop);
  };

  const reroll = async () => {
    if (!winner) return;
    pendingSpin.current = true;
    await recordPick(winner.id, "skipped");
    setExcluded((s) => new Set(s).add(winner.id));
  };

  const accept = async () => {
    if (!winner) return;
    await recordPick(winner.id, "accepted");
    toast(`Tonight: “${winner.title}”. Enjoy!`);
    setPickOpen(false);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Space" && phase !== "spinning" && pool.length) {
        e.preventDefault();
        spin();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, pool.length, spin]);

  const duration = reduceMotion ? 900 : 4600;
  const empty = source.length === 0 && (pickListId == null || listPool !== null);

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && phase !== "spinning" && setPickOpen(false)}>
      <LiquidGlass className="pick-modal" radius={34} bezel={24} strength={54} blur={18} tint="strong">
        <header className="pick-head">
          <div>
            <h2>What should I watch next?</h2>
            <p>
              {empty
                ? pickListId == null
                  ? "Your watchlist is empty."
                  : `Nothing left to watch on the ${sourceName}.`
                : `${pool.length} of ${source.length} titles from your ${sourceName} match · ${settings.pickMode === "fair" ? (pickListId == null ? "Fair mode: older and starred titles weigh more" : "Fair mode: titles you re-rolled sit out") : "Pure random: equal chances"}`}
            </p>
          </div>
          <button className="glass round" aria-label="Close" onClick={() => setPickOpen(false)} disabled={phase === "spinning"}>
            <Icon name="x" size={16} />
          </button>
        </header>

        {lists.length > 0 && (
          <div className="pick-source">
            <label>
              <span className="label">Pick from</span>
              <select
                className="glass select"
                value={pickListId ?? ""}
                disabled={phase === "spinning"}
                onChange={(e) => {
                  setExcluded(new Set());
                  setPickListId(e.target.value ? Number(e.target.value) : null);
                }}
              >
                <option value="">Watchlist</option>
                {lists.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        {empty && pickListId != null ? (
          <div className="pick-empty">
            <Icon name="check" size={34} />
            <p>You've seen everything on this list, or it's empty. Pick another source above.</p>
          </div>
        ) : empty ? (
          <div className="pick-empty">
            <Icon name="bookmark" size={34} />
            <p>Add a few movies or series to your watchlist, then let Cineverse choose.</p>
            <button
              className="btn accent"
              onClick={() => {
                setPickOpen(false);
                setSearchOpen(true);
              }}
            >
              <Icon name="search" size={16} /> Find something to add
            </button>
          </div>
        ) : (
          <>
            <div className="pick-filters">
              <Segmented
                label="Type"
                value={filters.type}
                onChange={(type) => setFilters((f) => ({ ...f, type }))}
                options={[
                  { value: "any", label: "Anything" },
                  { value: "movie", label: "Movies" },
                  { value: "tv", label: "Series" },
                ]}
              />
              <Segmented
                label="Maximum runtime"
                value={filters.maxRuntime}
                onChange={(maxRuntime) => setFilters((f) => ({ ...f, maxRuntime }))}
                options={[
                  { value: null, label: "Any length" },
                  { value: 30, label: "≤ 30 min" },
                  { value: 90, label: "≤ 90" },
                  { value: 120, label: "≤ 2 h" },
                ]}
              />
              <select
                className="glass select"
                value={filters.genre ?? ""}
                onChange={(e) => setFilters((f) => ({ ...f, genre: e.target.value || null }))}
                aria-label="Genre"
              >
                <option value="">All genres</option>
                {genres.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
              <Segmented
                label="Mode"
                value={settings.pickMode}
                onChange={(m) => updateSetting("pickMode", m)}
                options={[
                  { value: "fair", label: "Fair" },
                  { value: "pure", label: "Pure" },
                ]}
              />
            </div>

            <div className="reel-viewport" ref={viewport}>
              <div
                className="reel-strip"
                style={{
                  transform: `translateX(${offset}px)`,
                  transition: animate ? `transform ${phase === "spinning" ? duration : 450}ms cubic-bezier(.08,.82,.16,1)` : "none",
                }}
                onTransitionEnd={onSettle}
              >
                {reel.map((item, i) => {
                  const src = imageUrl(item.posterPath, "w185");
                  const isWinner = phase === "done" && i === WIN_INDEX;
                  return (
                    <div key={`${item.id}-${i}`} className={`reel-tile ${isWinner ? "winner" : ""}`} style={{ width: TILE }}>
                      {src ? <img src={src} alt="" draggable={false} /> : <div className="poster-fallback"><Icon name="film" /></div>}
                    </div>
                  );
                })}
              </div>
              <div className="reel-fade left" />
              <div className="reel-fade right" />
              <LiquidGlass className="reel-lens" radius={22} bezel={22} strength={64} blur={0} tint="clear" style={{ width: TILE + 26 }} />
              {pool.length === 0 && <div className="reel-empty">Nothing matches these filters. Loosen one to continue.</div>}
            </div>

            <div className={`pick-result ${phase === "done" ? "show" : ""}`}>
              {phase === "done" && winner ? (
                <>
                  <div className="pick-meta">
                    <span className={`type-chip ${winner.mediaType}`}>{winner.mediaType === "tv" ? "Series" : "Movie"}</span>
                    <h3>{winner.title}</h3>
                    <p className="sub">
                      {[winner.year, winner.runtime ? `${winner.runtime} min${winner.mediaType === "tv" ? " / episode" : ""}` : null, winner.genres.slice(0, 3).join(", ")]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {winner.overview && <p className="overview">{winner.overview}</p>}
                  </div>
                  <div className="pick-actions">
                    <button className="btn glass" onClick={() => openTitle(winner)}>
                      Details
                    </button>
                    <button className="btn glass" onClick={reroll}>
                      <Icon name="refresh" size={16} /> Re-roll
                    </button>
                    <button className="btn accent" onClick={accept}>
                      <Icon name="play" size={16} filled /> Watch tonight
                    </button>
                  </div>
                </>
              ) : (
                <div className="pick-cta">
                  <LiquidGlass
                    as="button"
                    type="button"
                    className="spin-button"
                    radius={28}
                    tint="accent"
                    interactive
                    disabled={phase === "spinning" || pool.length === 0}
                    onClick={spin}
                  >
                    <Icon name="dice" size={22} />
                    {phase === "spinning" ? "Spinning…" : "Spin"}
                  </LiquidGlass>
                  <span className="hint">or press Space</span>
                </div>
              )}
            </div>
            {excluded.size > 0 && (
              <p className="pick-footnote">
                Skipped this session: {excluded.size}.{" "}
                <button className="link" onClick={() => setExcluded(new Set())}>
                  Bring them back
                </button>
              </p>
            )}
          </>
        )}
        {empty && (
          <p className="pick-footnote">
            Tip: star titles in{" "}
            <button
              className="link"
              onClick={() => {
                setPickOpen(false);
                setScreen("watchlist");
              }}
            >
              Watchlist
            </button>{" "}
            to make them twice as likely in Fair mode.
          </p>
        )}
      </LiquidGlass>
    </div>
  );
}
