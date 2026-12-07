import type { Screen } from "../state/AppContext";

/** Tab order for Ctrl+1 … Ctrl+5 (matches the dock). */
export const TAB_ORDER: Screen[] = ["home", "library", "watchlist", "stats", "settings"];

/** Shown in Settings → Keyboard shortcuts. */
export const SHORTCUTS: { keys: string[]; action: string }[] = [
  { keys: ["Ctrl", "K"], action: "Search movies and series" },
  { keys: ["Ctrl", "P"], action: "Pick for me" },
  { keys: ["Ctrl", "1–5"], action: "Home, Library, Watchlist, Stats, Settings" },
  { keys: ["Ctrl", ","], action: "Settings" },
  { keys: ["Esc"], action: "Close search, picker or details" },
];
