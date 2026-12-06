import { useEffect } from "react";
import { AmbientBackdrop } from "./components/AmbientBackdrop";
import { Importer } from "./components/Importer";
import { PickForMe } from "./components/PickForMe";
import { SearchOverlay } from "./components/SearchOverlay";
import { TabBar } from "./components/TabBar";
import { TitleBar } from "./components/TitleBar";
import { TitleSheet } from "./components/TitleSheet";
import { Toasts } from "./components/Toasts";
import { Library } from "./screens/Library";
import { Home } from "./screens/Home";
import { Settings } from "./screens/Settings";
import { Stats } from "./screens/Stats";
import { Watchlist } from "./screens/Watchlist";
import { useApp } from "./state/AppContext";

export function App() {
  const { ready, screen, searchOpen, setSearchOpen, pickOpen, setPickOpen, detail, closeTitle, importSource } = useApp();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPickOpen(false);
        setSearchOpen(true);
      } else if (e.key === "Escape") {
        setSearchOpen(false);
        setPickOpen(false);
        closeTitle();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setSearchOpen, setPickOpen, closeTitle]);

  return (
    <div className="app">
      <AmbientBackdrop />
      <TitleBar />
      <main className="screen" key={screen}>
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
      </main>
      <TabBar />
      {searchOpen && <SearchOverlay />}
      {pickOpen && <PickForMe />}
      {importSource && <Importer source={importSource} />}
      {detail && <TitleSheet key={`${detail.mediaType}-${detail.tmdbId}`} titleRef={detail} />}
      <Toasts />
    </div>
  );
}
