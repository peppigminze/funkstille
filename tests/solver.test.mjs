// Logik-Tests (Node, ohne Browser): npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lineClue, cluesFromGrid, solveLine, solveGrid, findHint, lineSatisfied, UNKNOWN, FILLED, EMPTY } from '../js/solver.js';
import { generateGlyph, todayKey } from '../js/generator.js';
import { MOTIFS, CHANNELS } from '../js/motifs.js';

const U = UNKNOWN;
const F = FILLED;
const E = EMPTY;

test('Hinweise aus einer Zeile', () => {
  assert.deepEqual(lineClue([1, 1, 0, 1]), [2, 1]);
  assert.deepEqual(lineClue([0, 0, 0]), []);
  assert.deepEqual(lineClue([1, 1, 1]), [3]);
});

test('Zeilenlogik: Überlappung in der Mitte', () => {
  // 4 in 5 Feldern → die mittleren drei stehen fest
  assert.deepEqual(Array.from(solveLine([4], [U, U, U, U, U])), [U, F, F, F, U]);
  // 5 in 5 Feldern → alles gefüllt
  assert.deepEqual(Array.from(solveLine([5], [U, U, U, U, U])), [F, F, F, F, F]);
  // leere Zeile → alles leer
  assert.deepEqual(Array.from(solveLine([], [U, U, U])), [E, E, E]);
});

test('Zeilenlogik: Kreuze und bekannte Felder werden genutzt', () => {
  // 1 1 mit Kreuzen am Rand: nur #.# passt in die Mitte
  assert.deepEqual(Array.from(solveLine([1, 1], [E, U, U, U, E])), [E, F, E, F, E]);
  // 2 mit gefülltem Feld ganz links → zweites Feld gefüllt, Rest leer
  assert.deepEqual(Array.from(solveLine([2], [F, U, U, U])), [F, F, E, E]);
});

test('Zeilenlogik erkennt Widersprüche', () => {
  assert.equal(solveLine([3], [U, E, U, E, U]), null);
  assert.equal(solveLine([1], [F, U, F]), null);
});

test('alle Motive sind ohne Raten eindeutig lösbar', () => {
  for (const m of MOTIFS) {
    assert.equal(m.grid.length, m.w * m.h, `${m.id}: Rastergrösse`);
    assert.ok(CHANNELS.some((c) => c.size === m.w), `${m.id}: Kanal`);
    const { rows, cols } = cluesFromGrid(m.grid, m.w, m.h);
    const r = solveGrid(rows, cols);
    assert.equal(r.status, 'solved', `${m.id} muss per Logik lösbar sein`);
    assert.deepEqual(Array.from(r.grid, (v) => (v === F ? 1 : 0)), m.grid, `${m.id}: Lösung stimmt`);
  }
});

test('Motiv-IDs sind eindeutig', () => {
  const ids = MOTIFS.map((m) => m.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('Glyphen: deterministisch, symmetrisch und lösbar', () => {
  for (const size of [5, 10, 15]) {
    for (let i = 0; i < 25; i++) {
      const a = generateGlyph(size, size, `t:${size}:${i}`);
      const b = generateGlyph(size, size, `t:${size}:${i}`);
      assert.deepEqual(a.grid, b.grid, 'gleicher Seed → gleiches Rätsel');
      assert.ok(a.attempts > 0, 'kein Notfall-Muster');
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) assert.equal(a.grid[y * size + x], a.grid[y * size + (size - 1 - x)], 'spiegelsymmetrisch');
      }
      assert.equal(solveGrid(a.rows, a.cols).status, 'solved');
    }
  }
});

test('Tagesrätsel-Schlüssel', () => {
  assert.equal(todayKey(new Date(2026, 11, 10)), '2026-12-10');
  assert.equal(todayKey(new Date(2027, 0, 5)), '2027-01-05');
});

test('Tipp: meldet Fehler zuerst, sonst eine logische Folgerung', () => {
  const m = MOTIFS.find((x) => x.id === 'herz');
  const { rows, cols } = cluesFromGrid(m.grid, m.w, m.h);
  const p = { rows, cols, w: m.w, h: m.h, solution: m.grid };
  const state = new Uint8Array(25);
  // leeres Feld: Zeilen mit 5 sind sofort ableitbar
  const h1 = findHint(p, state);
  assert.equal(h1.type, 'deduce');
  assert.ok(h1.cells.every((c) => m.grid[c.i] === (c.v === F ? 1 : 0)), 'Folgerungen stimmen mit der Lösung überein');
  // falsches Feld → Fehler
  state[0] = F;
  const h2 = findHint(p, state);
  assert.equal(h2.type, 'error');
  assert.deepEqual(h2.cells, [0]);
});

test('Zeile erfüllt?', () => {
  assert.equal(lineSatisfied([2, 1], [F, F, E, F, U]), true);
  assert.equal(lineSatisfied([2, 1], [F, F, F, U, U]), false);
});
