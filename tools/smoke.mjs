// Browser-Test für funkstille: Start, Tutorial, Archiv, Motiv lösen (Tastatur + Ziehen), Pause, Mobile.
// Voraussetzung (einmalig): npm i --no-save playwright && npx playwright install chromium
// Aufruf: python3 -m http.server 8080 &  node tools/smoke.mjs http://localhost:8080/
// Optional: CHROME_PATH=/pfad/zu/chrome, falls ein installiertes Chrome statt des Playwright-Chromiums laufen soll.
import fs from 'node:fs';
import { chromium } from 'playwright';

const BASE = (process.argv[2] || 'http://localhost:8080/').replace(/\/?$/, '/') + 'index.html';
fs.mkdirSync('tools/shots', { recursive: true });
const OUT = 'tools/shots/fs';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const errors = [];
const log = (...a) => console.log('[test]', ...a);

async function newPage(vp, mobile) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${mobile ? 'm' : 'd'}] ${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`[${mobile ? 'm' : 'd'}] PAGEERROR ${e.message}`));
  return { ctx, page };
}

// Zellmittelpunkt in Seitenkoordinaten
async function cellXY(page, x, y) {
  return page.evaluate(([x, y]) => {
    const b = window.__funkstille.board;
    const r = b.cv.getBoundingClientRect();
    const L = b.layout;
    return { x: r.left + L.ox + (x + 0.5) * L.u, y: r.top + L.oy + (y + 0.5) * L.u };
  }, [x, y]);
}

// ---------------- Desktop ----------------
{
  const { ctx, page } = await newPage({ width: 1280, height: 800 }, false);
  await page.goto(BASE + '?debug', { waitUntil: 'load' });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}-d-home.png` });

  // Tutorial
  await page.click('.js-tutorial');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}-d-tutorial1.png` });
  // Schritt 1+2: Zeilen 2 und 3 ziehen
  for (const row of [1, 2]) {
    const a = await cellXY(page, 0, row), b = await cellXY(page, 4, row);
    await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 6 }); await page.mouse.up();
  }
  // Schritt 3+4: Kreuze per Rechtsklick
  for (const [x, y] of [[0, 0], [0, 3], [0, 4], [4, 0], [4, 3], [4, 4]]) {
    const p = await cellXY(page, x, y); await page.mouse.click(p.x, p.y, { button: 'right' });
  }
  await page.waitForTimeout(200);
  const stepText = await page.textContent('.js-coach-step');
  log('Tutorial nach Kreuzen:', stepText);
  // Schritt 5: Zeile 4 Mitte
  { const a = await cellXY(page, 1, 3), b = await cellXY(page, 3, 3); await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 4 }); await page.mouse.up(); }
  // Schritt 6
  for (const [x, y] of [[1, 0], [3, 0]]) { const p = await cellXY(page, x, y); await page.mouse.click(p.x, p.y); }
  await page.screenshot({ path: `${OUT}-d-tutorial6.png` });
  // Schritt 7
  { const p = await cellXY(page, 2, 4); await page.mouse.click(p.x, p.y); }
  await page.waitForTimeout(1800);
  const winVisible = await page.isVisible('#ov-win');
  log('Tutorial-Sieg sichtbar:', winVisible, await page.textContent('.js-w-name'));
  await page.screenshot({ path: `${OUT}-d-win.png` });
  await page.click('#ov-win [data-act="next"]');
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}-d-archive.png`, fullPage: true });

  // Motiv "krone" per Tastatur lösen
  const sol = await page.evaluate(() => {
    const f = window.__funkstille;
    f.startGame(f.makePuzzle('motif', { id: 'krone' }));
    const g = f.game; return { w: g.p.w, h: g.p.h, grid: Array.from(g.p.grid) };
  });
  await page.waitForTimeout(400);
  await page.focus('#board');
  // Cursor nach oben links
  for (let i = 0; i < 12; i++) { await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowUp'); }
  for (let y = 0; y < sol.h; y++) {
    for (let x = 0; x < sol.w; x++) {
      if (sol.grid[y * sol.w + x]) await page.keyboard.press('Space');
      if (x < sol.w - 1) await page.keyboard.press('ArrowRight');
    }
    if (y < sol.h - 1) { await page.keyboard.press('ArrowDown'); for (let x = 0; x < sol.w; x++) await page.keyboard.press('ArrowLeft'); }
    if (y === 4) await page.screenshot({ path: `${OUT}-d-game-half.png` });
  }
  await page.waitForTimeout(1800);
  log('Krone gelöst (Tastatur):', await page.isVisible('#ov-win'), await page.textContent('.js-w-time'));
  await page.screenshot({ path: `${OUT}-d-win2.png` });

  // Neues Motiv (Fisch) mit Tipp + Undo + Pause
  await page.click('#ov-win [data-act="menu"]');
  await page.waitForTimeout(400);
  await page.evaluate(() => { const f = window.__funkstille; f.startGame(f.makePuzzle('motif', { id: 'fisch' })); });
  await page.waitForTimeout(500);
  await page.click('.js-hint');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}-d-hint.png` });
  const toastText = await page.textContent('#toasts');
  log('Tipp-Toast:', toastText);
  await page.click('#toasts .toast button'); // Eintragen
  await page.waitForTimeout(200);
  const filled1 = await page.evaluate(() => window.__funkstille.game.state.filter((v) => v === 1).length);
  await page.click('.js-undo');
  const filled2 = await page.evaluate(() => window.__funkstille.game.state.filter((v) => v === 1).length);
  log('Tipp eingetragen → gefüllt:', filled1, '| nach Undo:', filled2);
  await page.keyboard.press('p');
  await page.waitForTimeout(300);
  log('Pause offen:', await page.isVisible('#ov-pause'));
  await page.screenshot({ path: `${OUT}-d-pause.png` });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  log('Pause zu:', !(await page.isVisible('#ov-pause')));
  // Speicherstand nach Reload
  await page.evaluate(() => window.__funkstille.game && document.querySelector('[data-back]'));
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(500);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('funkstille:saves') || '{}'));
  log('Saves nach Reload:', Object.keys(saved));
  // Einstellungen + Anleitung öffnen
  await page.click('[data-open="help"]');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}-d-help.png` });
  await page.keyboard.press('Escape');
  await page.click('[data-open="settings"]');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}-d-settings.png` });
  await page.keyboard.press('Escape');
  // Rauschen 15x15
  await page.click('[data-go="endless"]');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}-d-endless.png` });
  await page.click('.size-card:nth-child(3)');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}-d-game15.png` });
  await ctx.close();
}

