import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { backend, isTauri } from "../lib/backend";
import { genreMap, toTitleInput, type GenreMap } from "../lib/tmdb";
import { checkNewEpisodes, describe, localToday } from "../lib/alerts";
import { importId } from "../lib/importer";
import { DEMO } from "../lib/demo";
import { notify } from "../lib/system";
import { newsFor, scanRadar, type RadarItem, type ScanResult } from "../lib/radar";
import { checkForUpdate, currentVersion, installUpdate, type UpdateInfo, type UpdateProgress } from "../lib/updates";
import {
  DEFAULT_SETTINGS,
  type ImportFile,
  type LibraryItem,
  type ListInfo,
  type Settings,
  type TitleRef,
  type TmdbItem,
  type WatchItem,
} from "../lib/types";

export type Screen = "home" | "library" | "watchlist" | "stats" | "settings";

interface Toast {
  id: number;
  text: string;
  tone: "info" | "error";
  /** A button in the toast, e.g. Undo. */
  action?: { label: string; run: () => void };
}

interface AppState {
  ready: boolean;
  settings: Settings;
  updateSetting<K extends keyof Settings>(key: K, value: Settings[K]): void;
  watchlist: WatchItem[];
  inWatchlist(item: { tmdbId: number; mediaType: string }): WatchItem | undefined;
  addToWatchlist(item: TmdbItem): Promise<void>;
  removeFromWatchlist(id: number): Promise<void>;
  setPriority(id: number, priority: boolean): Promise<void>;
  recordPick(id: number, outcome: "accepted" | "skipped"): Promise<void>;
  library: LibraryItem[];
  refreshAll(): Promise<void>;
  detail: TitleRef | null;
  openTitle(ref: TitleRef): void;
  closeTitle(): void;
  importSource: ImportFile | null;
  openImport(file: ImportFile): void;
  closeImport(): void;
  /** A prepared import file shipped with the app (public/import/my-lists.json) that hasn't been applied yet. */
  pendingImport: ImportFile | null;
  /** Runs the new-episode check now; returns how many shows have new episodes. */
  checkEpisodes(manual?: boolean): Promise<number>;
  episodeCheck: { running: boolean; done: number; total: number };
  /** Writes a backup into the cloud folder now. */
  backupNow(silent?: boolean): Promise<void>;
  /** A newer version found by the update check (null when up to date or not checked). */
  update: UpdateInfo | null;
  updateStatus: { checking: boolean; progress: UpdateProgress | null; dismissed: boolean };
  /** Checks for a new version; returns it, or null when up to date. */
  checkUpdates(manual?: boolean): Promise<UpdateInfo | null>;
  installUpdateNow(): Promise<void>;
  dismissUpdate(): void;
  /** Release radar: new seasons, sequels and universe releases (dismissed ones left out). */
  radar: RadarItem[];
  radarFollowed: ScanResult["followed"];
  radarStatus: { scanning: boolean; done: number; total: number };
  radarDismissedCount: number;
  scanRadarNow(manual?: boolean): Promise<void>;
  dismissRadar(item: RadarItem): Promise<void>;
  restoreRadar(): Promise<void>;
  /** Year to open on the Stats screen (Year in Review banner). */
  statsYear: number | null;
  setStatsYear(year: number | null): void;
  genres: GenreMap;
  screen: Screen;
  setScreen(s: Screen): void;
  ambient: string | null;
  setAmbient(src: string | null): void;
  searchOpen: boolean;
  setSearchOpen(open: boolean): void;
  pickOpen: boolean;
  setPickOpen(open: boolean): void;
  toasts: Toast[];
  toast(text: string, tone?: Toast["tone"], action?: Toast["action"]): void;
  dismissToast(id: number): void;
  /** Custom lists, newest data from the database. */
  lists: ListInfo[];
  refreshLists(): Promise<void>;
  /** Removes titles from the library and shows a toast with Undo. */
  removeFromLibrary(titleIds: number[]): Promise<boolean>;
  /** List that Pick for me should draw from (null = watchlist). */
  pickListId: number | null;
  setPickListId(id: number | null): void;
}

