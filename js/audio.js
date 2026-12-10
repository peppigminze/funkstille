// Kleiner WebAudio-Synth: alle Klänge entstehen im Code, es gibt keine Audiodateien.
// Browser erlauben Ton erst nach einer Nutzeraktion, deshalb wird der Kontext beim ersten
// Tippen bzw. Tastendruck erzeugt. Stumm geschaltet werden gar keine Knoten mehr angelegt.

export function createAudio({ muted = false, volume = 0.55 } = {}) {
  let ctx = null;
  let master = null;
  let noiseBuf = null;
  let isMuted = muted;

  function ensure() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      return ctx;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
    } catch {
      return null;
    }
    master = ctx.createGain();
    master.gain.value = isMuted ? 0 : volume;
    // Sanfter Kompressor, damit viele gleichzeitige Klänge nicht übersteuern
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    master.connect(comp);
    comp.connect(ctx.destination);
    // 1 Sekunde weisses Rauschen, wird für Klicks, Rauschen und Explosionen wiederverwendet
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return ctx;
  }

  const unlock = () => ensure();
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock);

  /** Einzelner Ton mit kurzer Hüllkurve. slide = Faktor, auf den die Frequenz gleitet. */
  function tone({ freq = 440, type = 'sine', dur = 0.12, vol = 0.3, attack = 0.005, slide = 0, delay = 0, filter = 0 } = {}) {
    if (isMuted) return;
    const c = ensure();
    if (!c) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = o;
    if (filter) {
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = filter;
      o.connect(f);
      node = f;
    }
    node.connect(g);
    g.connect(master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /** Gefiltertes Rauschen (Klick, Zischen, Knall). sweep = Faktor für die Filterfrequenz. */
  function noise({ dur = 0.1, vol = 0.2, type = 'bandpass', freq = 2000, q = 1, delay = 0, sweep = 0 } = {}) {
    if (isMuted) return;
    const c = ensure();
    if (!c) return;
    const t = c.currentTime + delay;
    const s = c.createBufferSource();
    s.buffer = noiseBuf;
    s.loop = true;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    f.Q.value = q;
    if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(40, freq * sweep), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f);
    f.connect(g);
    g.connect(master);
    s.start(t, Math.random() * 0.5);
    s.stop(t + dur + 0.05);
  }

  return {
    tone,
    noise,
    get muted() {
      return isMuted;
    },
    setMuted(m) {
      isMuted = !!m;
      if (master && ctx) master.gain.setTargetAtTime(isMuted ? 0 : volume, ctx.currentTime, 0.02);
    },
  };
}
