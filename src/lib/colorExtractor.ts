import { fallbackPastelPalette } from '@carta/core/atmosphere.ts';
import type { ColorPalette } from '../types/boxoffice.ts';

interface HslColor {
  h: number;
  s: number;
  l: number;
}

interface RgbColor {
  r: number;
  g: number;
  b: number;
}

interface ColorBucket {
  rSum: number;
  gSum: number;
  bSum: number;
  count: number;
  satSum: number;
  lSum: number;
}

interface ScoredColor extends RgbColor {
  score: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function rgbToHsl(r: number, g: number, b: number): HslColor {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) {
    return { h: 0, s: 0, l };
  }
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return { h: h / 6, s, l };
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const hue2rgb = (p: number, q: number, t: number): number => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255)
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b]
    .map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0'))
    .join('')}`;
}

function tuneWashColor(r: number, g: number, b: number): string {
  const { h, s, l } = rgbToHsl(r, g, b);
  // Harmonize extracted poster colors into soft pastel washes on warm archival paper
  const tunedS = clamp(s * 0.92, 0.42, 0.72);
  const tunedL = clamp(l * 0.7 + 0.24, 0.62, 0.78);
  const [nr, ng, nb] = hslToRgb(h, tunedS, tunedL);
  return rgbToHex(nr, ng, nb);
}

function makeInkAccent(r: number, g: number, b: number): string {
  const { h, s, l } = rgbToHsl(r, g, b);
  const [nr, ng, nb] = hslToRgb(h, clamp(s * 0.95, 0.36, 0.68), clamp(l, 0.28, 0.42));
  return rgbToHex(nr, ng, nb);
}

function makeLightAccent(r: number, g: number, b: number): string {
  const { h, s, l } = rgbToHsl(r, g, b);
  const [nr, ng, nb] = hslToRgb(h, clamp(s * 0.95, 0.46, 0.78), clamp(l + 0.2, 0.72, 0.84));
  return rgbToHex(nr, ng, nb);
}

function colorDistance(a: RgbColor, b: RgbColor): number {
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

/**
 * Deterministic pastel editorial fallback palette when a poster is missing or grayscale.
 */
export function fallbackPaletteForTitle(title = ''): ColorPalette {
  return fallbackPastelPalette(title);
}

/**
 * Load a CORS-enabled poster image into an offscreen canvas and extract primary/secondary pastel colors.
 */
export function extractPaletteFromImage(
  imageUrl: string,
  titleFallback = ''
): Promise<ColorPalette> {
  if (!imageUrl || typeof document === 'undefined') {
    return Promise.resolve(fallbackPaletteForTitle(titleFallback));
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';

    img.onload = () => {
      try {
        const w = 48;
        const h = 72;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(fallbackPaletteForTitle(titleFallback));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const { data } = ctx.getImageData(0, 0, w, h);

        const buckets = new Map<string, ColorBucket>();
        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3];
          if (a < 180) continue;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];

          const { s, l } = rgbToHsl(r, g, b);
          if (l < 0.14 || l > 0.9) continue;
          if (s < 0.12) continue;

          const qr = Math.round(r / 24) * 24;
          const qg = Math.round(g / 24) * 24;
          const qb = Math.round(b / 24) * 24;
          const key = `${qr},${qg},${qb}`;

          const entry = buckets.get(key) || {
            rSum: 0,
            gSum: 0,
            bSum: 0,
            count: 0,
            satSum: 0,
            lSum: 0
          };
          entry.rSum += r;
          entry.gSum += g;
          entry.bSum += b;
          entry.satSum += s;
          entry.lSum += l;
          entry.count += 1;
          buckets.set(key, entry);
        }

        if (buckets.size === 0) {
          resolve(fallbackPaletteForTitle(titleFallback));
          return;
        }

        const scored: ScoredColor[] = [...buckets.values()]
          .map((entry) => {
            const r = entry.rSum / entry.count;
            const g = entry.gSum / entry.count;
            const b = entry.bSum / entry.count;
            const avgSat = entry.satSum / entry.count;
            const avgL = entry.lSum / entry.count;
            const lightWeight = clamp(1.15 - Math.abs(avgL - 0.5) * 1.4, 0.35, 1.15);
            return {
              r,
              g,
              b,
              score: entry.count * (0.2 + Math.pow(avgSat, 1.35) * 2.2) * lightWeight
            };
          })
          .sort((a, b) => b.score - a.score);

        const first = scored[0];
        const second =
          scored.find((c) => colorDistance(first, c) >= 72) ||
          scored.find((c) => colorDistance(first, c) >= 42) ||
          null;

        const primary = tuneWashColor(first.r, first.g, first.b);
        const inkAccent = makeInkAccent(first.r, first.g, first.b);
        const lightAccent = makeLightAccent(first.r, first.g, first.b);

        let secondary: string;
        if (second) {
          secondary = tuneWashColor(second.r, second.g, second.b);
        } else {
          const { h, s, l } = rgbToHsl(first.r, first.g, first.b);
          const [sr, sg, sb] = hslToRgb(
            (h + 0.14) % 1,
            clamp(s * 0.9, 0.4, 0.72),
            clamp(l * 0.7 + 0.26, 0.64, 0.8)
          );
          secondary = rgbToHex(sr, sg, sb);
        }

        resolve({ primary, secondary, inkAccent, lightAccent });
      } catch {
        resolve(fallbackPaletteForTitle(titleFallback));
      }
    };

    img.onerror = () => {
      resolve(fallbackPaletteForTitle(titleFallback));
    };

    img.src = imageUrl;
  });
}