const Ctx = createContext<AppState | null>(null);

export function useApp(): AppState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useApp() was called outside <AppProvider>. Wrap the app in <AppProvider> in main.tsx.");
  return ctx;
}

function parseSettings(raw: Record<string, string>): Settings {
  const s = { ...DEFAULT_SETTINGS };
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
    const v = raw[key];
    if (v === undefined) continue;
    const def = DEFAULT_SETTINGS[key];
    (s as Record<string, unknown>)[key] =
      typeof def === "boolean" ? v === "true" : typeof def === "number" ? Number(v) || def : v;
  }
  return s;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [watchlist, setWatchlist] = useState<WatchItem[]>([]);
  const [library, setLibrary] = useState<LibraryItem[]>([]);
  const [detail, setDetail] = useState<TitleRef | null>(null);
  const [importSource, setImportSource] = useState<ImportFile | null>(null);
  const [bundledImport, setBundledImport] = useState<ImportFile | null>(null);
  const [statsYear, setStatsYear] = useState<number | null>(null);
  const [episodeCheck, setEpisodeCheck] = useState({ running: false, done: 0, total: 0 });
  const [radarAll, setRadarAll] = useState<RadarItem[]>([]);
  const [radarFollowed, setRadarFollowed] = useState<ScanResult["followed"]>([]);
  const [radarDismissed, setRadarDismissed] = useState<Set<string>>(new Set());
  const [radarStatus, setRadarStatus] = useState({ scanning: false, done: 0, total: 0 });
  const checking = useRef(false);
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  const [updateStatus, setUpdateStatus] = useState<AppState["updateStatus"]>({
    checking: false,
    progress: null,
    dismissed: false,
  });
  const [genres, setGenres] = useState<GenreMap>({});
  const [screen, setScreen] = useState<Screen>("home");
  const [ambient, setAmbient] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [pickOpen, setPickOpen] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);

  const dismissToast = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const toast = useCallback(
    (text: string, tone: Toast["tone"] = "info", action?: Toast["action"]) => {
      const id = ++toastId.current;
      setToasts((t) => [...t.slice(-2), { id, text, tone, action }]);
      setTimeout(() => dismissToast(id), action ? 9000 : tone === "error" ? 6500 : 3200);
    },
    [dismissToast],
  );
  const [lists, setLists] = useState<ListInfo[]>([]);
  const [pickListId, setPickListId] = useState<number | null>(null);
  const refreshLists = useCallback(async () => {
    setLists(await backend.listsAll());
  }, []);

  const refresh = useCallback(async () => {
    const [w, l, ls] = await Promise.all([backend.watchlistList(), backend.libraryList(), backend.listsAll()]);
    setWatchlist(w);
    setLibrary(l);
    setLists(ls);
  }, []);

  const openTitle = useCallback((ref: TitleRef) => {
    setSearchOpen(false);
    setPickOpen(false);
    setDetail(ref);
  }, []);
  const closeTitle = useCallback(() => setDetail(null), []);
  const openImport = useCallback((file: ImportFile) => {
    setDetail(null);
    setSearchOpen(false);
    setPickOpen(false);
    setImportSource(file);
  }, []);
  const closeImport = useCallback(() => setImportSource(null), []);

  useEffect(() => {
    fetch("/import/my-lists.json", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((f: ImportFile | null) => f?.version === 1 && Array.isArray(f.items) && setBundledImport(f))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        setSettings(parseSettings(await backend.getSettings()));
        await refresh();
      } catch (e) {
        toast(String(e), "error");
      } finally {
        setReady(true);
      }
    })();
  }, [refresh, toast]);

  useEffect(() => {
    if (!ready) return;
    genreMap(settings.tmdbKey, settings.language)
      .then(setGenres)
      .catch(() => setGenres({}));
  }, [ready, settings.tmdbKey, settings.language]);

  // Theme: data-theme on <html>, and keep the Mica backdrop in step with it.
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const apply = () => {
      const theme = settings.theme === "system" ? (media.matches ? "light" : "dark") : settings.theme;
      document.documentElement.dataset.theme = theme;
      document.documentElement.classList.toggle("reduce-transparency", settings.reduceTransparency);
      if (isTauri) {
        import("@tauri-apps/api/window")
          .then(({ getCurrentWindow }) => getCurrentWindow().setTheme(theme))
          .catch(() => undefined);
      }
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [settings.theme, settings.reduceTransparency]);

  const updateSetting = useCallback(
    <K extends keyof Settings>(key: K, value: Settings[K]) => {
      setSettings((s) => ({ ...s, [key]: value }));
      backend.setSetting(key, String(value)).catch((e) => toast(String(e), "error"));
    },
    [toast],
  );

  const inWatchlist = useCallback(
    (item: { tmdbId: number; mediaType: string }) =>
      watchlist.find((w) => w.tmdbId === item.tmdbId && w.mediaType === item.mediaType),
    [watchlist],
  );

  const addToWatchlist = useCallback(
    async (item: TmdbItem) => {
      try {
        const input = await toTitleInput(settings.tmdbKey, item, settings.language);
        await backend.watchlistAdd(input);
        await refresh();
        toast(`Added “${item.title}” to your watchlist`);
      } catch (e) {
        toast(e instanceof Error ? e.message : String(e), "error");
      }
    },
    [settings.tmdbKey, settings.language, refresh, toast],
  );

  const removeFromWatchlist = useCallback(
    async (id: number) => {
      const item = watchlist.find((w) => w.id === id);
      await backend.watchlistRemove(id);
      await refresh();
      if (item) toast(`Removed “${item.title}”`);
    },
    [watchlist, refresh, toast],
  );

  const setPriority = useCallback(
    async (id: number, priority: boolean) => {
      await backend.watchlistSetPriority(id, priority);
      await refresh();
    },
    [refresh],
  );

  const recordPick = useCallback(
    async (id: number, outcome: "accepted" | "skipped") => {
      await backend.pickRecord(id, outcome);
      await refresh();
    },
    [refresh],
  );

  const removeFromLibrary = useCallback(
    async (titleIds: number[]) => {
      try {
        const removed = await backend.libraryRemove(titleIds);
        await refresh();
        if (!removed.length) return false;
        const what = removed.length === 1 ? `“${removed[0].title}”` : `${removed.length} titles`;
        toast(`Removed ${what} from your library`, "info", {
          label: "Undo",
          run: () => {
            backend
              .libraryRestore(removed)
              .then(refresh)
              .then(() => toast(`Put ${what} back in your library`))
              .catch((e) => toast(e instanceof Error ? e.message : String(e), "error"));
          },
        });
        return true;
      } catch (e) {
        toast(e instanceof Error ? e.message : String(e), "error");
        return false;
      }
    },
    [refresh, toast],
  );

  const checkEpisodes = useCallback(
    async (manual = false) => {
      if (checking.current || !settings.tmdbKey) return 0;
      checking.current = true;
      setEpisodeCheck({ running: true, done: 0, total: 0 });
      try {
        const since = settings.alertsLastCheck;
        const found = await checkNewEpisodes(settings.tmdbKey, settings.language, library, since, (done, total) =>
          setEpisodeCheck({ running: true, done, total }),
        );
        updateSetting("alertsLastCheck", localToday());
        await refresh();
        for (const n of found.slice(0, 4)) {
          const shown = await notify(`New on ${n.item.title}`, `${describe(n)} aired. Open Cineverse to tick it off.`);
          if (!shown) toast(`New on ${n.item.title}: ${describe(n)}`);
        }
        if (found.length > 4) {
          const shown = await notify("More new episodes", `${found.length - 4} more of your series have new episodes.`);
          if (!shown) toast(`${found.length - 4} more of your series have new episodes`);
        }
        if (manual && !found.length) toast(since ? "No new episodes since the last check" : "Episode alerts are set up: you'll be told about episodes that air from now on");
        return found.length;
      } finally {
        checking.current = false;
        setEpisodeCheck({ running: false, done: 0, total: 0 });
      }
    },
    [settings.tmdbKey, settings.language, settings.alertsLastCheck, library, updateSetting, refresh, toast],
  );

  const backupNow = useCallback(
    async (silent = false) => {
      if (!settings.backupDir) return;
      try {
        const path = await backend.backupToFolder(settings.backupDir, settings.backupKeep);
        updateSetting("lastBackupAt", new Date().toISOString());
        if (!silent) toast(`Backed up to ${path}`);
      } catch (e) {
        toast(e instanceof Error ? e.message : String(e), "error");
      }
    },
    [settings.backupDir, settings.backupKeep, updateSetting, toast],
  );

  // Daily automatic backup into the cloud folder (checked at start and every hour).
  const backupRef = useRef(backupNow);
  backupRef.current = backupNow;
  useEffect(() => {
    if (!ready || !settings.backupDir || !isTauri) return;
    const due = () => !settings.lastBackupAt || Date.now() - Date.parse(settings.lastBackupAt) > 20 * 3600_000;
    if (due()) backupRef.current(true);
    const t = setInterval(() => due() && backupRef.current(true), 3600_000);
    return () => clearInterval(t);
  }, [ready, settings.backupDir, settings.lastBackupAt]);

  // New-episode check: 30 s after start, then every 6 hours while the app is open.
  const checkRef = useRef(checkEpisodes);
  checkRef.current = checkEpisodes;
  const libraryLoaded = library.length > 0;
  useEffect(() => {
    if (!ready || !settings.alerts || !settings.tmdbKey || !libraryLoaded) return;
    const first = setTimeout(() => checkRef.current(false), 30_000);
    const every = setInterval(() => checkRef.current(false), 6 * 3600_000);
    return () => {
      clearTimeout(first);
      clearInterval(every);
    };
  }, [ready, settings.alerts, settings.tmdbKey, libraryLoaded]);

  const notifiedRef = useRef(settings.updateNotifiedVersion);
  notifiedRef.current ||= settings.updateNotifiedVersion;
  // ── Release radar ──
  // Show the last results right away; a fresh scan replaces them later.
  useEffect(() => {
    if (!ready) return;
    Promise.all([backend.radarMarks(), backend.cacheGet("radar:last")])
      .then(([marks, last]) => {
        setRadarDismissed(new Set(marks.dismissed));
        const saved = last[0] ? (JSON.parse(last[0].value) as ScanResult) : null;
        if (saved) {
          setRadarAll(saved.items);
          setRadarFollowed(saved.followed);
        }
      })
      .catch(() => undefined);
  }, [ready]);

  const radarScanning = useRef(false);
  const scanRadarNow = useCallback(
    async (manual = false) => {
      if (radarScanning.current) return;
      if (!settings.tmdbKey && !DEMO) {
        if (manual) toast("Add your TMDB key in Settings first: the radar reads release dates from TMDB.", "error");
        return;
      }
      radarScanning.current = true;
      setRadarStatus({ scanning: true, done: 0, total: 0 });
      try {
        const res = await scanRadar({
          key: settings.tmdbKey,
          language: settings.language,
          library,
          watchlist,
          onProgress: (done, total) => setRadarStatus({ scanning: true, done, total }),
        });
        setRadarAll(res.items);
        setRadarFollowed(res.followed);
        await backend.cachePut([{ key: "radar:last", value: JSON.stringify(res), fetchedAt: "" }]);
        const firstScan = !settings.radarLastScan;
        updateSetting("radarLastScan", new Date().toISOString());
        const marks = await backend.radarMarks();
        const news = newsFor(res.items, new Set([...marks.seen, ...marks.dismissed]));
        if (news.length) {
          // The very first scan finds everything at once: show it on Home without a notification storm.
          if (!firstScan && settings.radarNotify) {
            const [a, b] = news;
            await notify(
              news.length === 1 ? `${a.item.title}: ${a.label}` : `${news.length} new on your release radar`,
              news.length === 1 ? a.reason : [a, b].filter(Boolean).map((r) => `${r.item.title}: ${r.label}`).join(" · "),
            );
          }
          await backend.radarMark(news.map((r) => r.key), "seen");
        }
        if (manual) toast(res.items.length ? `Release radar: ${res.items.length} titles to look at` : "Release radar: nothing new right now");
      } catch (e) {
        if (manual) toast(e instanceof Error ? e.message : String(e), "error");
      } finally {
        radarScanning.current = false;
        setRadarStatus({ scanning: false, done: 0, total: 0 });
      }
    },
    [settings.tmdbKey, settings.language, settings.radarLastScan, settings.radarNotify, library, watchlist, toast, updateSetting],
  );

  const dismissRadar = useCallback(
    async (r: RadarItem) => {
      await backend.radarMark([r.key], "dismissed");
      setRadarDismissed((d) => new Set(d).add(r.key));
      toast(`Hid “${r.item.title}” from your radar`, "info", {
        label: "Undo",
        run: () => {
          backend.radarUndismiss([r.key]).then(() =>
            setRadarDismissed((d) => {
              const n = new Set(d);
              n.delete(r.key);
              return n;
            }),
          );
        },
      });
    },
    [toast],
  );

  const restoreRadar = useCallback(async () => {
    await backend.radarUndismiss([...radarDismissed]);
    setRadarDismissed(new Set());
    toast("Hidden radar items are back");
  }, [radarDismissed, toast]);

  // Scan 45 s after start when the last scan is over 12 hours old, then check every hour.
  const radarRef = useRef({ scanRadarNow, last: settings.radarLastScan, has: false });
  radarRef.current = { scanRadarNow, last: settings.radarLastScan, has: library.length + watchlist.length > 0 };
  useEffect(() => {
    if (!ready || !settings.radar || (!settings.tmdbKey && !DEMO)) return;
    const due = () => {
      const r = radarRef.current;
      const last = Date.parse(r.last);
      if (r.has && (!last || Date.now() - last > 12 * 3600_000)) r.scanRadarNow(false);
    };
    const first = setTimeout(due, 45_000);
    const every = setInterval(due, 3600_000);
    return () => {
      clearTimeout(first);
      clearInterval(every);
    };
  }, [ready, settings.radar, settings.tmdbKey]);

  const radar = useMemo(() => radarAll.filter((r) => !radarDismissed.has(r.key)), [radarAll, radarDismissed]);

  const checkUpdates = useCallback(
    async (manual = false) => {
      if (!isTauri) {
        if (manual) toast("Updates are checked in the Cineverse app, not in the browser preview.");
        return null;
      }
      setUpdateStatus((s) => ({ ...s, checking: true }));
      try {
        const found = await checkForUpdate();
        updateSetting("updateLastCheck", new Date().toISOString());
        setUpdate(found);
        if (found) {
          setUpdateStatus((s) => ({ ...s, dismissed: false }));
          // One Windows notification per new version, so it's noticed even when Cineverse is in the background.
          if (!manual && notifiedRef.current !== found.version) {
            notifiedRef.current = found.version;
            updateSetting("updateNotifiedVersion", found.version);
            notify(`Cineverse ${found.version} is available`, "Open Cineverse and click Install & restart. Your library is kept.").catch(
              () => undefined,
            );
          }
        }
        if (manual && !found) toast("Cineverse is up to date");
        return found;
      } catch (e) {
        if (manual) toast(e instanceof Error ? e.message : String(e), "error");
        return null;
      } finally {
        setUpdateStatus((s) => ({ ...s, checking: false }));
      }
    },
    [updateSetting, toast],
  );

  const installUpdateNow = useCallback(async () => {
    setUpdateStatus((s) => ({ ...s, progress: { phase: "download", done: 0, total: null } }));
    try {
      if (settings.backupDir) await backupRef.current(true);
      await installUpdate((progress) => setUpdateStatus((s) => ({ ...s, progress })));
    } catch (e) {
      setUpdateStatus((s) => ({ ...s, progress: null }));
      toast(
        `${e instanceof Error ? e.message : String(e)} You can also download the installer from GitHub Releases.`,
        "error",
      );
    }
  }, [settings.backupDir, toast]);

  // After an update: say so once, on the first start of the new version.
  const announced = useRef(false);
  useEffect(() => {
    if (!ready || !isTauri || announced.current) return;
    announced.current = true;
    currentVersion()
      .then((v) => {
        const previous = settings.lastRunVersion;
        if (previous && previous !== v) {
          toast(`Cineverse was updated to ${v}. Release notes are in Settings → Updates.`);
          setUpdate(null);
        }
        if (previous !== v) updateSetting("lastRunVersion", v);
      })
      .catch(() => undefined);
  }, [ready, settings.lastRunVersion, toast, updateSetting]);

  // Browser preview only (?demo=1&update): show the update card with a fake version.
  useEffect(() => {
    if (DEMO && new URLSearchParams(location.search).has("update")) {
      setUpdate({ version: "0.6.1", notes: "", date: null });
    }
  }, []);

  const dismissUpdate = useCallback(() => setUpdateStatus((s) => ({ ...s, dismissed: true })), []);

  // Check shortly after every start, then every 3 hours while Cineverse is open.
  const updateCheckRef = useRef(checkUpdates);
  updateCheckRef.current = checkUpdates;
  useEffect(() => {
    if (!ready || !isTauri || !settings.autoUpdate) return;
    const first = setTimeout(() => updateCheckRef.current(false), 8_000);
    const every = setInterval(() => updateCheckRef.current(false), 3 * 3600_000);
    return () => {
      clearTimeout(first);
      clearInterval(every);
    };
  }, [ready, settings.autoUpdate]);

  const pendingImport =
    bundledImport && !settings.importsDone.split(",").includes(importId(bundledImport)) ? bundledImport : null;

  const value = useMemo<AppState>(
    () => ({
      ready,
      settings,
      updateSetting,
      watchlist,
      inWatchlist,
      addToWatchlist,
      removeFromWatchlist,
      setPriority,
      recordPick,
      dismissToast,
      lists,
      refreshLists,
      removeFromLibrary,
      pickListId,
      setPickListId,
      library,
      refreshAll: refresh,
      detail,
      openTitle,
      closeTitle,
      importSource,
      openImport,
      closeImport,
      pendingImport,
      checkEpisodes,
      episodeCheck,
      radar,
      radarFollowed,
      radarStatus,
      radarDismissedCount: radarDismissed.size,
      scanRadarNow,
      dismissRadar,
      restoreRadar,
      backupNow,
      update,
      updateStatus,
      checkUpdates,
      installUpdateNow,
      dismissUpdate,
      statsYear,
      setStatsYear,
      genres,
      screen,
      setScreen,
      ambient,
      setAmbient,
      searchOpen,
      setSearchOpen,
      pickOpen,
      setPickOpen,
      toasts,
      toast,
    }),
    [
      ready,
      settings,
      updateSetting,
      watchlist,
      inWatchlist,
      addToWatchlist,
      removeFromWatchlist,
      setPriority,
      recordPick,
      dismissToast,
      lists,
      refreshLists,
      removeFromLibrary,
      pickListId,
      library,
      refresh,
      detail,
      openTitle,
      closeTitle,
      importSource,
      openImport,
      closeImport,
      pendingImport,
      checkEpisodes,
      episodeCheck,
      radar,
      radarFollowed,
      radarStatus,
      radarDismissed,
      scanRadarNow,
      dismissRadar,
      restoreRadar,
      backupNow,
      update,
      updateStatus,
      checkUpdates,
      installUpdateNow,
      dismissUpdate,
      statsYear,
      genres,
      screen,
      ambient,
      searchOpen,
      pickOpen,
      toasts,
      toast,
    ],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