// ---------------- Mobile ----------------
{
  const { ctx, page } = await newPage({ width: 390, height: 844 }, true);
  await page.goto(BASE + '?debug', { waitUntil: 'load' });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}-m-home.png` });
  await page.click('.js-daily-play');
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}-m-daily.png` });
  // Ziehen per Touch über die erste Zeile (Lösung anwenden: tippe alle Lösungsfelder an)
  const sol = await page.evaluate(() => { const g = window.__funkstille.game; return { w: g.p.w, h: g.p.h, grid: Array.from(g.p.grid) }; });
  for (let i = 0; i < sol.grid.length; i++) {
    if (!sol.grid[i]) continue;
    const p = await cellXY(page, i % sol.w, Math.floor(i / sol.w));
    await page.touchscreen.tap(p.x, p.y);
  }
  await page.waitForTimeout(1800);
  log('Tagesrätsel (Touch) gelöst:', await page.isVisible('#ov-win'));
  await page.screenshot({ path: `${OUT}-m-win.png` });
  await page.click('#ov-win [data-act="menu"]');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}-m-home2.png` });
  // 15x15 auf dem Handy
  await page.evaluate(() => { const f = window.__funkstille; f.startGame(f.makePuzzle('motif', { id: 'eule' })); });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}-m-game15.png` });
  const L = await page.evaluate(() => window.__funkstille.board.layout);
  log('Mobile 15x15 Zellgrösse:', L.u, 'px, Schrift', L.font);
  await ctx.close();
}

await browser.close();
console.log('Fehler in der Konsole:', errors.length ? errors : 'keine');
process.exit(errors.length ? 1 : 0);
