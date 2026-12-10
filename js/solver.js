// Nonogramm-Logik ohne DOM (auch in Node testbar):
// Hinweise berechnen, einzelne Zeilen lösen, ganze Rätsel per Zeilenlogik lösen und Tipps finden.
//
// Zellzustände im Spielfeld und im Solver:
export const UNKNOWN = 0; // noch offen
export const FILLED = 1; // gefüllt (Pixel leuchtet)
export const EMPTY = 2; // sicher leer (Kreuz)

/** Blocklängen einer Lösungszeile: [1,1,0,1] → [2,1]. Eine leere Zeile ergibt []. */
export function lineClue(cells) {
  const out = [];
  let run = 0;
  for (const c of cells) {
    if (c === 1 || c === FILLED) run++;
    else if (run) {
      out.push(run);
      run = 0;
    }
  }
  if (run) out.push(run);
  return out;
}

/** Zeilen- und Spaltenhinweise für ein Lösungsraster (Array aus 0/1, zeilenweise). */
export function cluesFromGrid(grid, w, h) {
  const rows = [];
  const cols = [];
  for (let y = 0; y < h; y++) rows.push(lineClue(grid.slice(y * w, y * w + w)));
  for (let x = 0; x < w; x++) {
    const col = [];
    for (let y = 0; y < h; y++) col.push(grid[y * w + x]);
    cols.push(lineClue(col));
  }
  return { rows, cols };
}

/**
 * Löst eine einzelne Zeile so weit wie möglich (vollständige Zeilenlogik).
 * Idee: Für jede Zelle wird geprüft, ob sie in IRGENDEINER gültigen Anordnung der Blöcke
 * gefüllt bzw. leer sein kann. Ist nur eines davon möglich, steht die Zelle fest.
 * Laufzeit O(n·k) über zwei dynamische Programme (rückwärts: „passt der Rest noch?“,
 * vorwärts: „ist dieser Zustand erreichbar?“).
 *
 * @param {number[]} clue  Blocklängen der Zeile
 * @param {ArrayLike<number>} line  aktueller Stand (UNKNOWN / FILLED / EMPTY)
 * @returns {Uint8Array|null}  neuer Stand oder null, wenn die Zeile widersprüchlich ist
 */
export function solveLine(clue, line) {
  const n = line.length;
  const k = clue.length;
  const W = k + 1;

  // Präfixsummen: leere Zellen links von i, gefüllte Zellen ab i
  const emptyPre = new Int32Array(n + 1);
  const filledSuf = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) emptyPre[i + 1] = emptyPre[i] + (line[i] === EMPTY ? 1 : 0);
  for (let i = n - 1; i >= 0; i--) filledSuf[i] = filledSuf[i + 1] + (line[i] === FILLED ? 1 : 0);

  // Kann Block j bei Position i beginnen? (keine leere Zelle darin, danach keine gefüllte)
  const fits = (i, j) => {
    const e = i + clue[j];
    return e <= n && emptyPre[e] - emptyPre[i] === 0 && (e === n || line[e] !== FILLED);
  };
  const after = (i, j) => {
    const e = i + clue[j];
    return e === n ? n : e + 1; // nach dem Block folgt eine Lücke (ausser am Zeilenende)
  };

  // F[i][j] = die Blöcke j..k-1 lassen sich in den Zellen i..n-1 unterbringen
  const F = new Uint8Array((n + 1) * W);
  for (let i = n; i >= 0; i--) {
    for (let j = k; j >= 0; j--) {
      let ok = 0;
      if (j === k) ok = filledSuf[i] === 0 ? 1 : 0;
      else if (i < n) {
        if (line[i] !== FILLED && F[(i + 1) * W + j]) ok = 1;
        else if (fits(i, j) && F[after(i, j) * W + j + 1]) ok = 1;
      }
      F[i * W + j] = ok;
    }
  }
  if (!F[0]) return null;

  // Vorwärts: alle erreichbaren Zustände durchgehen und markieren, was möglich ist
  const R = new Uint8Array((n + 1) * W);
  const canFill = new Uint8Array(n);
  const canEmpty = new Uint8Array(n);
  R[0] = 1;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= k; j++) {
      const s = i * W + j;
      if (!R[s] || !F[s]) continue;
      if (line[i] !== FILLED && F[(i + 1) * W + j]) {
        canEmpty[i] = 1;
        R[(i + 1) * W + j] = 1;
      }
      if (j < k && fits(i, j)) {
        const nx = after(i, j);
        if (F[nx * W + j + 1]) {
          const e = i + clue[j];
          for (let x = i; x < e; x++) canFill[x] = 1;
          if (e < n) canEmpty[e] = 1;
          R[nx * W + j + 1] = 1;
        }
      }
    }
  }

  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (canFill[i] && !canEmpty[i]) out[i] = FILLED;
    else if (canEmpty[i] && !canFill[i]) out[i] = EMPTY;
    else if (!canFill[i] && !canEmpty[i]) return null;
    else out[i] = UNKNOWN;
  }
  return out;
}

