// Klangdesign für funkstille: weiche Töne, Funk-Rauschen, kleine Melodien beim Ziehen.

// C-Dur-Pentatonik: klingt in jeder Reihenfolge harmonisch
const PENTA = [0, 2, 4, 7, 9];
const note = (n) => 261.63 * Math.pow(2, n / 12);

export function createSfx(audio) {
  return {
    /** Füllen: Tonhöhe hängt von der Position ab → Ziehen über eine Zeile spielt eine Melodie */
    fill(x, y) {
      const k = x + y;
      const n = PENTA[k % 5] + 12 * (Math.floor(k / 5) % 3);
      audio.tone({ freq: note(n + 12), type: 'triangle', dur: 0.11, vol: 0.11 });
    },
    cross() {
      audio.noise({ dur: 0.035, vol: 0.09, type: 'highpass', freq: 3200 });
    },
    clear() {
      audio.tone({ freq: 230, type: 'triangle', dur: 0.08, vol: 0.07, slide: 0.7 });
    },
    line() {
      audio.tone({ freq: note(16), type: 'sine', dur: 0.16, vol: 0.12 });
      audio.tone({ freq: note(21), type: 'sine', dur: 0.22, vol: 0.1, delay: 0.07 });
    },
    hint() {
      audio.noise({ dur: 0.32, vol: 0.06, type: 'bandpass', freq: 700, q: 2, sweep: 4.5 });
      audio.tone({ freq: note(19), type: 'sine', dur: 0.2, vol: 0.09, delay: 0.22 });
    },
    error() {
      audio.tone({ freq: 120, type: 'sawtooth', dur: 0.18, vol: 0.08, filter: 900 });
    },
    click() {
      audio.tone({ freq: 880, type: 'sine', dur: 0.05, vol: 0.06 });
    },
    /** Sieg: Rauschen, das sich zu einem klaren Akkord „einstellt“ */
    win() {
      audio.noise({ dur: 0.7, vol: 0.08, type: 'bandpass', freq: 400, q: 1.5, sweep: 8 });
      [0, 4, 7, 12, 16].forEach((n, i) => {
        audio.tone({ freq: note(n + 12), type: 'triangle', dur: 0.5, vol: 0.12, delay: 0.35 + i * 0.09 });
      });
      audio.tone({ freq: note(24), type: 'sine', dur: 1.2, vol: 0.08, delay: 0.85 });
    },
  };
}
