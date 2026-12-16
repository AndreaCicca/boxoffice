function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function rgbToHsl(r, g, b) {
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
  let h;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return { h: h / 6, s, l };
}

function hslToRgb(h, s, l) {
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const hue2rgb = (p, q, t) => {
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

function rgbToHex(r, g, b) {
  return `#${[r, g, b]
    .map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0'))
    .join('')}`;
}

function tuneWashColor(r, g, b) {
  const { h, s, l } = rgbToHsl(r, g, b);
  // Keep atmospheric watercolor washes luminous and chromatic on warm white paper
  const tunedS = clamp(s * 1.15, 0.36, 0.82);
  const tunedL = clamp(l, 0.44, 0.66);
  const [nr, ng, nb] = hslToRgb(h, tunedS, tunedL);
  return rgbToHex(nr, ng, nb);
}

function makeInkAccent(r, g, b) {
  const { h, s, l } = rgbToHsl(r, g, b);
  const [nr, ng, nb] = hslToRgb(h, clamp(s, 0.32, 0.78), clamp(l, 0.24, 0.42));
  return rgbToHex(nr, ng, nb);
}

function colorDistance(a, b) {
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

/**
 * Deterministic tasteful editorial fallback palette when a poster is missing or grayscale.
 * @param {string} title
 * @returns {{ primary: string, secondary: string, inkAccent: string }}
 */
export function fallbackPaletteForTitle(title = '') {
  const presets = [
    { primary: '#C8553D', secondary: '#E09F3E', inkAccent: '#8F3220' },
    { primary: '#2F6F8F', secondary: '#C46D5E', inkAccent: '#1E4C63' },
    { primary: '#487A5B', secondary: '#D49A45', inkAccent: '#2B513A' },
    { primary: '#7A549E', secondary: '#D9725B', inkAccent: '#52346E' },
    { primary: '#B87333', secondary: '#4C7A8C', inkAccent: '#7C4B1D' },
    { primary: '#B84357', secondary: '#557B83', inkAccent: '#7E2837' }
  ];
  let hash = 0;
  for (let i = 0; i < title.length; i += 1) {
    hash = (hash * 31 + title.charCodeAt(i)) >>> 0;
  }
  return presets[hash % presets.length];
}

/**
 * Load a CORS-enabled poster image into an offscreen canvas and extract primary/secondary colors.
 * @param {string} imageUrl
 * @param {string} titleFallback
 * @returns {Promise<{ primary: string, secondary: string, inkAccent: string }>}
 */
export function extractPaletteFromImage(imageUrl, titleFallback = '') {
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

        const buckets = new Map();
        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3];
          if (a < 180) continue;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];

          const { s, l } = rgbToHsl(r, g, b);
          if (l < 0.14 || l > 0.90) continue;
          if (s < 0.12) continue;

          // Quantize into 24-step RGB buckets
          const qr = Math.round(r / 24) * 24;
          const qg = Math.round(g / 24) * 24;
          const qb = Math.round(b / 24) * 24;
          const key = `${qr},${qg},${qb}`;

          const entry = buckets.get(key) || { rSum: 0, gSum: 0, bSum: 0, count: 0, satSum: 0 };
          entry.rSum += r;
          entry.gSum += g;
          entry.bSum += b;
          entry.satSum += s;
          entry.count += 1;
          buckets.set(key, entry);
        }

        if (buckets.size === 0) {
          resolve(fallbackPaletteForTitle(titleFallback));
          return;
        }

        const scored = [...buckets.values()]
          .map((entry) => {
            const r = entry.rSum / entry.count;
            const g = entry.gSum / entry.count;
            const b = entry.bSum / entry.count;
            const avgSat = entry.satSum / entry.count;
            return {
              r,
              g,
              b,
              score: entry.count * (0.35 + avgSat * 1.45)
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

        let secondary;
        if (second) {
          secondary = tuneWashColor(second.r, second.g, second.b);
        } else {
          const { h, s, l } = rgbToHsl(first.r, first.g, first.b);
          const [sr, sg, sb] = hslToRgb((h + 0.12) % 1, clamp(s * 0.9, 0.3, 0.78), clamp(l + 0.08, 0.48, 0.68));
          secondary = rgbToHex(sr, sg, sb);
        }

        resolve({ primary, secondary, inkAccent });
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
