// funkstille – Nonogramm-Logikpuzzle · App-Steuerung
// Bildschirme, Spielrunde (Striche, Rückgängig, Tipps, Sieg), Speicherstände und Tutorial.
import { createStore } from './store.js';
import { createAudio } from './audio.js';
import { createSfx } from './sfx.js';
import { MOTIFS, CHANNELS, motifById } from './motifs.js';
import { generateGlyph, glyphName, todayKey } from './generator.js';
import { cluesFromGrid, UNKNOWN, FILLED, EMPTY, lineSatisfied, findHint } from './solver.js';
import { Board } from './board.js';
import { $, $$, el, icon, fmtTime, openOverlay, closeOverlay, topOverlay, toast, drawThumb } from './ui.js';

// ------------------------------------------------------------------
// Speicher & Einstellungen
// ------------------------------------------------------------------
const store = createStore('funkstille');
const settings = Object.assign({ muted: false, autoCross: true, assist: false, tutorialDone: false }, store.get('settings', {}));
const progress = store.get('progress', {}); // Schlüssel → { best, stars, solvedAt }
const saves = store.get('saves', {}); // Schlüssel → { s, t, hints, mistakes, at } (angefangene Rätsel)
const daily = Object.assign({ streak: 0, bestStreak: 0, last: null }, store.get('daily', {}));
const endless = Object.assign({ next: { 5: 0, 10: 0, 15: 0 }, current: {}, solved: { 5: 0, 10: 0, 15: 0 }, best: {} }, store.get('endless', {}));

const saveSettings = () => store.set('settings', settings);
const audio = createAudio({ muted: settings.muted });
const sfx = createSfx(audio);
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Zielzeit pro Grösse (für den dritten Stern) */
const PAR = { 5: 90_000, 10: 360_000, 15: 900_000 };
const MAX_STARS = MOTIFS.length * 3;

// ------------------------------------------------------------------
// Rätsel erzeugen
// ------------------------------------------------------------------
function channelOf(m) {
  return CHANNELS.find((c) => c.id === m.channel);
}

function fmtDay(day) {
  const [y, m, d] = day.split('-');
  return `${d}.${m}.${y}`;
}

function makePuzzle(kind, o) {
  if (kind === 'motif') {
    const m = motifById(o.id);
    const { rows, cols } = cluesFromGrid(m.grid, m.w, m.h);
    const idx = MOTIFS.filter((x) => x.channel === m.channel).indexOf(m) + 1;
    return { key: `m:${m.id}`, kind, id: m.id, title: m.name, code: `Funkspruch ${String(idx).padStart(2, '0')}`, subtitle: `${channelOf(m).name} · ${m.w}×${m.h}`, w: m.w, h: m.h, grid: m.grid, rows, cols };
  }
  if (kind === 'daily') {
    const g = generateGlyph(10, 10, `daily:${o.day}`);
    return { key: `d:${o.day}`, kind, day: o.day, title: glyphName(`daily:${o.day}`), subtitle: `Tagesrätsel · ${fmtDay(o.day)}`, ...g };
  }
  const seed = `endless:${o.size}:${o.n}`;
  const g = generateGlyph(o.size, o.size, seed);
  return { key: `e:${o.size}:${o.n}`, kind: 'endless', size: o.size, n: o.n, title: glyphName(seed), subtitle: `Rauschen · ${o.size}×${o.size} · #${o.n + 1}`, ...g };
}

// ------------------------------------------------------------------
// Bildschirme & Navigation (Zurück-Taste des Handys funktioniert)
// ------------------------------------------------------------------
const screens = {
  home: $('#scr-home'),
  archive: $('#scr-archive'),
  endless: $('#scr-endless'),
  game: $('#scr-game'),
};
let current = null;

function show(name, { push = true } = {}) {
  if (current === 'game' && name !== 'game') leaveGame();
  const same = current === name;
  for (const [k, node] of Object.entries(screens)) node.hidden = k !== name;
  current = name;
  // gleicher Bildschirm (z. B. nächstes Rätsel) → kein zusätzlicher Verlaufseintrag
  if (push && !same) history.pushState({ screen: name }, '', name === 'home' ? location.pathname + location.search : `#${name}`);
  if (name === 'home') renderHome();
  if (name === 'archive') renderArchive();
  if (name === 'endless') renderEndless();
  if (name !== 'game') window.scrollTo(0, 0);
  scope.toggle(name === 'home');
}

window.addEventListener('popstate', (e) => {
  let top;
  while ((top = topOverlay())) closeOverlay(top);
  const s = e.state?.screen || 'home';
  show(s === 'game' && !game ? 'home' : s, { push: false });
});

function goBack() {
  if (history.state?.screen && history.length > 1 && current !== 'home') history.back();
  else show('home');
}

// ------------------------------------------------------------------
// Start
// ------------------------------------------------------------------
function starsTotal() {
  return MOTIFS.reduce((a, m) => a + (progress[`m:${m.id}`]?.stars || 0), 0);
}

