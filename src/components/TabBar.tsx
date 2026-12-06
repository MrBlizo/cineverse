import { useLayoutEffect, useRef, useState } from "react";
import { LiquidGlass } from "../glass/LiquidGlass";
import { useApp, type Screen } from "../state/AppContext";
import { Icon, type IconName } from "./Icon";

const tabs: { id: Screen; label: string; icon: IconName }[] = [
  { id: "home", label: "Home", icon: "home" },
  { id: "library", label: "Library", icon: "library" },
  { id: "watchlist", label: "Watchlist", icon: "bookmark" },
  { id: "stats", label: "Stats", icon: "stats" },
  { id: "settings", label: "Settings", icon: "settings" },
];

export function TabBar() {
  const { screen, setScreen, setPickOpen, watchlist } = useApp();
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [indicator, setIndicator] = useState({ x: 0, w: 0 });

  useLayoutEffect(() => {
    const el = refs.current[screen];
    if (el) setIndicator({ x: el.offsetLeft, w: el.offsetWidth });
  }, [screen]);

  return (
    <div className="dock">
      <LiquidGlass as="nav" className="tabbar" radius={30} bezel={16} strength={42} blur={5} tint="frosted">
        <span className="tab-indicator" style={{ transform: `translateX(${indicator.x}px)`, width: indicator.w }} />
        {tabs.map((t) => (
          <button
            key={t.id}
            ref={(el) => {
              refs.current[t.id] = el;
            }}
            className={`tab ${screen === t.id ? "active" : ""}`}
            onClick={() => setScreen(t.id)}
            aria-current={screen === t.id ? "page" : undefined}
          >
            <Icon name={t.icon} size={20} />
            <span>{t.label}</span>
            {t.id === "watchlist" && watchlist.length > 0 && <em className="badge">{watchlist.length}</em>}
          </button>
        ))}
      </LiquidGlass>

      <LiquidGlass
        as="button"
        type="button"
        className="pick-fab"
        radius={30}
        bezel={18}
        strength={50}
        tint="accent"
        interactive
        onClick={() => setPickOpen(true)}
        title="Pick what to watch next"
      >
        <Icon name="dice" size={22} />
        <span>Pick for me</span>
      </LiquidGlass>
    </div>
  );
}
