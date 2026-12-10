// Prozedurale Rätsel („Glyphen“): spiegelsymmetrische Pixelwesen wie aus einem fremden Funkspruch.
// Jede Glyphe wird erst ausgegeben, wenn der Solver sie OHNE Raten eindeutig lösen kann.
import { cluesFromGrid, solveGrid } from './solver.js';

/** FNV-1a-Hash für Seeds aus Text (z. B. Datum). */
export function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Kleiner, schneller Zufallsgenerator mit Seed (mulberry32). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Lokales Datum als YYYY-MM-DD (Tagesrätsel wechselt um Mitternacht Ortszeit). */
export function todayKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const SYLL = ['KA', 'VO', 'RI', 'XE', 'LU', 'NO', 'TA', 'ZE', 'MI', 'QU', 'SO', 'DA', 'YR', 'FE'];

/** Funkcode-Name für eine Glyphe, z. B. „Signal VO-47“. */
export function glyphName(seedStr) {
  const r = rng(hashString(`name:${seedStr}`));
  const a = SYLL[Math.floor(r() * SYLL.length)];
  const n = String(10 + Math.floor(r() * 90));
  return `Signal ${a}-${n}`;
}

/**
 * Erzeugt eine eindeutig lösbare, spiegelsymmetrische Glyphe.
 * @param {number} w  Breite
 * @param {number} h  Höhe
 * @param {string} seedStr  gleicher Seed → gleiches Rätsel (Tagesrätsel für alle gleich)
 * @returns {{w:number,h:number,grid:number[],rows:number[][],cols:number[][],attempts:number}}
 */
export function generateGlyph(w, h, seedStr) {
  const half = Math.ceil(w / 2);
  for (let attempt = 0; attempt < 800; attempt++) {
    const r = rng(hashString(`${seedStr}#${attempt}`));
    const density = 0.46 + r() * 0.14;
    // 1) linke Hälfte zufällig, rechte gespiegelt
    let g = new Array(w * h).fill(0);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < half; x++) {
        const v = r() < density ? 1 : 0;
        g[y * w + x] = v;
        g[y * w + (w - 1 - x)] = v;
      }
    }
    // 2) ein Glättungsschritt (zelluläre Automaten) macht aus Rauschen zusammenhängende Formen
    g = smooth(g, w, h);
    // 3) zu leer/zu voll oder zu viele leere Linien → verwerfen
    const filled = g.reduce((a, b) => a + b, 0);
    const ratio = filled / (w * h);
    if (ratio < 0.38 || ratio > 0.72) continue;
    const { rows, cols } = cluesFromGrid(g, w, h);
    const emptyLines = rows.filter((c) => c.length === 0).length + cols.filter((c) => c.length === 0).length;
    if (emptyLines > Math.max(1, Math.floor((w + h) / 10))) continue;
    // Zu einfache Klötze verwerfen: im Schnitt sollen Linien mehrere Blöcke haben
    const blocks = rows.reduce((a, c) => a + c.length, 0) + cols.reduce((a, c) => a + c.length, 0);
    if (blocks < (w + h) * (w <= 5 ? 1.25 : 1.75)) continue;
    // 4) nur Glyphen, die per Logik eindeutig lösbar sind
    if (solveGrid(rows, cols).status !== 'solved') continue;
    return { w, h, grid: g, rows, cols, attempts: attempt + 1 };
  }
  // Sollte praktisch nie passieren; zur Sicherheit ein einfaches, lösbares Muster
  const g = Array.from({ length: w * h }, (_, i) => ((i % w) + Math.floor(i / w)) % 3 === 0 ? 1 : 0);
  const { rows, cols } = cluesFromGrid(g, w, h);
  return { w, h, grid: g, rows, cols, attempts: -1 };
}

function smooth(g, w, h) {
  const out = g.slice();
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const xx = x + dx;
          const yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < w && yy < h) n += g[yy * w + xx];
        }
      }
      // Regel: fast umzingelt → füllen, fast allein → leeren, sonst bleibt die Zelle
      if (n >= 6) out[y * w + x] = 1;
      else if (n <= 1) out[y * w + x] = 0;
    }
  }
  return out;
}