function renderHome() {
  const day = todayKey();
  const p = makePuzzle('daily', { day });
  const done = progress[p.key];
  const saved = saves[p.key];
  $('.js-daily-date').textContent = fmtDay(day);
  $('.js-daily-name').textContent = p.title;
  const thumb = $('.js-daily-thumb');
  drawThumb(thumb, p, done ? 'solved' : saved ? 'progress' : 'locked', saved ? decode(saved.s) : null, 7);
  const btn = $('.js-daily-play span');
  if (done) {
    $('.js-daily-status').textContent = `Entschlüsselt in ${fmtTime(done.best)} · morgen kommt ein neues Signal`;
    btn.textContent = 'Nochmal spielen';
  } else if (saved) {
    $('.js-daily-status').textContent = `Angefangen · ${fmtTime(saved.t)} · ${percent(decode(saved.s), p)} %`;
    btn.textContent = 'Fortsetzen';
  } else {
    $('.js-daily-status').textContent = '10×10 · für alle gleich · neu um Mitternacht';
    btn.textContent = 'Empfangen';
  }
  const streak = currentStreak();
  $('.js-daily-streak').textContent = streak ? `Serie: ${streak} ${streak === 1 ? 'Tag' : 'Tage'}${daily.bestStreak > streak ? ` · Rekord ${daily.bestStreak}` : ''}` : daily.bestStreak ? `Rekordserie: ${daily.bestStreak} Tage` : '';

  const solved = MOTIFS.filter((m) => progress[`m:${m.id}`]).length;
  $('.js-archive-count').textContent = solved ? `${solved} von ${MOTIFS.length} Motiven entschlüsselt` : `${MOTIFS.length} handgezeichnete Motive in drei Kanälen`;
  const es = endless.solved[5] + endless.solved[10] + endless.solved[15];
  $('.js-endless-count').textContent = es ? `${es} Glyphen entschlüsselt · endlos weiter` : 'Endlos neue Glyphen in drei Grössen';

  const tut = $('.js-tutorial');
  tut.hidden = settings.tutorialDone;
  tut.classList.toggle('is-hot', !settings.tutorialDone);
  $('.js-k-archive').textContent = settings.tutorialDone ? '01' : '02';
  $('.js-k-endless').textContent = settings.tutorialDone ? '02' : '03';

  const st = starsTotal();
  $('.js-signal-fill').style.width = `${(st / MAX_STARS) * 100}%`;
  $('.js-signal-text').textContent = `${st} / ${MAX_STARS} ★`;
}

/** Laufende Serie: zählt nur, wenn heute oder gestern gelöst wurde */
function currentStreak() {
  if (!daily.last) return 0;
  const today = todayKey();
  const y = new Date();
  y.setDate(y.getDate() - 1);
  return daily.last === today || daily.last === todayKey(y) ? daily.streak : 0;
}

$('.js-daily-play').addEventListener('click', () => {
  startGame(makePuzzle('daily', { day: todayKey() }));
});
$('.js-tutorial').addEventListener('click', () => startTutorial());
$$('[data-go]').forEach((b) => b.addEventListener('click', () => show(b.dataset.go)));
$$('[data-back]').forEach((b) => b.addEventListener('click', goBack));

// ------------------------------------------------------------------
// Funkarchiv
// ------------------------------------------------------------------
function miniStars(n) {
  const wrap = el('span', { class: 'mini-stars', 'aria-label': `${n} von 3 Sternen` });
  for (let i = 0; i < 3; i++) wrap.append(icon('star', i < n ? 'on' : ''));
  return wrap;
}

function renderArchive() {
  const list = $('#archive-list');
  list.replaceChildren();
  for (const ch of CHANNELS) {
    const items = MOTIFS.filter((m) => m.channel === ch.id);
    const solved = items.filter((m) => progress[`m:${m.id}`]).length;
    const sec = el('section', { class: 'channel' },
      el('div', { class: 'channel-head' },
        el('h2', {}, `${ch.name} · ${ch.title}`, el('small', {}, `${ch.size}×${ch.size}`)),
        el('span', { class: 'label' }, `${solved} / ${items.length}`)));
    const tiles = el('div', { class: 'tiles' });
    items.forEach((m, i) => {
      const key = `m:${m.id}`;
      const pr = progress[key];
      const sv = saves[key];
      const cv = el('canvas', { 'aria-hidden': 'true' });
      const name = pr ? m.name : `Funkspruch ${String(i + 1).padStart(2, '0')}`;
      const meta = pr
        ? el('span', { class: 'tile-meta' }, miniStars(pr.stars), fmtTime(pr.best))
        : sv
          ? el('span', { class: 'tile-meta' }, `läuft · ${percent(decode(sv.s), m)} %`)
          : el('span', { class: 'tile-meta' }, '???');
      const btn = el('button', {
        type: 'button',
        class: `tile${pr ? ' is-solved' : ''}`,
        'aria-label': pr ? `${m.name}, gelöst, Bestzeit ${fmtTime(pr.best)}` : `${name}, noch verschlüsselt`,
        onclick: () => startGame(makePuzzle('motif', { id: m.id })),
      }, cv, el('span', { class: 'tile-name' }, name), meta);
      tiles.append(btn);
      requestAnimationFrame(() => drawThumb(cv, m, pr ? 'solved' : sv ? 'progress' : 'locked', sv ? decode(sv.s) : null, i * 31 + m.w));
    });
    sec.append(tiles);
    list.append(sec);
  }
}

