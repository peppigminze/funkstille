# funkstille

Ein Nonogramm-Logikpuzzle für den Browser: Du entschlüsselst verrauschte Funksprüche. Die Zahlen am Rand verraten, welche Pixel leuchten, und jedes gelöste Rätsel zeigt ein Motiv.

**Spielen:** https://peppigminze.github.io/funkstille/ (sobald GitHub Pages aktiviert ist, siehe unten)

Kein Framework, kein Build, keine externen Dateien. Läuft auf Handy und Desktop, mit Touch, Maus oder Tastatur.

## Spielen

Die Seite über einen Webserver öffnen (ES-Module laden nicht über `file://`):

```bash
python3 -m http.server 8080   # dann http://localhost:8080
```

## Inhalt

- **Funkarchiv:** 33 handgezeichnete Motive in drei Kanälen (5×5, 10×10, 15×15), von Herz und Kuhglocke bis Leuchtturm und Chalet
- **Tagesrätsel:** jeden Tag eine neue 10×10-Glyphe, für alle gleich (Seed = Datum), mit Serien-Zähler und Ergebnis zum Teilen
- **Rauschen:** endlos neue, spiegelsymmetrische Glyphen in drei Grössen
- **Tutorial:** sieben interaktive Schritte, die die wichtigsten Lösungstricks zeigen
- **Schlaue Tipps:** Der Tipp sucht zuerst Fehler. Ist alles richtig, zeigt er eine Zeile oder Spalte, aus der jetzt logisch etwas folgt, und markiert die sicheren Felder (auf Wunsch gleich eintragen)
- **Sterne:** gelöst · ohne Tipp und Fehler · unter der Zielzeit (5×5: 1:30, 10×10: 6:00, 15×15: 15:00)
- Bestzeiten, angefangene Rätsel (automatisch gespeichert), Rückgängig/Wiederholen, Pause, Neustart
- Einstellungen: Ton, fertige Linien automatisch durchstreichen, Einsteigerhilfe (Fehler sofort zeigen)

## Steuerung

| | Maus / Touch | Tastatur |
|---|---|---|
| Feld füllen | Tippen / Klicken | Leertaste oder Enter |
| Leer markieren | Werkzeug „Leer“ oder Rechtsklick | X |
| Linie ziehen | Ziehen (nur gerade Linien, zurückziehen nimmt Felder wieder weg) | – |
| Cursor | – | Pfeile oder WASD |
| Rückgängig / Wiederholen | Buttons | Z / Y (auch Strg+Z, Strg+Y) |
| Tipp · Werkzeug · Pause | Buttons | H · T · P oder Esc |

## Technik

- **Solver** (`js/solver.js`): vollständige Zeilenlogik über zwei dynamische Programme (O(n·k) pro Zeile). Er prüft, dass jedes Rätsel ohne Raten eindeutig lösbar ist, und liefert die Tipps.
- **Generator** (`js/generator.js`): Zufallsmuster mit Seed, gespiegelt und mit einem Schritt zellulärer Automaten geglättet. Zu einfache oder nicht eindeutig lösbare Muster werden verworfen.
- **Spielfeld** (`js/board.js`): Canvas mit Hi-DPI, Fadenkreuz, Linien-Aufblitzen und einer Scan-Animation beim Entschlüsseln. Gezeichnet wird nur, wenn sich etwas ändert.
- **Ton** (`js/audio.js`, `js/sfx.js`): WebAudio-Synthese ohne Audiodateien. Beim Ziehen spielt jede Zelle einen Ton der Pentatonik, eine Linie klingt dadurch wie eine kleine Melodie.
- **Speicher:** `localStorage` mit Fallback im Arbeitsspeicher (Präfix `funkstille:`).
- **Design „Röhrenradio“:** Bernstein auf warmem Schwarz wie ein altes Funkgerät, Logo und Überschriften in JetBrains Mono, Fliesstext in Sora (beide lokal gebündelt). Alle Farben stehen als CSS-Variablen in `css/base.css`; das Spielfeld liest sie von dort.
- Barrierefreiheit: volle Tastaturbedienung, Fokusfalle in Dialogen, `prefers-reduced-motion` wird respektiert.

## Struktur

```
index.html          Bildschirme, Dialoge, Icon-Sprite
css/base.css        Farbpalette (CSS-Variablen), Schriften, Bausteine
css/style.css       Spiel-Layout
js/main.js          App-Steuerung: Bildschirme, Spielrunde, Speichern, Tutorial
js/board.js         Canvas-Spielfeld und Eingabe
js/solver.js        Nonogramm-Logik (ohne DOM, in Node testbar)
js/generator.js     Seeds, Zufall, Glyphen
js/motifs.js        die 33 Motive als ASCII-Raster
js/sfx.js, audio.js Klänge
js/ui.js, store.js  DOM-Helfer, Speicher
tests/              Logik-Tests (node --test)
fonts/              Sora + JetBrains Mono (SIL Open Font License)
```

## Tests

```bash
npm test
```

Prüft unter anderem, dass alle 33 Motive per Logik eindeutig lösbar sind und der Generator symmetrische, lösbare Glyphen liefert. Neue Motive in `js/motifs.js` eintragen und den Test laufen lassen.

Browser-Smoke-Test (spielt die wichtigsten Abläufe auf Desktop und Handy durch und schlägt bei Konsolenfehlern fehl):

```bash
npm i --no-save playwright && npx playwright install chromium
python3 -m http.server 8080 &
node tools/smoke.mjs http://localhost:8080/
```

Mit `?debug` in der URL stellt die Seite einen kleinen Test-Hook bereit (`window.__funkstille`), sonst ändert sich nichts.

## GitHub Pages

Einmalig unter **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)`** aktivieren. Die Hub-Seite [peppigminze.com](https://peppigminze.com) findet das Projekt danach automatisch (Vorschaubild: `preview.png`).
