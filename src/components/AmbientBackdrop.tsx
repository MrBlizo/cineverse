import { useEffect, useState } from "react";
import { useApp } from "../state/AppContext";

/**
 * Full-window colour field behind everything: a heavily blurred copy of the
 * featured artwork plus slow drifting light blobs. Glass surfaces refract it.
 */
export function AmbientBackdrop() {
  const { ambient } = useApp();
  const [layers, setLayers] = useState<{ src: string; key: number }[]>([]);

  useEffect(() => {
    if (!ambient) return;
    setLayers((l) => [...l.slice(-1), { src: ambient, key: Date.now() }]);
  }, [ambient]);

  return (
    <div className="ambient" aria-hidden="true">
      <div className="blob b1" />
      <div className="blob b2" />
      <div className="blob b3" />
      {layers.map((l) => (
        <img key={l.key} src={l.src} alt="" className="ambient-img" />
      ))}
      <div className="ambient-scrim" />
    </div>
  );
}