// ------------------------------------------------------------------
// Rauschen (endlos)
// ------------------------------------------------------------------
const SIZE_INFO = { 5: ['Kurz', 'zum Aufwärmen'], 10: ['Normal', 'eine Kaffeepause'], 15: ['Lang', 'für Geduldige'] };

function renderEndless() {
  const list = $('#endless-list');
  list.replaceChildren();
  for (const size of [5, 10, 15]) {
    const [name, sub] = SIZE_INFO[size];
    const cur = endless.current[size];
    const sv = cur != null ? saves[`e:${size}:${cur}`] : null;
    list.append(
      el('button', {
        type: 'button',
        class: 'size-card glass hud',
        onclick: () => startEndless(size),
      },
      el('span', { class: 'big' }, `${size}×${size}`),
      el('strong', {}, `${name} · ${sub}`),
      el('span', { class: 'row' }, el('span', {}, 'Entschlüsselt'), el('span', { class: 'mono' }, String(endless.solved[size] || 0))),
      el('span', { class: 'row' }, el('span', {}, 'Bestzeit'), el('span', { class: 'mono' }, endless.best[size] ? fmtTime(endless.best[size]) : '–')),
      el('span', { class: 'go' }, sv ? `FORTSETZEN · ${fmtTime(sv.t)} →` : 'NEUE GLYPHE →')),
    );
  }
}

function startEndless(size) {
  let n = endless.current[size];
  if (n == null) {
    n = endless.next[size] || 0;
    endless.current[size] = n;
    endless.next[size] = n + 1;
    store.set('endless', endless);
  }
  startGame(makePuzzle('endless', { size, n }));
}

// ------------------------------------------------------------------
// Spielrunde
// ------------------------------------------------------------------
let game = null;

const board = new Board($('#board'), {
  onPaint(indices) {
    if (!game) return;
    const i = indices[indices.length - 1];
    const v = game.state[i];
    if (v === FILLED) sfx.fill(i % game.p.w, Math.floor(i / game.p.w));
    else if (v === EMPTY) sfx.cross();
    else sfx.clear();
  },
  onStroke(changes) {
    commit(changes);
  },
});

const encode = (state) => Array.from(state).join('');
const decode = (s) => Uint8Array.from(String(s), (ch) => Number(ch) || 0);
function percent(state, p) {
  const total = p.grid.reduce((a, b) => a + b, 0) || 1;
  let ok = 0;
  for (let i = 0; i < p.grid.length; i++) if (p.grid[i] && state[i] === FILLED) ok++;
  return Math.round((ok / total) * 100);
}

function startGame(p, { tutorial = false } = {}) {
  const saved = tutorial ? null : saves[p.key];
  const state = new Uint8Array(p.w * p.h);
  if (saved?.s?.length === state.length) state.set(decode(saved.s));
  game = {
    p,
    state,
    elapsed: saved?.t || 0,
    runningSince: 0,
    won: false,
    hints: saved?.hints || 0,
    mistakes: saved?.mistakes || 0,
    undo: [],
    redo: [],
    doneRows: [],
    doneCols: [],
    tutorial: tutorial ? { step: 0 } : null,
  };
  show('game');
  $('.js-game-title').textContent = p.kind === 'motif' && !progress[p.key] && !tutorial ? p.code : p.title;
  $('.js-game-sub').textContent = tutorial ? 'Tutorial · 5×5' : p.subtitle;
  board.locked = false;
  board.load(p, state);
  updateDone();
  setTool(FILLED);
  updateButtons();
  resumeTimer();
  $('#coach').hidden = !tutorial;
  if (tutorial) tutorialUpdate();
  else board.setFocusLine(null);
  requestAnimationFrame(() => $('#board').focus({ preventScroll: true }));
  if (saved) toast(`Weiter, wo du aufgehört hast (${fmtTime(saved.t)}).`, { duration: 2400 });
}

function leaveGame() {
  if (!game) return;
  board.cancelStroke();
  pauseTimer();
  persist(true);
  $('#coach').hidden = true;
}

// ---------- Timer ----------
let tick = 0;
function resumeTimer() {
  if (!game || game.won || game.runningSince) return;
  game.runningSince = performance.now();
  clearInterval(tick);
  tick = setInterval(renderTimer, 250);
  renderTimer();
}
function pauseTimer() {
  if (!game || !game.runningSince) return;
  game.elapsed += performance.now() - game.runningSince;
  game.runningSince = 0;
  clearInterval(tick);
  renderTimer();
}
const elapsed = () => (game ? game.elapsed + (game.runningSince ? performance.now() - game.runningSince : 0) : 0);
function renderTimer() {
  $('.js-timer').textContent = fmtTime(elapsed());
}

// ---------- Speichern ----------
let saveTimer = 0;
function persist(now = false) {
  if (!game || game.won || game.tutorial) return;
  clearTimeout(saveTimer);
  const write = () => {
    if (!game || game.won) return;
    const any = game.state.some((v) => v !== UNKNOWN);
    if (any || game.elapsed > 5000) {
      saves[game.p.key] = { s: encode(game.state), t: Math.round(elapsed()), hints: game.hints, mistakes: game.mistakes, at: Date.now() };
    } else delete saves[game.p.key];
    // höchstens 24 angefangene Rätsel behalten (älteste fliegen raus)
    const keys = Object.keys(saves).sort((a, b) => saves[b].at - saves[a].at);
    for (const k of keys.slice(24)) delete saves[k];
    store.set('saves', saves);
  };
  if (now) write();
  else saveTimer = setTimeout(write, 400);
}

