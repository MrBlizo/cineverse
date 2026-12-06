import { useEffect } from "react";
import { AmbientBackdrop } from "./components/AmbientBackdrop";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Importer } from "./components/Importer";
import { PickForMe } from "./components/PickForMe";
import { SearchOverlay } from "./components/SearchOverlay";
import { TabBar } from "./components/TabBar";
import { TitleBar } from "./components/TitleBar";
import { TitleSheet } from "./components/TitleSheet";
import { Toasts } from "./components/Toasts";
import { UpdateCard } from "./components/UpdateCard";
import { isTauri } from "./lib/backend";
import { TAB_ORDER } from "./lib/shortcuts";
import { Library } from "./screens/Library";
import { Home } from "./screens/Home";
import { Settings } from "./screens/Settings";
import { Stats } from "./screens/Stats";
import { Watchlist } from "./screens/Watchlist";
import { useApp } from "./state/AppContext";

export function App() {
  const {
    ready,
    screen,
    setScreen,
    searchOpen,
    setSearchOpen,
    pickOpen,
    setPickOpen,
    detail,
    closeTitle,
    importSource,
    closeImport,
  } = useApp();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const ctrl = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (ctrl && key === "k") {
        e.preventDefault();
        setPickOpen(false);
        setSearchOpen(true);
      } else if (ctrl && key === "p") {
        e.preventDefault();
        setSearchOpen(false);
        closeTitle();
        setPickOpen(true);
      } else if (ctrl && !e.shiftKey && !e.altKey && (/^[1-5]$/.test(key) || key === ",")) {
        e.preventDefault();
        setSearchOpen(false);
        setPickOpen(false);
        closeTitle();
        setScreen(key === "," ? "settings" : TAB_ORDER[Number(key) - 1]);
      } else if (e.key === "Escape") {
        setSearchOpen(false);
        setPickOpen(false);
        closeTitle();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setSearchOpen, setPickOpen, closeTitle, setScreen]);

  // In the installed app, the browser's right-click menu (Back, Reload, Print…)
  // only gets in the way; keep it where it's useful: text fields and selections.
  useEffect(() => {
    if (!isTauri || import.meta.env.DEV) return;
    const onMenu = (e: MouseEvent) => {
      const el = e.target as HTMLElement | null;
      const editable = el?.closest("input, textarea, [contenteditable='true']");
      if (!editable && !window.getSelection()?.toString()) e.preventDefault();
    };
    window.addEventListener("contextmenu", onMenu);
    return () => window.removeEventListener("contextmenu", onMenu);
  }, []);

  return (
    <div className="app">
      <AmbientBackdrop />
      <TitleBar />
      <main className="screen" key={screen}>
        <ErrorBoundary area="this screen">
          {ready &&
            (screen === "home" ? (
              <Home />
            ) : screen === "watchlist" ? (
              <Watchlist />
            ) : screen === "settings" ? (
              <Settings />
            ) : screen === "library" ? (
              <Library />
            ) : screen === "stats" ? (
              <Stats />
            ) : (
              <Home />
            ))}
        </ErrorBoundary>
      </main>
      <TabBar />
      {searchOpen && (
        <ErrorBoundary area="search" onClose={() => setSearchOpen(false)}>
          <SearchOverlay />
        </ErrorBoundary>
      )}
      {pickOpen && (
        <ErrorBoundary area="Pick for me" onClose={() => setPickOpen(false)}>
          <PickForMe />
        </ErrorBoundary>
      )}
      {importSource && (
        <ErrorBoundary area="the importer" onClose={closeImport}>
          <Importer source={importSource} />
        </ErrorBoundary>
      )}
      {detail && (
        <ErrorBoundary key={`${detail.mediaType}-${detail.tmdbId}`} area="the title details" onClose={closeTitle}>
          <TitleSheet titleRef={detail} />
        </ErrorBoundary>
      )}
      <UpdateCard />
      <Toasts />
    </div>
  );
}
