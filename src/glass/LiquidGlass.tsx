import {
  createElement,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
} from "react";
import { displacementMap, refractionSupported } from "./displacement";
import { useApp } from "../state/AppContext";

type Props = HTMLAttributes<HTMLElement> & {
  as?: "div" | "button" | "nav" | "section" | "aside" | "header";
  radius?: number;
  /** Width of the refracting rim, in px. */
  bezel?: number;
  /** How far the rim bends the backdrop, in px. */
  strength?: number;
  /** Extra frost on top of the refraction, in px. */
  blur?: number;
  tint?: "clear" | "regular" | "frosted" | "strong" | "accent";
  interactive?: boolean;
  children?: ReactNode;
  type?: "button" | "submit";
  disabled?: boolean;
};

/**
 * Signature glass surface: real refraction (SVG displacement inside
 * backdrop-filter), a tint layer, and a specular rim. Use it for a few key
 * surfaces (tab bar, Pick button, modals); use the cheaper `.glass` class for
 * everything else.
 */
export function LiquidGlass({
  as = "div",
  radius = 28,
  bezel = 18,
  strength = 48,
  blur = 1.5,
  tint = "regular",
  interactive = false,
  className = "",
  style,
  children,
  ...rest
}: Props) {
  const ref = useRef<HTMLElement>(null);
  const filterId = "lg" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const [size, setSize] = useState({ w: 0, h: 0 });
  const { settings } = useApp();
  const refraction = refractionSupported && settings.refraction && !settings.reduceTransparency;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !refraction) return;
    let frame = 0;
    const ro = new ResizeObserver(([entry]) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const box = entry.borderBoxSize?.[0];
        const w = Math.round(box ? box.inlineSize : entry.contentRect.width);
        const h = Math.round(box ? box.blockSize : entry.contentRect.height);
        setSize((s) => (s.w === w && s.h === h ? s : { w, h }));
      });
    });
    ro.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
    };
  }, [refraction]);

  const map = useMemo(
    () => (refraction && size.w > 0 && size.h > 0 ? displacementMap(size.w, size.h, radius, bezel) : ""),
    [refraction, size.w, size.h, radius, bezel],
  );

  const refractStyle: CSSProperties | undefined = map
    ? {
        backdropFilter: `url(#${filterId}) blur(${blur}px) saturate(1.8) brightness(1.04)`,
      }
    : undefined;

  const classes = [
    "liquid-glass",
    `lg-tint-${tint}`,
    interactive ? "lg-interactive" : "",
    map ? "lg-refracting" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return createElement(
    as,
    {
      ref,
      className: classes,
      style: { "--lg-radius": `${radius}px`, ...style } as CSSProperties,
      ...rest,
    },
    map ? (
      <svg className="lg-defs" aria-hidden="true" width="0" height="0">
        <filter
          id={filterId}
          x="0"
          y="0"
          width={size.w}
          height={size.h}
          filterUnits="userSpaceOnUse"
          primitiveUnits="userSpaceOnUse"
          colorInterpolationFilters="sRGB"
        >
          <feImage href={map} x="0" y="0" width={size.w} height={size.h} preserveAspectRatio="none" result="map" />
          <feDisplacementMap in="SourceGraphic" in2="map" scale={strength} xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </svg>
    ) : null,
    <span className="lg-refract" style={refractStyle} aria-hidden="true" />,
    <span className="lg-tint" aria-hidden="true" />,
    <span className="lg-shine" aria-hidden="true" />,
    <span className="lg-content">{children}</span>,
  );
}