// ---------- Werkzeug ----------
function setTool(t) {
  board.setTool(t);
  $$('.js-tool').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.tool === 'fill') === (t === FILLED))));
}
$$('.js-tool').forEach((b) => b.addEventListener('click', () => {
  setTool(b.dataset.tool === 'fill' ? FILLED : EMPTY);
  sfx.click();
}));

// ---------- Linien & Änderungen ----------
function lineCells(axis, index) {
  const { w, h } = game.p;
  return axis === 'row' ? Array.from({ length: w }, (_, x) => index * w + x) : Array.from({ length: h }, (_, y) => y * w + index);
}

/** Prüft alle Zeilen/Spalten und gibt die neu fertigen zurück */
function updateDone() {
  const { w, h, rows, cols } = game.p;
  const nr = [];
  const nc = [];
  const fresh = [];
  for (let y = 0; y < h; y++) {
    nr[y] = lineSatisfied(rows[y], lineCells('row', y).map((i) => game.state[i]));
    if (nr[y] && !game.doneRows[y]) fresh.push(['row', y]);
  }
  for (let x = 0; x < w; x++) {
    nc[x] = lineSatisfied(cols[x], lineCells('col', x).map((i) => game.state[i]));
    if (nc[x] && !game.doneCols[x]) fresh.push(['col', x]);
  }
  game.doneRows = nr;
  game.doneCols = nc;
  board.setDone(nr, nc);
  return fresh;
}

/** Übernimmt einen fertigen Strich: Einsteigerhilfe, Auto-Kreuze, Rückgängig-Liste, Sieg */
function commit(changes) {
  if (!game || game.won) return;
  // Einsteigerhilfe: falsche Markierungen sofort zurücksetzen
  if (settings.assist && !game.tutorial) {
    const wrong = [];
    for (const [i, , after] of changes) {
      if (after === FILLED && !game.p.grid[i]) {
        game.state[i] = EMPTY;
        wrong.push(i);
      } else if (after === EMPTY && game.p.grid[i]) {
        game.state[i] = UNKNOWN;
        wrong.push(i);
      }
    }
    if (wrong.length) {
      game.mistakes += wrong.length;
      board.showErrors(wrong);
      sfx.error();
      navigator.vibrate?.(35);
      changes = changes.map(([i, b]) => [i, b, game.state[i]]).filter(([, b, a]) => a !== b);
    }
  }
  const fresh = updateDone();
  const extra = [];
  if (settings.autoCross && !game.tutorial) {
    for (const [axis, index] of fresh) {
      for (const i of lineCells(axis, index)) {
        if (game.state[i] === UNKNOWN) {
          game.state[i] = EMPTY;
          extra.push([i, UNKNOWN, EMPTY]);
        }
      }
    }
  }
  if (fresh.length) {
    sfx.line();
    for (const [axis, index] of fresh) board.flashLine(axis, index);
  }
  const all = changes.concat(extra);
  if (all.length) {
    game.undo.push(all);
    if (game.undo.length > 400) game.undo.shift();
    game.redo.length = 0;
  }
  if (board.hint) board.showHint(null);
  board.invalidate();
  updateButtons();
  persist();
  if (isSolved()) win();
  else if (game.tutorial) tutorialUpdate();
}

function applyChanges(changes) {
  const real = [];
  for (const [i, , after] of changes) {
    const before = game.state[i];
    if (before === after) continue;
    game.state[i] = after;
    real.push([i, before, after]);
  }
  if (real.length) commit(real);
}

/** Tastatur/Toolbar: ein einzelnes Feld umschalten */
function cellAction(i, target) {
  if (!game || game.won || board.locked) return;
  const cur = game.state[i];
  const next = target === UNKNOWN ? UNKNOWN : cur === target ? UNKNOWN : target;
  if (next === cur) return;
  game.state[i] = next;
  if (next === FILLED) sfx.fill(i % game.p.w, Math.floor(i / game.p.w));
  else if (next === EMPTY) sfx.cross();
  else sfx.clear();
  commit([[i, cur, next]]);
}

function undo() {
  if (!game || game.won) return;
  const e = game.undo.pop();
  if (!e) return;
  for (let k = e.length - 1; k >= 0; k--) game.state[e[k][0]] = e[k][1];
  game.redo.push(e);
  afterHistory();
}
function redo() {
  if (!game || game.won) return;
  const e = game.redo.pop();
  if (!e) return;
  for (const [i, , a] of e) game.state[i] = a;
  game.undo.push(e);
  afterHistory();
}
function afterHistory() {
  updateDone();
  board.showHint(null);
  board.invalidate();
  sfx.click();
  updateButtons();
  persist();
  if (isSolved()) win();
  else if (game.tutorial) tutorialUpdate();
}

function updateButtons() {
  if (!game) return;
  $('.js-undo').disabled = !game.undo.length || game.won;
  $('.js-redo').disabled = !game.redo.length || game.won;
  $('.js-hint').disabled = game.won;
  const b = $('.js-hint-count');
  b.hidden = !game.hints;
  b.textContent = String(game.hints);
}

