import { useEffect, useRef, useState } from "react";
import { backend } from "../lib/backend";
import { DEMO } from "../lib/demo";
import { details as fetchDetails, imageUrl, search, seasonsWithEpisodes, toInput } from "../lib/tmdb";
import type { TitleInput, TitleState, TmdbItem } from "../lib/types";
import { useApp } from "../state/AppContext";
import { Icon } from "./Icon";

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** "Your lists" in the title sheet: tick the lists this title belongs to, or make a new one. */
export function ListsSection({ titleId, input }: { titleId: number | null; input: TitleInput }) {
  const { lists, refreshLists, toast } = useApp();
  const [member, setMember] = useState<Set<number>>(new Set());
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (titleId == null) return;
    backend.titleLists(titleId).then((ids) => setMember(new Set(ids)), () => undefined);
  }, [titleId, lists]);

  const toggle = async (listId: number, listName: string) => {
    if (titleId == null || busy) return;
    setBusy(true);
    try {
      if (member.has(listId)) {
        await backend.listRemoveItem(listId, titleId);
        toast(`Removed from “${listName}”`);
      } else {
        await backend.listAdd(listId, input);
        toast(`Added to “${listName}”`);
      }
      await refreshLists();
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  };

  const create = async () => {
    if (titleId == null || !name.trim()) return;
    setBusy(true);
    try {
      const id = await backend.listCreate(name);
      await backend.listAdd(id, input);
      toast(`Made the list “${name.trim()}” and added this title`);
      setName("");
      setCreating(false);
      await refreshLists();
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="sheet-section">
      <div className="section-head">
        <h2>Your lists</h2>
      </div>
      <div className="list-chips">
        {lists.map((l) => (
          <button
            key={l.id}
            className={`chip-toggle ${member.has(l.id) ? "on" : ""}`}
            aria-pressed={member.has(l.id)}
            disabled={titleId == null || busy}
            onClick={() => toggle(l.id, l.name)}
          >
            {member.has(l.id) && <Icon name="check" size={13} />}
            {l.name}
          </button>
        ))}
        {!creating && (
          <button className="chip-toggle add" disabled={titleId == null} onClick={() => setCreating(true)}>
            <Icon name="plus" size={13} /> New list
          </button>
        )}
      </div>
      {creating && (
        <form
          className="new-list"
          onSubmit={(e) => {
            e.preventDefault();
            create();
          }}
        >
          <input
            className="glass input"
            autoFocus
            maxLength={60}
            placeholder="List name, e.g. Halloween"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), setCreating(false))}
          />
          <button className="btn accent" disabled={!name.trim() || busy}>
            Create
          </button>
        </form>
      )}
      {lists.length === 0 && !creating && <p className="muted-small">Group titles your way: a Halloween marathon, films to watch with friends…</p>}
    </section>
  );
}

/**
 * "Manage" in the title sheet: fix a wrong TMDB match, or remove the title
 * from the library (with Undo).
 */
