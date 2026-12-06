import { useMemo, useRef, useState } from "react";
import { LiquidGlass } from "../glass/LiquidGlass";
import { applyRow, importId, markDuplicates, pool, resolveRow, type ImportRow } from "../lib/importer";
import { imageUrl, searchTyped } from "../lib/tmdb";
import type { ImportFile, MediaType, TmdbItem } from "../lib/types";
import { useApp } from "../state/AppContext";
import { Icon } from "./Icon";
import { Segmented } from "./Segmented";

type Phase = "intro" | "resolving" | "review" | "applying" | "done";
type Filter = "attention" | "all" | "watched" | "watchlist";

function Rematch({ row, onPick, onClose }: { row: ImportRow; onPick: (m: TmdbItem) => void; onClose: () => void }) {
  const { settings } = useApp();
  const [q, setQ] = useState(row.item.title);
  const [type, setType] = useState<MediaType>(row.match?.mediaType ?? row.item.type ?? "movie");
  const [results, setResults] = useState<TmdbItem[] | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      setResults((await searchTyped(settings.tmdbKey, q, type, null, settings.language)).slice(0, 8));
    } catch {
      setResults([]);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rematch glass">
      <div className="rematch-bar">
        <input
          className="glass input"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && go()}
          autoFocus
          aria-label="Search TMDB"
        />
        <Segmented
          label="Type"
          value={type}
          onChange={setType}
          options={[
            { value: "movie", label: "Movie" },
            { value: "tv", label: "Series" },
          ]}
        />
        <button className="btn accent" onClick={go} disabled={busy || !q.trim()}>
          <Icon name="search" size={15} /> Search
        </button>
        <button className="glass round small" aria-label="Close" onClick={onClose}>
          <Icon name="x" size={14} />
        </button>
      </div>
      {results && (
        <div className="rematch-results">
          {results.length === 0 && <span className="muted-small">Nothing found. Try another spelling or the other type.</span>}
          {results.map((r) => {
            const t = imageUrl(r.posterPath, "w92");
            return (
              <button key={r.tmdbId} className="rematch-pick" onClick={() => onPick(r)}>
                <span className="thumb">{t ? <img src={t} alt="" /> : <Icon name={r.mediaType === "tv" ? "tv" : "film"} />}</span>
                <span>
                  <strong>{r.title}</strong>
                  <em>{r.year ?? "—"}</em>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function Importer({ source }: { source: ImportFile }) {
  const { settings, updateSetting, library, refreshAll, closeImport, toast } = useApp();
  const [phase, setPhase] = useState<Phase>("intro");
  const [rows, setRows] = useState<ImportRow[]>(() =>
    source.items.map((item, id) => ({ id, item, state: "pending", match: null, include: true })),
  );
  const [done, setDone] = useState(0);
  const [filter, setFilter] = useState<Filter>("attention");
  const [editing, setEditing] = useState<number | null>(null);
  const [summary, setSummary] = useState({ watched: 0, watchlist: 0, failed: [] as string[] });
  const cancelled = useRef(false);

  const counts = useMemo(() => {
    const c = { found: 0, check: 0, missing: 0, error: 0, included: 0, watched: 0, watchlist: 0 };
    for (const r of rows) {
      if (r.state !== "pending") c[r.state]++;
      if (r.include && r.match) {
        c.included++;
        c[r.item.action]++;
      }
    }
    return c;
  }, [rows]);

  const groups = useMemo(() => {
    const g = new Map<string, number>();
    for (const r of rows) g.set(`${r.item.source} → ${r.item.action === "watched" ? "watched" : "watchlist"}`, (g.get(`${r.item.source} → ${r.item.action === "watched" ? "watched" : "watchlist"}`) ?? 0) + 1);
    return [...g.entries()];
  }, [rows]);

  const resolve = async () => {
    if (!settings.tmdbKey && !new URLSearchParams(location.search).has("demo")) {
      toast("Add your TMDB key in Settings first. The importer needs it to find each title.", "error");
      return;
    }
    setPhase("resolving");
    setDone(0);
    const next = [...rows];
    await pool(
      next,
      6,
      async (r, i) => {
        try {
          const { state, match } = await resolveRow(settings.tmdbKey, r.item, settings.language);
          next[i] = { ...r, state, match };
        } catch (e) {
          next[i] = { ...r, state: "error", match: null, error: e instanceof Error ? e.message : String(e) };
        }
        setDone((d) => d + 1);
      },
      () => cancelled.current,
    );
    setRows(markDuplicates(next, library));
    setPhase("review");
  };

  const apply = async () => {
    setPhase("applying");
    setDone(0);
    const chosen = rows.filter((r) => r.include && r.match);
    const result = { watched: 0, watchlist: 0, failed: [] as string[] };
    // Watched first, so the watchlist step can skip anything already seen.
    const ordered = [...chosen.filter((r) => r.item.action === "watched"), ...chosen.filter((r) => r.item.action === "watchlist")];
    await pool(
      ordered,
      4,
      async (r) => {
        try {
          result[await applyRow(settings.tmdbKey, r, settings.language)]++;
        } catch (e) {
          result.failed.push(`${r.match!.title}: ${e instanceof Error ? e.message : String(e)}`);
        }
        setDone((d) => d + 1);
      },
      () => cancelled.current,
    );
    const ids = new Set(settings.importsDone.split(",").filter(Boolean));
    ids.add(importId(source));
    updateSetting("importsDone", [...ids].join(","));
    await refreshAll();
    setSummary(result);
    setPhase("done");
  };

  const shown = rows.filter((r) =>
    filter === "attention"
      ? r.state === "check" || r.state === "missing" || r.state === "error"
      : filter === "all"
        ? true
        : r.item.action === filter,
  );

  const total = phase === "applying" ? rows.filter((r) => r.include && r.match).length : rows.length;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const busy = phase === "resolving" || phase === "applying";

  return (
    <div className="overlay sheet-overlay" onMouseDown={(e) => e.target === e.currentTarget && !busy && closeImport()}>
      <LiquidGlass className="title-sheet importer" radius={34} bezel={24} strength={48} blur={20} tint="strong">
        <div className="sheet-scroll importer-scroll">
          <header className="importer-head">
            <div>
              <span className="label">Import</span>
              <h1>{source.name}</h1>
              <p className="muted-small">{source.items.length} titles · prepared {source.createdAt}</p>
            </div>
            <button
              className="glass round"
              aria-label="Close"
              onClick={() => {
                cancelled.current = true;
                closeImport();
              }}
            >
              <Icon name="x" size={16} />
            </button>
          </header>

          {phase === "intro" && (
            <div className="importer-body">
              <ul className="import-groups">
                {groups.map(([g, n]) => (
                  <li key={g} className="glass">
                    <strong>{n}</strong>
                    <span>{g}</span>
                  </li>
                ))}
              </ul>
              <ol className="steps">
                <li>
                  <b>1</b> Cineverse finds every title on TMDB, by IMDb id when there is one, otherwise by name and year.
                </li>
                <li>
                  <b>2</b> You check the few it isn't sure about and fix any wrong match.
                </li>
                <li>
                  <b>3</b> Watched films go to your library with your rating. Watched series get every aired episode ticked. The rest goes to your watchlist.
                </li>
              </ol>
              <p className="muted-small">Nothing is saved until you press Import on the review screen.</p>
              <div className="importer-actions">
                <button className="btn accent" onClick={resolve}>
                  <Icon name="search" size={16} /> Find {source.items.length} titles on TMDB
                </button>
              </div>
            </div>
          )}

          {busy && (
            <div className="importer-body progress-body">
              <p>
                {phase === "resolving" ? "Finding titles on TMDB…" : "Saving to your library and watchlist…"} {done} / {total}
              </p>
              <span className="import-progress">
                <span style={{ width: `${pct}%` }} />
              </span>
              <p className="muted-small">
                {phase === "applying"
                  ? "This can take a few minutes: each series loads its full episode list so the right episodes get ticked."
                  : "A long list takes a minute or two."}
              </p>
            </div>
          )}

          {phase === "review" && (
            <div className="importer-body">
              <div className="review-chips">
                <span className="chip ok">✓ {counts.found} matched</span>
                <span className="chip warn">? {counts.check} to check</span>
                <span className="chip bad">✕ {counts.missing + counts.error} not found</span>
                <span className="muted-small">
                  Will import {counts.watched} watched · {counts.watchlist} to watchlist
                </span>
              </div>
              <div className="toolbar">
                <Segmented
                  label="Show"
                  value={filter}
                  onChange={setFilter}
                  options={[
                    { value: "attention", label: `Needs a look (${counts.check + counts.missing + counts.error})` },
                    { value: "watched", label: "Watched" },
                    { value: "watchlist", label: "Watchlist" },
                    { value: "all", label: "All" },
                  ]}
                />
              </div>
              <ul className="review-list">
                {shown.length === 0 && <li className="muted-small center">Nothing to check here. Everything matched.</li>}
                {shown.map((r) => {
                  const thumb = imageUrl(r.match?.posterPath, "w92");
                  return (
                    <li key={r.id} className={`review-row rs-${r.state} ${r.include ? "" : "off"}`}>
                      <div className="review-main">
                        <button
                          className={`check ${r.include ? "on" : ""}`}
                          disabled={!r.match}
                          aria-label={r.include ? "Don't import" : "Import"}
                          onClick={() => setRows((rs) => rs.map((x) => (x.id === r.id ? { ...x, include: !x.include } : x)))}
                        >
                          <Icon name="check" size={14} />
                        </button>
                        <span className="review-src">
                          <strong>{r.item.originalTitle ?? r.item.title}</strong>
                          <em>
                            {r.item.source} · {r.item.action === "watched" ? "watched" : "watchlist"}
                            {r.item.rating ? ` · ★ ${r.item.rating}` : ""}
                          </em>
                        </span>
                        <span className="review-arrow">→</span>
                        {r.match ? (
                          <span className="review-match">
                            <span className="thumb">{thumb ? <img src={thumb} alt="" loading="lazy" /> : <Icon name={r.match.mediaType === "tv" ? "tv" : "film"} />}</span>
                            <span>
                              <strong>{r.match.title}</strong>
                              <em>
                                {r.match.mediaType === "tv" ? "Series" : "Movie"} · {r.match.year ?? "—"}
                                {r.state === "check" ? " · please check" : ""}
                                {r.skipReason ? ` · ${r.skipReason}` : ""}
                              </em>
                            </span>
                          </span>
                        ) : (
                          <span className="review-match none">{r.state === "error" ? r.error : "Not found on TMDB"}</span>
                        )}
                        <button className="btn glass small-btn" onClick={() => setEditing(editing === r.id ? null : r.id)}>
                          Change
                        </button>
                      </div>
                      {editing === r.id && (
                        <Rematch
                          row={r}
                          onClose={() => setEditing(null)}
                          onPick={(m) => {
                            setRows((rs) => rs.map((x) => (x.id === r.id ? { ...x, match: m, state: "found", include: true, skipReason: undefined } : x)));
                            setEditing(null);
                          }}
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
              <div className="importer-actions sticky">
                <button className="btn glass" onClick={closeImport}>
                  Cancel
                </button>
                <button className="btn accent" onClick={apply} disabled={counts.included === 0}>
                  <Icon name="check" size={16} /> Import {counts.included} titles
                </button>
              </div>
            </div>
          )}

          {phase === "done" && (
            <div className="importer-body">
              <div className="up-next glass done">
                <span className="label">Import finished</span>
                <strong>
                  {summary.watched} added to your library · {summary.watchlist} added to your watchlist
                </strong>
                {summary.failed.length > 0 && <span className="muted-small">{summary.failed.length} could not be saved (listed below).</span>}
              </div>
              {summary.failed.length > 0 && (
                <ul className="failed-list">
                  {summary.failed.map((f) => (
                    <li key={f} className="muted-small">
                      {f}
                    </li>
                  ))}
                </ul>
              )}
              <div className="importer-actions">
                <button className="btn accent" onClick={closeImport}>
                  Done
                </button>
              </div>
            </div>
          )}
        </div>
      </LiquidGlass>
    </div>
  );
}