$('.js-undo').addEventListener('click', undo);
$('.js-redo').addEventListener('click', redo);
$('.js-hint').addEventListener('click', useHint);

// ---------- Tipps ----------
function useHint() {
  if (!game || game.won) return;
  const h = findHint(game.p, game.state);
  sfx.hint();
  if (h.type === 'error') {
    game.hints++;
    board.showErrors(h.cells);
    const n = h.cells.length;
    toast(`${n === 1 ? '1 Feld ist' : `${n} Felder sind`} falsch markiert.`, {
      action: 'Korrigieren',
      duration: 6500,
      onAction: () => applyChanges(h.cells.map((i) => [i, game.state[i], UNKNOWN])),
    });
  } else if (h.type === 'deduce') {
    game.hints++;
    board.showHint(h);
    const name = h.axis === 'row' ? `Zeile ${h.index + 1}` : `Spalte ${h.index + 1}`;
    const clue = (h.axis === 'row' ? game.p.rows : game.p.cols)[h.index];
    const nf = h.cells.filter((c) => c.v === FILLED).length;
    const ne = h.cells.length - nf;
    const what = nf && ne
      ? `${nf} ${nf === 1 ? 'Feld ist' : 'Felder sind'} sicher gefüllt, ${ne} sicher leer`
      : nf
        ? `${nf === 1 ? '1 Feld ist' : `${nf} Felder sind`} sicher gefüllt`
        : `${ne === 1 ? '1 Feld ist' : `${ne} Felder sind`} sicher leer`;
    toast(`${name} (${clue.length ? clue.join(' ') : '0'}): ${what}.`, {
      action: 'Eintragen',
      duration: 8000,
      onAction: () => applyChanges(h.cells.map((c) => [c.i, game.state[c.i], c.v])),
    });
  } else {
    toast('Alles richtig – jetzt nur noch fertig ausfüllen.');
  }
  updateButtons();
  persist();
}

// ---------- Sieg ----------
function isSolved() {
  const g = game.p.grid;
  for (let i = 0; i < g.length; i++) if ((game.state[i] === FILLED) !== (g[i] === 1)) return false;
  return true;
}

function win() {
  board.cancelStroke();
  pauseTimer();
  game.won = true;
  board.locked = true;
  board.playWin();
  sfx.win();
  navigator.vibrate?.([25, 60, 25]);
  updateButtons();
  $('#coach').hidden = true;

  const p = game.p;
  const t = Math.round(game.elapsed);
  const clean = game.hints === 0 && game.mistakes === 0;
  const fast = t <= PAR[p.w];
  const stars = 1 + (clean ? 1 : 0) + (fast ? 1 : 0);
  const prev = progress[p.key];
  const record = !!prev && t < prev.best;
  progress[p.key] = { best: prev ? Math.min(prev.best, t) : t, stars: Math.max(stars, prev?.stars || 0), solvedAt: new Date().toISOString() };
  store.set('progress', progress);
  delete saves[p.key];
  store.set('saves', saves);

  let note = '';
  if (p.kind === 'daily') {
    const y = new Date();
    y.setDate(y.getDate() - 1);
    if (daily.last !== p.day) {
      daily.streak = daily.last === todayKey(y) ? daily.streak + 1 : 1;
      daily.last = p.day;
      daily.bestStreak = Math.max(daily.bestStreak, daily.streak);
      store.set('daily', daily);
    }
    note = `Serie: <strong>${daily.streak} ${daily.streak === 1 ? 'Tag' : 'Tage'}</strong>. Morgen wartet ein neues Signal.`;
  } else if (p.kind === 'endless') {
    endless.solved[p.size] = (endless.solved[p.size] || 0) + 1;
    endless.best[p.size] = endless.best[p.size] ? Math.min(endless.best[p.size], t) : t;
    delete endless.current[p.size];
    store.set('endless', endless);
    note = `${endless.solved[p.size]} Glyphen in ${p.size}×${p.size} entschlüsselt.`;
  }
  if (game.tutorial) {
    settings.tutorialDone = true;
    saveSettings();
    note = 'Tutorial geschafft! Fertige Linien werden ab jetzt automatisch durchgestrichen (in den Einstellungen abschaltbar).';
  } else if (record) note = `<strong>Neue Bestzeit!</strong> ${note}`;

  setTimeout(() => showWin({ p, t, stars: { solved: true, clean, fast }, best: progress[p.key].best, record, note }), reduced ? 250 : 1350);
}