export function ManageSection({ state, title, input }: { state: TitleState | null; title: string; input: TitleInput }) {
  const { settings, removeFromLibrary, closeTitle, openTitle, refreshAll, toast } = useApp();
  const [mode, setMode] = useState<"idle" | "remove" | "replace">("idle");
  const [query, setQuery] = useState(title);
  const [results, setResults] = useState<TmdbItem[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [chosen, setChosen] = useState<TmdbItem | null>(null);
  const [working, setWorking] = useState(false);
  const seq = useRef(0);

  const entry = state?.entry ?? null;
  const inLibrary = !!state && (!!entry && (entry.status !== "planned" || entry.rating != null || !!entry.notes) || state.log.length > 0 || state.watchedEpisodes > 0);
  const tv = input.mediaType === "tv";
  const history = tv
    ? state?.watchedEpisodes
      ? `${state.watchedEpisodes} watched episode${state.watchedEpisodes === 1 ? "" : "s"}`
      : null
    : state?.log.length
      ? `${state.log.length} viewing${state.log.length === 1 ? "" : "s"} in your diary`
      : null;

  const runSearch = async (q: string) => {
    if (!q.trim()) return;
    const n = ++seq.current;
    setSearching(true);
    try {
      const r = await search(settings.tmdbKey, q.trim(), settings.language);
      if (n === seq.current) setResults(r.filter((x) => !(x.tmdbId === input.tmdbId && x.mediaType === input.mediaType)).slice(0, 8));
    } catch (e) {
      if (n === seq.current) toast(errorText(e), "error");
    } finally {
      if (n === seq.current) setSearching(false);
    }
  };

  const replace = async () => {
    if (!state || !chosen) return;
    setWorking(true);
    try {
      const d = await fetchDetails(settings.tmdbKey, chosen, settings.language, settings.region);
      const seasons =
        d.mediaType === "tv" && d.seasons.length
          ? await seasonsWithEpisodes(settings.tmdbKey, d.tmdbId, d.seasons.map((s) => s.seasonNumber), settings.language)
          : null;
      const res = await backend.titleReplace(state.titleId, toInput(d), seasons);
      await refreshAll();
      const parts = [
        res.movedEpisodes ? `${res.movedEpisodes} watched episode${res.movedEpisodes === 1 ? "" : "s"}` : null,
        res.movedViewings ? `${res.movedViewings} viewing${res.movedViewings === 1 ? "" : "s"}` : null,
      ].filter(Boolean);
      const lost = res.unmatchedEpisodes + res.droppedViewings;
      toast(
        `Replaced “${title}” with “${d.title}”${parts.length ? `, moved ${parts.join(" and ")}` : ""}.` +
          (lost ? ` ${lost} item${lost === 1 ? "" : "s"} had no match in the new title and ${lost === 1 ? "was" : "were"} left out.` : ""),
      );
      closeTitle();
      openTitle(chosen);
    } catch (e) {
      toast(errorText(e), "error");
      setWorking(false);
    }
  };

  const remove = async () => {
    if (!state) return;
    setWorking(true);
    const ok = await removeFromLibrary([state.titleId]);
    setWorking(false);
    if (ok) closeTitle();
  };

  return (
    <section className="sheet-section manage">
      <div className="section-head">
        <h2>Manage</h2>
      </div>
      {mode === "idle" && (
        <div className="manage-actions">
          <button
            className="btn glass"
            disabled={!state || (!settings.tmdbKey && !DEMO)}
            onClick={() => {
              setMode("replace");
              runSearch(query);
            }}
            title="Swap this for the right movie or series and keep your ratings, notes and watched episodes"
          >
            <Icon name="swap" size={15} /> Wrong title? Replace…
          </button>
          {inLibrary && (
            <button className="btn glass danger" disabled={!state} onClick={() => setMode("remove")}>
              <Icon name="trash" size={15} /> Remove from library
            </button>
          )}
        </div>
      )}

      {mode === "remove" && (
        <div className="confirm glass" role="alertdialog" aria-label={`Remove ${title} from your library`}>
          <p>
            <b>Remove “{title}” from your library?</b> This deletes your status, rating and notes
            {history ? ` and ${history}` : ""}
            {entry?.onWatchlist ? ", and takes it off your watchlist" : ""}. Your lists keep it. You can undo this right after.
          </p>
          <div className="confirm-actions">
            <button className="btn glass" onClick={() => setMode("idle")} disabled={working}>
              Cancel
            </button>
            <button className="btn danger-solid" onClick={remove} disabled={working} autoFocus>
              <Icon name="trash" size={15} /> Remove
            </button>
          </div>
        </div>
      )}

      {mode === "replace" && (
        <div className="replace glass">
          <p className="muted-small">
            Pick the right title. Your status, rating, notes and lists move to it{tv ? ", and watched episodes move by season and episode number" : ", with your viewings"}.
          </p>
          <form
            className="replace-search"
            onSubmit={(e) => {
              e.preventDefault();
              setChosen(null);
              runSearch(query);
            }}
          >
            <input className="glass input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search TMDB" aria-label="Search for the right title" />
            <button className="glass round" disabled={searching || !query.trim()} aria-label="Search" title="Search">
              <Icon name="search" size={15} />
            </button>
          </form>
          {searching && (
            <p className="muted-small">
              <span className="spinner" /> Searching…
            </p>
          )}
          {results && !searching && (
            <ul className="replace-results">
              {results.length === 0 && <li className="muted-small">No other titles found. Try a different spelling or the original title.</li>}
              {results.map((r) => {
                const thumb = imageUrl(r.posterPath, "w92");
                const on = chosen?.tmdbId === r.tmdbId && chosen.mediaType === r.mediaType;
                return (
                  <li key={`${r.mediaType}-${r.tmdbId}`}>
                    <button className={`replace-option ${on ? "on" : ""}`} aria-pressed={on} onClick={() => setChosen(r)}>
                      <span className="thumb">{thumb ? <img src={thumb} alt="" /> : <Icon name={r.mediaType === "tv" ? "tv" : "film"} />}</span>
                      <span>
                        <strong>{r.title}</strong>
                        <span className="muted-small">
                          {r.mediaType === "tv" ? "Series" : "Movie"}
                          {r.year ? ` · ${r.year}` : ""}
                          {r.mediaType !== input.mediaType ? " · different type" : ""}
                        </span>
                      </span>
                      {on && <Icon name="check" size={16} />}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {chosen && chosen.mediaType !== input.mediaType && (
            <p className="muted-small warn">
              {tv
                ? "Watched episodes can't move to a movie; it will be marked as seen instead."
                : "Movie viewings can't move to a series; your status, rating and notes will."}
            </p>
          )}
          <div className="confirm-actions">
            <button className="btn glass" onClick={() => setMode("idle")} disabled={working}>
              Cancel
            </button>
            <button className="btn accent" disabled={!chosen || working} onClick={replace}>
              {working ? <span className="spinner" /> : <Icon name="swap" size={15} />} Replace
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
