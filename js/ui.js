// Kleine DOM-Helfer: Elemente, Overlays (mit Fokusfalle), Toasts, Zeitformat, Vorschaubilder.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

/** Element erzeugen: el('button', {class:'btn', onclick}, 'Text', kind2, …) */
export function el(tag, attrs = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'html') n.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(n.dataset, v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    n.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return n;
}

/** SVG-Icon aus dem Sprite in index.html */
export function icon(name, cls = '') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  if (cls) svg.setAttribute('class', cls);
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

/** mm:ss (bzw. h:mm:ss) */
export function fmtTime(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const p = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(r)}` : `${p(m)}:${p(r)}`;
}

// ---------------- Overlays ----------------
const openStack = [];

export function openOverlay(node, { onClose } = {}) {
  if (openStack.some((o) => o.node === node)) return;
  const prevFocus = document.activeElement;
  node.hidden = false;
  node.classList.remove('is-closing');
  const entry = { node, onClose, prevFocus };
  openStack.push(entry);
  // Fokus in das Overlay setzen (erster Button), Esc schliesst
  requestAnimationFrame(() => {
    const f = node.querySelector('[data-autofocus]') || node.querySelector('button, [href], input, select, [tabindex]:not([tabindex="-1"])');
    f?.focus({ preventScroll: true });
  });
}

export function closeOverlay(node) {
  const idx = openStack.findIndex((o) => o.node === node);
  if (idx < 0) return;
  const [entry] = openStack.splice(idx, 1);
  node.hidden = true;
  entry.onClose?.();
  if (entry.prevFocus && document.contains(entry.prevFocus)) entry.prevFocus.focus({ preventScroll: true });
}

export function topOverlay() {
  return openStack[openStack.length - 1]?.node || null;
}

// Fokusfalle + Esc für das oberste Overlay
document.addEventListener('keydown', (e) => {
  const top = openStack[openStack.length - 1];
  if (!top) return;
  if (e.key === 'Escape' && top.node.dataset.dismiss !== 'false') {
    e.preventDefault();
    e.stopImmediatePropagation();
    closeOverlay(top.node);
    return;
  }
  if (e.key === 'Tab') {
    const f = $$('button:not([disabled]), [href], input, select, [tabindex]:not([tabindex="-1"])', top.node).filter((x) => x.offsetParent !== null);
    if (!f.length) return;
    const first = f[0];
    const last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }
}, true);

// ---------------- Toasts ----------------
export function toast(msg, { action, onAction, duration = 3600 } = {}) {
  const wrap = $('#toasts');
  if (!wrap) return;
  while (wrap.children.length >= 2) wrap.firstElementChild.remove();
  const t = el('div', { class: 'toast', role: 'status' }, el('span', {}, msg));
  let timer = 0;
  const kill = () => {
    clearTimeout(timer);
    t.remove();
  };
  if (action) {
    t.append(
      el('button', {
        type: 'button',
        onclick: () => {
          onAction?.();
          kill();
        },
      }, action),
    );
  }
  wrap.append(t);
  timer = setTimeout(kill, duration);
  return kill;
}

// ---------------- Vorschaubilder ----------------
/**
 * Zeichnet ein kleines Raster (Motiv oder Rauschen) in ein Canvas.
 * @param {HTMLCanvasElement} cv
 * @param {{w:number,h:number,grid:ArrayLike<number>}} p
 * @param {'solved'|'progress'|'locked'} mode
 * @param {ArrayLike<number>|null} state  Spielstand für den Fortschrittsmodus
 */
export function drawThumb(cv, p, mode, state = null, seed = 1) {
  const size = cv.clientWidth || 96;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  cv.width = size * dpr;
  cv.height = size * dpr;
  const c = cv.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, size, size);
  const n = Math.max(p.w, p.h);
  const cell = Math.floor((size - 8) / n);
  const ox = Math.floor((size - cell * p.w) / 2);
  const oy = Math.floor((size - cell * p.h) / 2);
  let r = seed >>> 0 || 1;
  const rnd = () => ((r = (r * 1103515245 + 12345) >>> 0) / 4294967296);
  const cs = getComputedStyle(document.documentElement);
  const accent = cs.getPropertyValue('--accent').trim() || '#ffb238';
  const acc = cs.getPropertyValue('--accent-rgb').trim().split(/\s+/).join(',') || '255,178,56';
  const info = cs.getPropertyValue('--info-rgb').trim().split(/\s+/).join(',') || '90,214,196';
  for (let y = 0; y < p.h; y++) {
    for (let x = 0; x < p.w; x++) {
      const i = y * p.w + x;
      let a = 0;
      if (mode === 'solved') a = p.grid[i] ? 1 : 0;
      else if (mode === 'progress') a = state && state[i] === 1 ? 0.75 : 0;
      if (mode !== 'solved' && !a) {
        // Rauschen für ungelöste Funksprüche
        c.fillStyle = `rgba(${acc},${0.04 + rnd() * 0.1})`;
        c.fillRect(ox + x * cell, oy + y * cell, cell - 1, cell - 1);
        continue;
      }
      if (!a) continue;
      c.fillStyle = mode === 'solved' ? accent : `rgba(${info},0.8)`;
      c.fillRect(ox + x * cell, oy + y * cell, cell - (cell > 4 ? 1 : 0), cell - (cell > 4 ? 1 : 0));
    }
  }
}