function showWin({ p, t, stars, best, record, note }) {
  const ov = $('#ov-win');
  $('.js-w-name', ov).textContent = p.title;
  $('.js-w-time', ov).textContent = fmtTime(t);
  const bestEl = $('.js-w-best', ov);
  bestEl.textContent = fmtTime(best);
  bestEl.classList.toggle('is-record', record);
  if (p.kind === 'daily') {
    $('.js-w-extra-k', ov).textContent = 'Serie';
    $('.js-w-extra', ov).textContent = String(daily.streak);
  } else {
    $('.js-w-extra-k', ov).textContent = 'Zielzeit';
    $('.js-w-extra', ov).textContent = fmtTime(PAR[p.w]);
  }
  const st = $('.js-w-stars', ov);
  st.replaceChildren(
    ...[
      ['gelöst', stars.solved],
      ['ohne Tipp & Fehler', stars.clean],
      ['unter Zielzeit', stars.fast],
    ].map(([label, on]) => el('div', { class: `st${on ? ' on' : ''}` }, icon('star'), label)),
  );
  $('.js-w-note', ov).innerHTML = note || '';
  $('.js-w-share', ov).hidden = p.kind !== 'daily';
  const nextBtn = $('[data-act="next"]', ov);
  nextBtn.textContent = game?.tutorial ? 'Zum Funkarchiv' : p.kind === 'daily' ? 'Rauschen spielen' : p.kind === 'endless' ? 'Nächste Glyphe' : nextMotif(p.id) ? 'Nächster Funkspruch' : 'Zum Archiv';
  ov.dataset.share = `funkstille · Tagesrätsel ${p.day ? fmtDay(p.day) : ''}\n${p.title} entschlüsselt in ${fmtTime(t)} ${'★'.repeat(1 + (stars.clean ? 1 : 0) + (stars.fast ? 1 : 0))}${'☆'.repeat(2 - (stars.clean ? 1 : 0) - (stars.fast ? 1 : 0))}\n${location.origin}${location.pathname}`;
  openOverlay(ov);
  requestAnimationFrame(() => drawThumb($('.js-w-art', ov), p, 'solved'));
}

function nextMotif(id) {
  const i = MOTIFS.findIndex((m) => m.id === id);
  // zuerst ungelöste nach diesem, dann ungelöste davor
  const order = [...MOTIFS.slice(i + 1), ...MOTIFS.slice(0, i)];
  return order.find((m) => !progress[`m:${m.id}`]) || null;
}

$('#ov-win').addEventListener('click', async (e) => {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (!act) return;
  const ov = $('#ov-win');
  if (act === 'share') {
    try {
      await navigator.clipboard.writeText(ov.dataset.share);
      toast('Ergebnis kopiert – ab in den Chat damit.');
    } catch {
      toast('Kopieren hat nicht geklappt.');
    }
    return;
  }
  closeOverlay(ov);
  const p = game?.p;
  const wasTutorial = !!game?.tutorial;
  if (act === 'menu' || !p) return goBack();
  if (wasTutorial) return show('archive');
  if (p.kind === 'daily') return startEndless(10);
  if (p.kind === 'endless') return startEndless(p.size);
  const nm = nextMotif(p.id);
  if (nm) startGame(makePuzzle('motif', { id: nm.id }));
  else show('archive');
});

// ---------- Pause ----------
function pause() {
  if (!game || game.won || current !== 'game' || topOverlay()) return;
  board.cancelStroke();
  pauseTimer();
  persist(true);
  const ov = $('#ov-pause');
  $('.js-p-time', ov).textContent = fmtTime(game.elapsed);
  $('.js-p-hints', ov).textContent = String(game.hints);
  $('.js-p-prog', ov).textContent = `${percent(game.state, game.p)} %`;
  openOverlay(ov, {
    onClose: () => {
      if (current === 'game' && game && !game.won) resumeTimer();
    },
  });
}
$('.js-pause').addEventListener('click', pause);
$('#ov-pause').addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (!act) return;
  const ov = $('#ov-pause');
  if (act === 'resume') closeOverlay(ov);
  if (act === 'help') openOverlay($('#ov-help'));
  if (act === 'menu') {
    closeOverlay(ov);
    goBack();
  }
  if (act === 'restart') {
    closeOverlay(ov);
    restart();
  }
});

function restart() {
  if (!game) return;
  const old = { state: game.state.slice(), elapsed: game.elapsed, hints: game.hints, mistakes: game.mistakes };
  pauseTimer();
  game.state.fill(UNKNOWN);
  game.elapsed = 0;
  game.hints = 0;
  game.mistakes = 0;
  game.undo = [];
  game.redo = [];
  updateDone();
  board.showHint(null);
  board.invalidate();
  updateButtons();
  resumeTimer();
  persist(true);
  toast('Rätsel geleert.', {
    action: 'Rückgängig',
    duration: 6000,
    onAction: () => {
      if (!game || game.won) return;
      pauseTimer();
      game.state.set(old.state);
      Object.assign(game, { elapsed: old.elapsed, hints: old.hints, mistakes: old.mistakes });
      updateDone();
      board.invalidate();
      updateButtons();
      resumeTimer();
      persist(true);
    },
  });
}

// Tab im Hintergrund → automatisch pausieren
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (current === 'game' && game && !game.won && !topOverlay()) pause();
    else persist(true);
  }
});
window.addEventListener('pagehide', () => persist(true));

