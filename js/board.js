// Spielfeld: Canvas-Renderer und Eingabe (Maus, Touch, Stift).
// Zeichnet nur, wenn sich etwas ändert oder eine Animation läuft (schont den Akku).
import { UNKNOWN, FILLED, EMPTY } from './solver.js';

// Farben kommen aus den CSS-Variablen (css/base.css): eine Quelle für Seite und Canvas
function readTheme() {
  const cs = getComputedStyle(document.documentElement);
  const v = (name, fallback) => cs.getPropertyValue(name).trim() || fallback;
  return {
    accent: v('--accent', '#ffb238'),
    accent2: v('--accent-2', '#ff8a1f'),
    info: v('--info', '#5ad6c4'),
    danger: v('--danger', '#ff5f57'),
    text: v('--text', '#f6e9d3'),
    muted: v('--text-muted', '#b6a083'),
    faint: v('--text-faint', '#7a6750'),
    surface: v('--surface-rgb', '28 20 12'),
  };
}

/** Hex-Farbe (#rrggbb) oder „r g b“ mit Deckkraft als rgba()-Text */
function rgba(c, a) {
  let r;
  let g;
  let b;
  if (c.startsWith('#')) {
    const n = parseInt(c.slice(1), 16);
    r = (n >> 16) & 255;
    g = (n >> 8) & 255;
    b = n & 255;
  } else [r, g, b] = c.split(/[\s,]+/).map(Number);
  return `rgba(${r},${g},${b},${a})`;
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const easeOut = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);