/**
 * Löst ein ganzes Rätsel nur mit Zeilenlogik (kein Raten, kein Backtracking).
 * status: 'solved' (eindeutig und ohne Raten lösbar), 'stuck' (Logik reicht nicht) oder 'contradiction'.
 */
export function solveGrid(rows, cols, init = null) {
  const h = rows.length;
  const w = cols.length;
  const g = init ? Uint8Array.from(init) : new Uint8Array(w * h);
  const dirtyR = new Uint8Array(h).fill(1);
  const dirtyC = new Uint8Array(w).fill(1);
  const rowBuf = new Uint8Array(w);
  const colBuf = new Uint8Array(h);
  let steps = 0;

  for (;;) {
    let any = false;
    for (let y = 0; y < h; y++) {
      if (!dirtyR[y]) continue;
      dirtyR[y] = 0;
      any = true;
      for (let x = 0; x < w; x++) rowBuf[x] = g[y * w + x];
      const r = solveLine(rows[y], rowBuf);
      if (!r) return { status: 'contradiction', grid: g, steps };
      for (let x = 0; x < w; x++) {
        if (r[x] !== g[y * w + x]) {
          g[y * w + x] = r[x];
          dirtyC[x] = 1;
        }
      }
      steps++;
    }
    for (let x = 0; x < w; x++) {
      if (!dirtyC[x]) continue;
      dirtyC[x] = 0;
      any = true;
      for (let y = 0; y < h; y++) colBuf[y] = g[y * w + x];
      const r = solveLine(cols[x], colBuf);
      if (!r) return { status: 'contradiction', grid: g, steps };
      for (let y = 0; y < h; y++) {
        if (r[y] !== g[y * w + x]) {
          g[y * w + x] = r[y];
          dirtyR[y] = 1;
        }
      }
      steps++;
    }
    if (!any) break;
  }
  const solved = g.every((v) => v !== UNKNOWN);
  return { status: solved ? 'solved' : 'stuck', grid: g, steps };
}

/** Prüft, ob die gefüllten Zellen einer Zeile genau den Hinweis ergeben (für Abhaken/Auto-Kreuze). */
export function lineSatisfied(clue, line) {
  const got = lineClue(Array.from(line, (v) => (v === FILLED ? 1 : 0)));
  return got.length === clue.length && got.every((v, i) => v === clue[i]);
}

/**
 * Schlauer Tipp: zuerst Fehler aufdecken, sonst die Zeile oder Spalte zeigen,
 * aus der jetzt logisch etwas folgt (inklusive der Zellen, die feststehen).
 * @param {{rows:number[][], cols:number[][], w:number, h:number, solution:ArrayLike<number>}} p
 * @param {ArrayLike<number>} state  Spielstand (UNKNOWN / FILLED / EMPTY)
 */
export function findHint(p, state) {
  const { rows, cols, w, h, solution } = p;
  // 1) Fehler: gefüllt, obwohl leer – oder Kreuz auf einem Lösungspixel
  const wrong = [];
  for (let i = 0; i < w * h; i++) {
    if (state[i] === FILLED && !solution[i]) wrong.push(i);
    else if (state[i] === EMPTY && solution[i]) wrong.push(i);
  }
  if (wrong.length) return { type: 'error', cells: wrong };

  // 2) Linie mit den meisten neuen Erkenntnissen suchen
  let best = null;
  const consider = (axis, index, clue, cellsIdx) => {
    const cur = cellsIdx.map((i) => state[i]);
    const r = solveLine(clue, cur);
    if (!r) return;
    const found = [];
    for (let t = 0; t < cellsIdx.length; t++) {
      if (cur[t] === UNKNOWN && r[t] !== UNKNOWN) found.push({ i: cellsIdx[t], v: r[t] });
    }
    if (!found.length) return;
    // gefüllte Erkenntnisse sind für Spielende wertvoller als reine Kreuze
    const score = found.filter((f) => f.v === FILLED).length * 2 + found.length;
    if (!best || score > best.score) best = { type: 'deduce', axis, index, cells: found, score };
  };
  for (let y = 0; y < h; y++) consider('row', y, rows[y], Array.from({ length: w }, (_, x) => y * w + x));
  for (let x = 0; x < w; x++) consider('col', x, cols[x], Array.from({ length: h }, (_, y) => y * w + x));
  return best || { type: 'none' };
}