// ------------------------------------------------------------------
// Tutorial (Herz, 5×5) – Schritt für Schritt mit hervorgehobenen Linien
// ------------------------------------------------------------------
const allAre = (s, idx, v) => idx.every((i) => s[i] === v);
const TUTORIAL = [
  { line: ['row', 1], text: 'Jede Zahl steht für einen Block gefüllter Felder. Zeile 2 zeigt <b>5</b>: Bei fünf Feldern sind also alle gefüllt. Tippe sie an oder zieh mit dem Finger darüber.', done: (s) => allAre(s, [5, 6, 7, 8, 9], FILLED) },
  { line: ['row', 2], text: 'Genau so. Zeile 3 hat ebenfalls eine <b>5</b>.', done: (s) => allAre(s, [10, 11, 12, 13, 14], FILLED) },
  { line: ['col', 0], tool: true, text: 'Spalte 1 zeigt <b>2</b>, und diese zwei Felder hast du schon. Die übrigen sind also leer. Wähle unten <b>✕ Leer</b> und markiere sie.', done: (s) => allAre(s, [0, 15, 20], EMPTY) },
  { line: ['col', 4], text: 'Dasselbe gilt für Spalte 5: Markiere die drei leeren Felder.', done: (s) => allAre(s, [4, 19, 24], EMPTY) },
  { line: ['row', 3], tool: true, text: 'Zeile 4 zeigt <b>3</b>. Die Ränder sind leer, also bleiben genau drei Felder dazwischen. Wechsle zurück auf <b>■ Füllen</b>.', done: (s) => allAre(s, [16, 17, 18], FILLED) },
  { line: ['row', 0], text: 'Zeile 1 zeigt <b>1 1</b>: zwei einzelne Felder mit mindestens einer Lücke dazwischen. Zwischen den Kreuzen passt das nur auf eine Art.', done: (s) => s[1] === FILLED && s[3] === FILLED && s[2] !== FILLED },
  { line: ['col', 2], text: 'Letzter Schritt: Spalte 3 zeigt <b>4</b>. Oben ist die Lücke, also gehört das unterste Feld dazu.', done: (s) => s[22] === FILLED },
];

function startTutorial() {
  const m = motifById('herz');
  const { rows, cols } = cluesFromGrid(m.grid, m.w, m.h);
  startGame({ key: 'm:herz', kind: 'motif', id: 'herz', title: 'Herz', code: 'Herz', subtitle: 'Tutorial', w: 5, h: 5, grid: m.grid, rows, cols }, { tutorial: true });
}

function tutorialUpdate() {
  const t = game.tutorial;
  while (t.step < TUTORIAL.length && TUTORIAL[t.step].done(game.state)) t.step++;
  const coach = $('#coach');
  const seg = $('.seg');
  if (t.step >= TUTORIAL.length) {
    $('.js-coach-step').textContent = 'Fast geschafft';
    $('.js-coach-text').innerHTML = 'Irgendwo ist ein Feld zu viel gefüllt. Vergleiche die Zahlen oder drück auf den Tipp.';
    board.setFocusLine(null);
    seg.classList.remove('is-pulse');
    return;
  }
  const s = TUTORIAL[t.step];
  coach.hidden = false;
  $('.js-coach-step').textContent = `Schritt ${t.step + 1} / ${TUTORIAL.length}`;
  $('.js-coach-text').innerHTML = s.text;
  board.setFocusLine({ axis: s.line[0], index: s.line[1] });
  seg.classList.toggle('is-pulse', !!s.tool);
}

$('.js-coach-skip').addEventListener('click', () => {
  settings.tutorialDone = true;
  saveSettings();
  $('.seg').classList.remove('is-pulse');
  leaveGame();
  game = null;
  goBack();
});

// ------------------------------------------------------------------
// Tastatur
// ------------------------------------------------------------------
document.addEventListener('keydown', (e) => {
  if (current !== 'game' || !game || topOverlay()) return;
  if (e.target.closest('input, textarea, select')) return;
  const k = e.key.toLowerCase();
  const mod = e.ctrlKey || e.metaKey;
  const moves = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1], a: [-1, 0], d: [1, 0], w: [0, -1], s: [0, 1] };
  if (moves[k] && !mod) {
    e.preventDefault();
    board.moveCursor(...moves[k]);
    return;
  }
  if (k === ' ' || k === 'enter') {
    if (e.target.closest('button') && e.target !== $('#board')) return;
    e.preventDefault();
    board.showCursor = true;
    cellAction(board.cursor, FILLED);
  } else if (k === 'x') {
    board.showCursor = true;
    cellAction(board.cursor, EMPTY);
  } else if (k === 'backspace' || k === 'delete') {
    e.preventDefault();
    cellAction(board.cursor, UNKNOWN);
  } else if ((k === 'z' && mod && e.shiftKey) || (k === 'y' && mod)) {
    e.preventDefault();
    redo();
  } else if (k === 'z') {
    e.preventDefault();
    undo();
  } else if (k === 'y') redo();
  else if (k === 'h') useHint();
  else if (k === 't') setTool(board.tool === FILLED ? EMPTY : FILLED);
  else if (k === 'p' || k === 'escape') {
    e.preventDefault();
    pause();
  }
});

// ------------------------------------------------------------------
// Overlays: Anleitung & Einstellungen
// ------------------------------------------------------------------
$$('[data-open]').forEach((b) => b.addEventListener('click', () => openOverlay($(`#ov-${b.dataset.open}`))));
$$('.overlay [data-close]').forEach((b) => b.addEventListener('click', () => closeOverlay(b.closest('.overlay'))));
$$('.overlay').forEach((ov) => ov.addEventListener('click', (e) => {
  if (e.target === ov && ov.dataset.dismiss !== 'false') closeOverlay(ov);
}));
$('.js-help-tutorial').addEventListener('click', () => {
  closeOverlay($('#ov-help'));
  const p = $('#ov-pause');
  if (!p.hidden) closeOverlay(p);
  startTutorial();
});
$('.js-set-tutorial').addEventListener('click', () => {
  closeOverlay($('#ov-settings'));
  startTutorial();
});

