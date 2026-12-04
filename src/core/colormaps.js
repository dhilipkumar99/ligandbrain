/** Perceptually uniform colormaps (matplotlib stops) sampled into 256-entry RGB LUTs. */

const STOPS = {
  magma: ['#000004', '#1c1044', '#4f127b', '#812581', '#b5367a', '#e55964', '#fb8761', '#fec287', '#fcfdbf'],
  viridis: ['#440154', '#482878', '#3e4989', '#31688e', '#26828e', '#1f9e89', '#35b779', '#6ece58', '#fde725'],
  cividis: ['#00224e', '#123570', '#3b496c', '#575d6d', '#707173', '#8a8678', '#a59c74', '#c3b369', '#fee838'],
};

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

export function buildLUT(stops, n = 256) {
  const cols = stops.map(hex);
  const lut = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 1) {
    const t = (i / (n - 1)) * (cols.length - 1);
    const k = Math.min(cols.length - 2, Math.floor(t));
    const f = t - k;
    for (let c = 0; c < 3; c += 1) lut[i * 3 + c] = cols[k][c] * (1 - f) + cols[k + 1][c] * f;
  }
  return lut;
}

/** Single-hue ramp from dim to a system colour (used for "system colour" mode). */
export function hueLUT(color) {
  const [r, g, b] = hex(color);
  return buildLUT([
    '#1b2233',
    `#${[r, g, b].map((x) => Math.round(x * 140).toString(16).padStart(2, '0')).join('')}`,
    color,
    '#ffffff',
  ]);
}

export const COLORMAPS = Object.fromEntries(Object.entries(STOPS).map(([k, v]) => [k, buildLUT(v)]));

export function lutCss(lut, steps = 12) {
  const parts = [];
  for (let i = 0; i < steps; i += 1) {
    const j = Math.round((i / (steps - 1)) * 255) * 3;
    parts.push(`rgb(${(lut[j] * 255) | 0},${(lut[j + 1] * 255) | 0},${(lut[j + 2] * 255) | 0})`);
  }
  return `linear-gradient(90deg, ${parts.join(',')})`;
}
