import { isTauri } from "../lib/backend";
import { useApp } from "../state/AppContext";
import logo from "../assets/logo.svg";
import { Icon } from "./Icon";

async function win(action: "minimize" | "toggleMaximize" | "close") {
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  await getCurrentWindow()[action]();
}

export function TitleBar() {
  const { setSearchOpen } = useApp();
  return (
    <header className="titlebar" data-tauri-drag-region>
      <div className="brand" data-tauri-drag-region>
        <img className="brand-logo" src={logo} alt="" aria-hidden="true" draggable={false} data-tauri-drag-region />
        <span data-tauri-drag-region>Cineverse</span>
      </div>

      <button className="search-pill glass" onClick={() => setSearchOpen(true)}>
        <Icon name="search" size={16} />
        <span>Search movies & series</span>
        <kbd>Ctrl K</kbd>
      </button>

      <div className="window-controls">
        {isTauri && (
          <>
            <button aria-label="Minimize" onClick={() => win("minimize")}>
              <Icon name="minimize" size={14} />
            </button>
            <button aria-label="Maximize" onClick={() => win("toggleMaximize")}>
              <Icon name="maximize" size={12} />
            </button>
            <button aria-label="Close" className="close" onClick={() => win("close")}>
              <Icon name="x" size={14} />
            </button>
          </>
        )}
      </div>
    </header>
  );
}
