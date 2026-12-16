import { useRef, type MouseEvent, type ReactNode } from "react";
import { imageUrl } from "../lib/tmdb";
import type { MediaType } from "../lib/types";
import { Icon } from "./Icon";

interface Props {
  title: string;
  year: number | null;
  mediaType: MediaType;
  posterPath: string | null;
  subtitle?: string;
  /** 0–100: a progress bar along the bottom of the poster (series). */
  progress?: number;
  actions?: ReactNode;
  /** Small label on the poster, e.g. "New season" (always visible; replaces the Movie/Series chip). */
  badge?: string;
  /** A second, quieter line under the subtitle (e.g. the collection name). */
  note?: string;
  /** Select mode: shows a check badge; undefined when not selecting. */
  selected?: boolean;
  onHover?: () => void;
  onClick?: () => void;
}

/** Poster with a cursor-following glare and a gentle 3D tilt. No backdrop-filter, so hundreds stay cheap. */
export function PosterCard({ title, year, mediaType, posterPath, subtitle, progress, actions, badge, note, selected, onHover, onClick }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const src = imageUrl(posterPath, "w342");

  const move = (e: MouseEvent) => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    el.style.setProperty("--gx", `${x * 100}%`);
    el.style.setProperty("--gy", `${y * 100}%`);
    el.style.setProperty("--rx", `${(0.5 - y) * 8}deg`);
    el.style.setProperty("--ry", `${(x - 0.5) * 10}deg`);
  };
  const leave = () => {
    const el = ref.current;
    if (!el) return;
    el.style.setProperty("--rx", "0deg");
    el.style.setProperty("--ry", "0deg");
  };

  return (
    <figure className="poster-card" onMouseEnter={onHover}>
      <div
        className={`poster ${onClick ? "clickable" : ""} ${selected !== undefined ? "selectable" : ""} ${selected ? "selected" : ""}`}
        ref={ref}
        onMouseMove={move}
        onMouseLeave={leave}
        onClick={onClick}
        role={onClick ? "button" : undefined}
        tabIndex={onClick ? 0 : undefined}
        onKeyDown={(e) => onClick && (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onClick())}
        aria-label={onClick ? (selected !== undefined ? `Select ${title}` : `Open ${title}`) : undefined}
        aria-pressed={selected}
      >
        {src ? (
          <img src={src} alt="" loading="lazy" draggable={false} />
        ) : (
          <div className="poster-fallback">
            <Icon name={mediaType === "tv" ? "tv" : "film"} size={34} />
          </div>
        )}
        <span className="poster-glare" />
        {badge ? (
          <span className="type-chip badge">{badge}</span>
        ) : (
          <span className={`type-chip ${mediaType}`}>{mediaType === "tv" ? "Series" : "Movie"}</span>
        )}
        {progress !== undefined && (
          <span className="poster-progress" aria-label={`${progress}% watched`}>
            <span style={{ width: `${progress}%` }} />
          </span>
        )}
        {selected !== undefined && (
          <span className="select-badge" aria-hidden>
            {selected && <Icon name="check" size={16} />}
          </span>
        )}
        {actions && (
          <div className="poster-actions" onClick={(e) => e.stopPropagation()}>
            {actions}
          </div>
        )}
      </div>
      <figcaption>
        <strong title={title}>{title}</strong>
        <span title={subtitle ?? undefined}>{subtitle ?? (year ?? "")}</span>
        {note && (
          <span className="poster-note" title={note}>
            {note}
          </span>
        )}
      </figcaption>
    </figure>
  );
}

export function PosterRow({
  title,
  children,
  empty,
  extra,
}: {
  title: string;
  children: ReactNode;
  empty?: ReactNode;
  /** Controls shown next to the title (filters, refresh). */
  extra?: ReactNode;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const scroll = (dir: number) => scroller.current?.scrollBy({ left: dir * scroller.current.clientWidth * 0.8, behavior: "smooth" });
  return (
    <section className="row">
      <div className="row-head">
        <h2>{title}</h2>
        {extra && <div className="row-extra">{extra}</div>}
        <div className="row-nav">
          <button className="glass round" aria-label="Scroll left" onClick={() => scroll(-1)}>
            ‹
          </button>
          <button className="glass round" aria-label="Scroll right" onClick={() => scroll(1)}>
            ›
          </button>
        </div>
      </div>
      <div className="row-scroller" ref={scroller}>
        {children}
        {empty}
      </div>
    </section>
  );
}
