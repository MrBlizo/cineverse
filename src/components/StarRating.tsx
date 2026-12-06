import { useState } from "react";

const STAR = "m12 2.6 2.8 5.9 6.4.9-4.7 4.5 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.5 6.4-.9z";

function Star({ fill, size }: { fill: number; size: number }) {
  return (
    <span className="star" style={{ width: size, height: size }}>
      <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
        <path d={STAR} className="star-empty" />
      </svg>
      <span className="star-fill" style={{ width: `${fill * 100}%` }}>
        <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
          <path d={STAR} />
        </svg>
      </span>
    </span>
  );
}

/** Half-star rating. Clicking the current value clears it. */
export function StarRating({
  value,
  onChange,
  size = 22,
  readOnly = false,
}: {
  value: number | null;
  onChange?: (v: number | null) => void;
  size?: number;
  readOnly?: boolean;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const shown = hover ?? value ?? 0;
  if (readOnly) {
    return (
      <span className="stars readonly" aria-label={value ? `${value} out of 5 stars` : "Not rated"}>
        {[1, 2, 3, 4, 5].map((i) => (
          <Star key={i} size={size} fill={Math.max(0, Math.min(1, shown - (i - 1)))} />
        ))}
      </span>
    );
  }
  return (
    <span className="stars" role="radiogroup" aria-label="Rating" onMouseLeave={() => setHover(null)}>
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} className="star-slot">
          <Star size={size} fill={Math.max(0, Math.min(1, shown - (i - 1)))} />
          {[i - 0.5, i].map((v, half) => (
            <button
              key={v}
              type="button"
              className={`star-hit ${half ? "right" : "left"}`}
              role="radio"
              aria-checked={value === v}
              aria-label={`${v} stars`}
              onMouseEnter={() => setHover(v)}
              onClick={() => onChange?.(value === v ? null : v)}
            />
          ))}
        </span>
      ))}
      <em className="stars-value">{shown ? shown.toFixed(1) : "–"}</em>
    </span>
  );
}