export class Board {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{onPaint?:Function,onStroke?:Function,onHover?:Function}} handlers
   *   onPaint(indices, stroke)  – live während eines Strichs (für Klänge)
   *   onStroke(changes)        – am Ende eines Strichs: [[index, vorher, nachher], …]
   */
  constructor(canvas, handlers = {}) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.h = handlers;
    this.p = null; // Rätsel {w,h,rows,cols,grid}
    this.state = null; // Uint8Array mit UNKNOWN/FILLED/EMPTY
    this.tool = FILLED;
    this.locked = false;
    this.hover = -1;
    this.cursor = 0;
    this.showCursor = false;
    this.stroke = null;
    this.doneRows = [];
    this.doneCols = [];
    this.hint = null; // {axis,index,cells:[{i,v}],t0}
    this.errors = null; // {cells:Set,t0}
    this.flashes = []; // {axis,index,t0}
    this.focusLine = null; // {axis,index} – Hervorhebung im Tutorial
    this.win = null; // {t0}
    this.reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.T = readTheme();
    this.layout = null;
    this.dpr = 1;
    this._raf = 0;
    this._bind();
    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(canvas.parentElement);
  }

  /** Neues Rätsel samt Spielstand übernehmen */
  load(puzzle, state) {
    this.p = puzzle;
    this.state = state;
    this.hint = this.errors = this.win = this.focusLine = null;
    this.flashes = [];
    this.stroke = null;
    this.hover = -1;
    this.cursor = Math.floor(puzzle.h / 2) * puzzle.w + Math.floor(puzzle.w / 2);
    this.resize();
  }

  setTool(t) {
    this.tool = t;
  }

  setDone(rows, cols) {
    this.doneRows = rows;
    this.doneCols = cols;
    this.invalidate();
  }

  /** Grösse und Anordnung neu berechnen (Hinweise links und oben, Raster rechts unten) */
  resize() {
    const wrap = this.cv.parentElement;
    const W = wrap.clientWidth;
    const H = wrap.clientHeight;
    if (!this.p || !W || !H) return;
    const { w, h, rows, cols } = this.p;
    // Platzbedarf der Hinweise in Zelleinheiten (zweistellige Zahlen brauchen mehr)
    const numU = (n) => (n >= 10 ? 0.62 : 0.36) + 0.28;
    const rowU = Math.max(...rows.map((r) => (r.length ? r : [0]).reduce((a, n) => a + numU(n), 0.32)));
    const colU = Math.max(...cols.map((c) => Math.max(1, c.length) * 0.64 + 0.34));
    let u = Math.min(W / (w + rowU), H / (h + colU), 58);
    u = Math.max(10, Math.floor(u));
    const clueW = Math.ceil(rowU * u);
    const clueH = Math.ceil(colU * u);
    const totalW = clueW + u * w;
    const totalH = clueH + u * h;
    this.layout = {
      W,
      H,
      u,
      clueW,
      clueH,
      ox: Math.floor((W - totalW) / 2) + clueW,
      oy: Math.floor((H - totalH) / 2) + clueH,
      font: clamp(Math.round(u * 0.5), 9, 21),
    };
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.cv.width = Math.round(W * this.dpr);
    this.cv.height = Math.round(H * this.dpr);
    this.cv.style.width = `${W}px`;
    this.cv.style.height = `${H}px`;
    this.invalidate();
  }

  // ------------------------------------------------------------------
  // Eingabe
  // ------------------------------------------------------------------
  _bind() {
    const cv = this.cv;
    cv.addEventListener('pointerdown', (e) => this._down(e));
    cv.addEventListener('pointermove', (e) => this._move(e));
    cv.addEventListener('pointerup', (e) => this._up(e));
    cv.addEventListener('pointercancel', (e) => this._up(e));
    cv.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'mouse' && !this.stroke) this._setHover(-1);
    });
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  _pt(e) {
    const r = this.cv.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  /** Zelle unter einem Punkt (oder -1 ausserhalb des Rasters) */
  cellAt(px, py) {
    if (!this.layout || !this.p) return -1;
    const { u, ox, oy } = this.layout;
    const x = Math.floor((px - ox) / u);
    const y = Math.floor((py - oy) / u);
    if (x < 0 || y < 0 || x >= this.p.w || y >= this.p.h) return -1;
    return y * this.p.w + x;
  }

  _setHover(i) {
    if (i === this.hover) return;
    this.hover = i;
    this.invalidate();
  }

  _down(e) {
    if (this.locked || !this.p || this.stroke) return;
    const pt = this._pt(e);
    const i = this.cellAt(pt.x, pt.y);
    if (i < 0) return;
    e.preventDefault();
    try {
      this.cv.setPointerCapture(e.pointerId);
    } catch {
      /* ältere Browser */
    }
    // Rechtsklick oder Kreuz-Werkzeug markiert leer, sonst wird gefüllt
    const target = e.button === 2 || this.tool === EMPTY ? EMPTY : FILLED;
    const mode = this.state[i] === target ? 'clear' : 'set';
    this.stroke = { id: e.pointerId, start: i, last: i, target, mode, axis: null, orig: new Map() };
    this.showCursor = false;
    this.cursor = i;
    if (e.pointerType === 'mouse') this.hover = i;
    this._applyLine(i);
  }

  _move(e) {
    if (!this.p || !this.layout) return;
    const pt = this._pt(e);
    if (e.pointerType === 'mouse' && !this.stroke) this._setHover(this.cellAt(pt.x, pt.y));
    const s = this.stroke;
    if (!s || e.pointerId !== s.id) return;
    const { w, h } = this.p;
    const { u, ox, oy } = this.layout;
    const x = clamp(Math.floor((pt.x - ox) / u), 0, w - 1);
    const y = clamp(Math.floor((pt.y - oy) / u), 0, h - 1);
    const sx = s.start % w;
    const sy = Math.floor(s.start / w);
    // Nach dem ersten Feldwechsel wird die Richtung festgelegt: nur gerade Linien
    if (!s.axis) {
      if (x === sx && y === sy) return;
      s.axis = Math.abs(x - sx) >= Math.abs(y - sy) ? 'row' : 'col';
    }
    const end = s.axis === 'row' ? sy * w + x : y * w + sx;
    if (end === s.last) return;
    s.last = end;
    if (e.pointerType === 'mouse') this.hover = end;
    this._applyLine(end);
  }

  /** Wendet den laufenden Strich exakt auf die Linie Start→Ende an (zurückziehen nimmt Felder wieder weg) */
  _applyLine(end) {
    const s = this.stroke;
    const { w } = this.p;
    const sx = s.start % w;
    const sy = Math.floor(s.start / w);
    const ex = end % w;
    const ey = Math.floor(end / w);
    const want = new Set();
    if (sy === ey) for (let x = Math.min(sx, ex); x <= Math.max(sx, ex); x++) want.add(sy * w + x);
    else for (let y = Math.min(sy, ey); y <= Math.max(sy, ey); y++) want.add(y * w + sx);

    for (const [i, before] of s.orig) {
      if (!want.has(i)) {
        this.state[i] = before;
        s.orig.delete(i);
      }
    }
    const painted = [];
    for (const i of want) {
      if (s.orig.has(i)) continue;
      const cur = this.state[i];
      let next = cur;
      // Setzen überschreibt nur das Startfeld; beim Ziehen bleiben vorhandene Markierungen stehen
      if (s.mode === 'set') {
        if (i === s.start || cur === UNKNOWN) next = s.target;
      } else if (cur === s.target) next = UNKNOWN;
      if (next !== cur) {
        s.orig.set(i, cur);
        this.state[i] = next;
        painted.push(i);
      }
    }
    if (painted.length) this.h.onPaint?.(painted, s);
    this.invalidate();
  }

  _up(e) {
    const s = this.stroke;
    if (!s || e.pointerId !== s.id) return;
    this.stroke = null;
    const changes = [];
    for (const [i, before] of s.orig) changes.push([i, before, this.state[i]]);
    if (changes.length) this.h.onStroke?.(changes);
    this.invalidate();
  }

  /** Bricht einen laufenden Strich ab (z. B. bei Pause) und übernimmt, was schon gezeichnet ist */
  cancelStroke() {
    if (!this.stroke) return;
    this._up({ pointerId: this.stroke.id });
  }

  // ------------------------------------------------------------------
  // Tastatur-Cursor
  // ------------------------------------------------------------------
  moveCursor(dx, dy) {
    if (!this.p) return;
    const { w, h } = this.p;
    const x = (this.cursor % w) + dx;
    const y = Math.floor(this.cursor / w) + dy;
    this.cursor = clamp(y, 0, h - 1) * w + clamp(x, 0, w - 1);
    this.showCursor = true;
    this.invalidate();
  }

  // ------------------------------------------------------------------
  // Effekte
  // ------------------------------------------------------------------
  showHint(h) {
    this.hint = h ? { ...h, t0: performance.now() } : null;
    this.invalidate();
  }
  showErrors(cells) {
    this.errors = { cells: new Set(cells), t0: performance.now() };
    this.invalidate();
  }
  flashLine(axis, index) {
    if (this.reduced) return;
    this.flashes.push({ axis, index, t0: performance.now() });
    this.invalidate();
  }
  setFocusLine(f) {
    this.focusLine = f;
    this.invalidate();
  }
  playWin() {
    this.win = { t0: performance.now() };
    this.hint = this.errors = this.focusLine = null;
    this.invalidate();
  }

  invalidate() {
    if (this._raf) return;
    this._raf = requestAnimationFrame((t) => {
      this._raf = 0;
      if (this.draw(t)) this.invalidate(); // läuft weiter, solange Animationen aktiv sind
    });
  }

  // ------------------------------------------------------------------
  // Zeichnen
  // ------------------------------------------------------------------
  /** @returns {boolean} true, wenn im nächsten Frame weiter animiert werden muss */
  draw(now) {
    const L = this.layout;
    if (!L || !this.p) return false;
    const c = this.ctx;
    const T = this.T;
    const { w, h, rows, cols } = this.p;
    const { u, ox, oy, font } = L;
    const gw = u * w;
    const gh = u * h;
    let animating = false;

    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, L.W, L.H);

    const win = this.win ? clamp((now - this.win.t0) / 1300, 0, 1) : 0;
    if (this.win && win < 1) animating = true;
    const chrome = 1 - easeOut(win * 1.6); // Raster und Hinweise blenden beim Sieg aus

    const hx = this.hover >= 0 ? this.hover % w : -1;
    const hy = this.hover >= 0 ? Math.floor(this.hover / w) : -1;
    const cx = this.showCursor ? this.cursor % w : -1;
    const cy = this.showCursor ? Math.floor(this.cursor / w) : -1;
    const fx = hx >= 0 ? hx : cx;
    const fy = hy >= 0 ? hy : cy;

    if (chrome > 0.01) {
      c.globalAlpha = chrome;
      // Streifen hinter den Hinweisen (jede zweite Linie) – erleichtert das Zuordnen
      c.fillStyle = rgba(T.accent, 0.035);
      for (let y = 0; y < h; y += 2) c.fillRect(ox - L.clueW, oy + y * u, L.clueW, u);
      for (let x = 0; x < w; x += 2) c.fillRect(ox + x * u, oy - L.clueH, u, L.clueH);

      // Zellhintergrund
      c.fillStyle = rgba(T.surface, 0.82);
      c.fillRect(ox, oy, gw, gh);

      // Fadenkreuz unter Maus/Cursor
      if (fx >= 0 && fy >= 0) {
        c.fillStyle = rgba(T.accent, 0.075);
        c.fillRect(ox - L.clueW, oy + fy * u, L.clueW + gw, u);
        c.fillRect(ox + fx * u, oy - L.clueH, u, L.clueH + gh);
      }

      // Tutorial-Fokus / Tipp-Linie
      const band = this.hint?.axis ? this.hint : this.focusLine;
      if (band) {
        const pulse = this.reduced ? 0.6 : 0.45 + 0.25 * Math.sin(now / 260);
        if (!this.reduced) animating = true;
        c.fillStyle = rgba(T.info, 0.1 + pulse * 0.12);
        if (band.axis === 'row') c.fillRect(ox - L.clueW, oy + band.index * u, L.clueW + gw, u);
        else c.fillRect(ox + band.index * u, oy - L.clueH, u, L.clueH + gh);
        c.strokeStyle = rgba(T.info, 0.4 + pulse * 0.5);
        c.lineWidth = 2;
        if (band.axis === 'row') c.strokeRect(ox + 1, oy + band.index * u + 1, gw - 2, u - 2);
        else c.strokeRect(ox + band.index * u + 1, oy + 1, u - 2, gh - 2);
      }

      // Aufblitzen fertiger Linien
      this.flashes = this.flashes.filter((f) => now - f.t0 < 520);
      for (const f of this.flashes) {
        const t = (now - f.t0) / 520;
        c.fillStyle = rgba(T.accent, 0.22 * (1 - t));
        if (f.axis === 'row') c.fillRect(ox, oy + f.index * u, gw, u);
        else c.fillRect(ox + f.index * u, oy, u, gh);
        animating = true;
      }
      c.globalAlpha = 1;
    }

    // Zellen
    const sweepY = oy + gh * easeOut(win / 0.7);
    const pad = Math.max(1, Math.round(u * 0.08));
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const v = this.state[i];
        const px = ox + x * u;
        const py = oy + y * u;
        if (v === FILLED) {
          let glow = 0;
          if (this.win) {
            const d = (py + u / 2 - sweepY) / u;
            glow = d < 0 ? Math.max(0, 1 + d / 3) : 0; // Leuchtspur direkt hinter der Scan-Linie
          }
          const g = c.createLinearGradient(px, py, px, py + u);
          g.addColorStop(0, glow > 0 ? mix('#ffffff', T.accent, 1 - glow * 0.7) : T.accent);
          g.addColorStop(1, T.accent2);
          c.fillStyle = g;
          const ins = this.win ? Math.round(pad * (1 - easeOut(win))) : pad;
          roundRect(c, px + ins, py + ins, u - ins * 2, u - ins * 2, Math.max(1.5, u * 0.12));
          c.fill();
          if (!this.win && u >= 18) {
            // feine Kante oben für etwas Tiefe
            c.fillStyle = 'rgba(255,255,255,0.28)';
            c.fillRect(px + pad + 2, py + pad + 1, u - pad * 2 - 4, 1);
          }
        } else if (v === EMPTY && chrome > 0.01) {
          c.globalAlpha = chrome;
          c.strokeStyle = T.faint;
          c.lineWidth = Math.max(1.2, u * 0.07);
          c.lineCap = 'round';
          const m = u * 0.32;
          c.beginPath();
          c.moveTo(px + m, py + m);
          c.lineTo(px + u - m, py + u - m);
          c.moveTo(px + u - m, py + m);
          c.lineTo(px + m, py + u - m);
          c.stroke();
          c.globalAlpha = 1;
        }
      }
    }

    // Tipp-Zellen (Cyan) und Fehler (Rot)
    if (this.hint?.cells && chrome > 0.01) {
      const pulse = this.reduced ? 0.8 : 0.55 + 0.45 * Math.sin(now / 200);
      for (const { i, v } of this.hint.cells) {
        if (this.state[i] !== UNKNOWN) continue;
        const px = ox + (i % w) * u;
        const py = oy + Math.floor(i / w) * u;
        c.strokeStyle = rgba(T.info, 0.5 + 0.5 * pulse);
        c.lineWidth = 2;
        if (v === FILLED) {
          c.setLineDash([3, 3]);
          c.strokeRect(px + pad + 1, py + pad + 1, u - pad * 2 - 2, u - pad * 2 - 2);
          c.setLineDash([]);
          c.fillStyle = rgba(T.info, 0.12 + 0.12 * pulse);
          c.fillRect(px + pad + 1, py + pad + 1, u - pad * 2 - 2, u - pad * 2 - 2);
        } else {
          const m = u * 0.34;
          c.beginPath();
          c.moveTo(px + m, py + m);
          c.lineTo(px + u - m, py + u - m);
          c.moveTo(px + u - m, py + m);
          c.lineTo(px + m, py + u - m);
          c.stroke();
        }
      }
      if (!this.reduced) animating = true;
    }
    if (this.errors) {
      const t = (now - this.errors.t0) / 2600;
      if (t >= 1) this.errors = null;
      else {
        const a = (1 - t) * (0.6 + 0.4 * Math.sin(now / 90));
        c.strokeStyle = rgba(T.danger, a);
        c.fillStyle = rgba(T.danger, a * 0.25);
        c.lineWidth = 2.5;
        for (const i of this.errors.cells) {
          const px = ox + (i % w) * u;
          const py = oy + Math.floor(i / w) * u;
          c.fillRect(px + 1, py + 1, u - 2, u - 2);
          c.strokeRect(px + 1.5, py + 1.5, u - 3, u - 3);
        }
        animating = true;
      }
    }

    if (chrome > 0.01) {
      c.globalAlpha = chrome;
      // Rasterlinien, jede fünfte kräftiger
      c.lineWidth = 1;
      for (let x = 0; x <= w; x++) {
        c.strokeStyle = x % 5 === 0 ? rgba(T.accent, 0.34) : rgba(T.accent, 0.11);
        const px = Math.round(ox + x * u) + 0.5;
        c.beginPath();
        c.moveTo(px, oy);
        c.lineTo(px, oy + gh);
        c.stroke();
      }
      for (let y = 0; y <= h; y++) {
        c.strokeStyle = y % 5 === 0 ? rgba(T.accent, 0.34) : rgba(T.accent, 0.11);
        const py = Math.round(oy + y * u) + 0.5;
        c.beginPath();
        c.moveTo(ox, py);
        c.lineTo(ox + gw, py);
        c.stroke();
      }
      c.strokeStyle = rgba(T.accent, 0.5);
      c.strokeRect(Math.round(ox) + 0.5, Math.round(oy) + 0.5, Math.round(gw), Math.round(gh));

      // Hinweise
      c.textBaseline = 'middle';
      for (let y = 0; y < h; y++) {
        const clue = rows[y].length ? rows[y] : [0];
        const hot = y === fy || (this.hint?.axis === 'row' && this.hint.index === y);
        c.fillStyle = this.doneRows[y] ? rgba(T.faint, 0.6) : hot ? T.text : T.muted;
        c.font = `${hot ? 700 : 600} ${font}px 'JetBrains Mono Variable', ui-monospace, monospace`;
        c.textAlign = 'right';
        let xx = ox - u * 0.3;
        for (let k = clue.length - 1; k >= 0; k--) {
          const s = String(clue[k]);
          c.fillText(s, xx, oy + y * u + u / 2 + 0.5);
          xx -= c.measureText(s).width + u * 0.28;
        }
      }
      for (let x = 0; x < w; x++) {
        const clue = cols[x].length ? cols[x] : [0];
        const hot = x === fx || (this.hint?.axis === 'col' && this.hint.index === x);
        c.fillStyle = this.doneCols[x] ? rgba(T.faint, 0.6) : hot ? T.text : T.muted;
        c.font = `${hot ? 700 : 600} ${font}px 'JetBrains Mono Variable', ui-monospace, monospace`;
        c.textAlign = 'center';
        let yy = oy - u * 0.34 - (u * 0.64) / 2;
        for (let k = clue.length - 1; k >= 0; k--) {
          c.fillText(String(clue[k]), ox + x * u + u / 2, yy);
          yy -= u * 0.64;
        }
      }

      // Tastatur-Cursor
      if (this.showCursor && !this.win) {
        c.strokeStyle = T.accent;
        c.lineWidth = 2;
        c.strokeRect(ox + cx * u + 1, oy + cy * u + 1, u - 2, u - 2);
      }
      c.globalAlpha = 1;
    }

    // Scan-Linie beim Entschlüsseln
    if (this.win && win < 0.75) {
      const a = 1 - win / 0.75;
      const g = c.createLinearGradient(0, sweepY - u * 1.5, 0, sweepY);
      g.addColorStop(0, rgba(T.accent, 0));
      g.addColorStop(1, rgba(T.accent, 0.45 * a));
      c.fillStyle = g;
      c.fillRect(ox - 6, sweepY - u * 1.5, gw + 12, u * 1.5);
      c.fillStyle = `rgba(255,240,214,${0.9 * a})`;
      c.fillRect(ox - 6, sweepY - 1, gw + 12, 2);
    }
    return animating;
  }
}

function roundRect(c, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + rr, y);
  c.arcTo(x + w, y, x + w, y + h, rr);
  c.arcTo(x + w, y + h, x, y + h, rr);
  c.arcTo(x, y + h, x, y, rr);
  c.arcTo(x, y, x + w, y, rr);
  c.closePath();
}

/** Zwei Hex-Farben mischen (t=0 → a, t=1 → b) */
function mix(a, b, t) {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const r = Math.round(((pa >> 16) & 255) * (1 - t) + ((pb >> 16) & 255) * t);
  const g = Math.round(((pa >> 8) & 255) * (1 - t) + ((pb >> 8) & 255) * t);
  const bl = Math.round((pa & 255) * (1 - t) + (pb & 255) * t);
  return `rgb(${r},${g},${bl})`;
}