function syncSettingsUi() {
  $('[data-setting="sound"]').checked = !settings.muted;
  $('[data-setting="autoCross"]').checked = settings.autoCross;
  $('[data-setting="assist"]').checked = settings.assist;
  $$('.js-mute').forEach((b) => {
    b.setAttribute('aria-label', settings.muted ? 'Ton an' : 'Ton aus');
    b.setAttribute('aria-pressed', String(settings.muted));
    b.querySelector('use').setAttribute('href', settings.muted ? '#i-mute' : '#i-sound');
  });
}
function setMuted(m) {
  settings.muted = m;
  audio.setMuted(m);
  saveSettings();
  syncSettingsUi();
  if (!m) sfx.click();
}
$$('.js-mute').forEach((b) => b.addEventListener('click', () => setMuted(!settings.muted)));
$$('[data-setting]').forEach((inp) => inp.addEventListener('change', () => {
  const k = inp.dataset.setting;
  if (k === 'sound') setMuted(!inp.checked);
  else {
    settings[k] = inp.checked;
    saveSettings();
    sfx.click();
  }
}));

let resetArmed = 0;
$('.js-reset').addEventListener('click', (e) => {
  const btn = e.currentTarget;
  if (!resetArmed) {
    btn.textContent = 'Wirklich alles löschen?';
    resetArmed = setTimeout(() => {
      resetArmed = 0;
      btn.textContent = 'Fortschritt löschen';
    }, 4000);
    return;
  }
  clearTimeout(resetArmed);
  resetArmed = 0;
  for (const k of ['progress', 'saves', 'daily', 'endless']) store.remove(k);
  for (const k of Object.keys(progress)) delete progress[k];
  for (const k of Object.keys(saves)) delete saves[k];
  Object.assign(daily, { streak: 0, bestStreak: 0, last: null });
  Object.assign(endless, { next: { 5: 0, 10: 0, 15: 0 }, current: {}, solved: { 5: 0, 10: 0, 15: 0 }, best: {} });
  settings.tutorialDone = false;
  saveSettings();
  btn.textContent = 'Fortschritt löschen';
  closeOverlay($('#ov-settings'));
  toast('Fortschritt gelöscht.');
  show('home');
});

// ------------------------------------------------------------------
// Oszilloskop auf dem Startbildschirm (rein dekorativ)
// ------------------------------------------------------------------
/** Farbe aus den CSS-Variablen (z. B. --accent-rgb) mit Deckkraft */
function themeRgba(name, a) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim().split(/\s+/).join(',');
  return `rgba(${v || '255,178,56'},${a})`;
}

const scope = (() => {
  const cv = $('#scope');
  const c = cv.getContext('2d');
  let raf = 0;
  let on = false;
  function frame(t) {
    const w = cv.clientWidth;
    const h = cv.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (cv.width !== Math.round(w * dpr)) {
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
    }
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, h);
    const time = t / 1000;
    for (let layer = 0; layer < 2; layer++) {
      c.beginPath();
      for (let x = 0; x <= w; x += 3) {
        const u = x / w;
        const env = Math.sin(u * Math.PI); // in der Mitte stärker
        const sig = Math.sin(u * 22 + time * (2.2 + layer)) * 0.5 + Math.sin(u * 61 - time * 3.1) * 0.22 + (Math.sin(x * 12.9898 + time * 40) * 43758.5453 % 1) * 0.18;
        const y = h / 2 + sig * env * h * (layer ? 0.18 : 0.32);
        if (x === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.strokeStyle = layer ? themeRgba('--info-rgb', 0.3) : themeRgba('--accent-rgb', 0.6);
      c.lineWidth = layer ? 1 : 1.5;
      c.shadowColor = themeRgba('--accent-rgb', 1);
      c.shadowBlur = layer ? 0 : 8;
      c.stroke();
    }
    c.shadowBlur = 0;
    if (on && !reduced) raf = requestAnimationFrame(frame);
  }
  return {
    toggle(v) {
      on = v;
      cancelAnimationFrame(raf);
      if (v) raf = requestAnimationFrame(frame);
    },
  };
})();

// ------------------------------------------------------------------
// Los geht's
// ------------------------------------------------------------------
syncSettingsUi();
history.replaceState({ screen: 'home' }, '', location.pathname + location.search);
const startScreen = location.hash.replace('#', '');
show('home', { push: false });
if (startScreen === 'archive' || startScreen === 'endless') show(startScreen);

// Schriften fertig geladen → Spielfeld mit der richtigen Schrift neu zeichnen
document.fonts?.load("600 16px 'JetBrains Mono Variable'").then(() => board.invalidate()).catch(() => {});
document.fonts?.ready.then(() => board.invalidate());

// Test-Hook für automatisierte Browser-Tests (nur mit ?debug in der URL)
if (new URLSearchParams(location.search).has('debug')) {
  window.__funkstille = { board, get game() { return game; }, show, startGame, makePuzzle };
}
