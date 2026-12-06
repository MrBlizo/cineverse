import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { backend, isTauri } from "../lib/backend";
import { genreMap, toTitleInput, type GenreMap } from "../lib/tmdb";
import { importId } from "../lib/importer";
import { DEFAULT_SETTINGS, type ImportFile, type LibraryItem, type Settings, type TitleRef, type TmdbItem, type WatchItem } from "../lib/types";

export type Screen = "home" | "library" | "watchlist" | "stats" | "settings";

interface Toast {
  id: number;
  text: string;
  tone: "info" | "error";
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
  toast(text: string, tone?: Toast["tone"]): void;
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
  const [genres, setGenres] = useState<GenreMap>({});
  const [screen, setScreen] = useState<Screen>("home");
  const [ambient, setAmbient] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [pickOpen, setPickOpen] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);

  const toast = useCallback((text: string, tone: Toast["tone"] = "info") => {
    const id = ++toastId.current;
    setToasts((t) => [...t.slice(-2), { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === "error" ? 6500 : 3200);
  }, []);

  const refresh = useCallback(async () => {
    const [w, l] = await Promise.all([backend.watchlistList(), backend.libraryList()]);
    setWatchlist(w);
    setLibrary(l);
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
      library,
      refreshAll: refresh,
      detail,
      openTitle,
      closeTitle,
      importSource,
      openImport,
      closeImport,
      pendingImport,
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
      library,
      refresh,
      detail,
      openTitle,
      closeTitle,
      importSource,
      openImport,
      closeImport,
      pendingImport,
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
