// Speicher: localStorage mit Fallback im Arbeitsspeicher
// (z. B. privater Modus oder gesperrter Speicher). Kaputte Einträge liefern den Standardwert.

/**
 * @param {string} prefix  Namensraum, damit sich Projekte auf derselben Domain nicht in die Quere kommen
 */
export function createStore(prefix) {
  const mem = new Map();
  let ok = false;
  try {
    const probe = `${prefix}:__probe__`;
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    ok = true;
  } catch {
    ok = false;
  }
  const key = (k) => `${prefix}:${k}`;

  return {
    /** true, wenn Daten einen Neustart des Browsers überleben */
    persistent: ok,
    get(k, fallback = null) {
      try {
        const raw = ok ? localStorage.getItem(key(k)) : (mem.get(key(k)) ?? null);
        if (raw == null) return fallback;
        return JSON.parse(raw);
      } catch {
        return fallback;
      }
    },
    set(k, value) {
      const raw = JSON.stringify(value);
      try {
        if (ok) localStorage.setItem(key(k), raw);
        else mem.set(key(k), raw);
      } catch {
        mem.set(key(k), raw); // Speicher voll → wenigstens für diese Sitzung behalten
      }
    },
    remove(k) {
      try {
        if (ok) localStorage.removeItem(key(k));
      } catch {
        /* egal */
      }
      mem.delete(key(k));
    },
  };
}
