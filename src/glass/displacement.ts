/**
 * Builds the displacement map that gives a glass surface its refraction.
 *
 * The map is a rounded rectangle the size of the element. Inside a band
 * ("bezel") along the edge, each pixel stores a vector pointing towards the
 * centre: red = x, green = y, 128 = no shift. `feDisplacementMap` then samples
 * the backdrop from further inside the shape, so content near the rim looks
 * bent and magnified, like light through the thick edge of a lens.
 */
const cache = new Map<string, string>();

export function displacementMap(width: number, height: number, radius: number, bezel: number): string {
  // Large surfaces are rendered at reduced resolution: the map is smooth, and
  // feImage stretches it back to full size.
  const res = Math.min(1, 480 / Math.max(width, height));
  const w = Math.max(2, Math.round(width * res));
  const h = Math.max(2, Math.round(height * res));
  const r = Math.min(radius * res, w / 2, h / 2);
  const b = Math.max(1, Math.min(bezel * res, w / 2, h / 2));
  const key = `${w}x${h}r${r.toFixed(1)}b${b.toFixed(1)}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  const img = ctx.createImageData(w, h);
  const data = img.data;
  const hw = w / 2;
  const hh = h / 2;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x + 0.5 - hw;
      const py = y + 0.5 - hh;
      const qx = Math.abs(px) - (hw - r);
      const qy = Math.abs(py) - (hh - r);
      const ox = Math.max(qx, 0);
      const oy = Math.max(qy, 0);
      const outside = Math.hypot(ox, oy);
      // Signed distance to the rounded-rect edge, positive inside.
      const depth = r - outside - Math.min(Math.max(qx, qy), 0);
      let red = 128;
      let green = 128;
      if (depth > 0 && depth < b) {
        let nx: number;
        let ny: number;
        if (qx > 0 && qy > 0 && outside > 0) {
          nx = ox / outside;
          ny = oy / outside;
        } else if (qx > qy) {
          nx = 1;
          ny = 0;
        } else {
          nx = 0;
          ny = 1;
        }
        nx *= Math.sign(px) || 1;
        ny *= Math.sign(py) || 1;
        // Convex profile: strongest bend right at the rim, easing to flat glass.
        const t = 1 - depth / b;
        const mag = t * t * (3 - 2 * t);
        red = 128 - nx * mag * 127;
        green = 128 - ny * mag * 127;
      }
      const i = (y * w + x) * 4;
      data[i] = red;
      data[i + 1] = green;
      data[i + 2] = 128;
      data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const url = canvas.toDataURL("image/png");
  if (cache.size > 64) cache.clear();
  cache.set(key, url);
  return url;
}

/** SVG filters inside `backdrop-filter` only render in Chromium (WebView2 on Windows). */
export const refractionSupported =
  typeof navigator !== "undefined" && /Chrome\/|Edg\//.test(navigator.userAgent);
