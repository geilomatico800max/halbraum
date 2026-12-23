// Speichert Konto und Spiele nur in diesem Browser. Später ersetzt ein Server diese Datei.
const lies = (k, sonst) => { try { return JSON.parse(localStorage.getItem(k)) ?? sonst; } catch { return sonst; } };
const schreib = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

export const konto = () => lies("hr-konto", null);
export const angemeldet = () => Boolean(konto()) && lies("hr-angemeldet", false);
export const setzeKonto = (k) => schreib("hr-konto", k) && schreib("hr-angemeldet", true);
export const setzeAngemeldet = (ja) => schreib("hr-angemeldet", ja);
export const spiele = () => lies("hr-spiele", []);
export function sichereSpiel(spiel) {
  const rest = spiele().filter((s) => s.id !== spiel.id);
  return schreib("hr-spiele", [spiel, ...rest]);
}
export const loescheSpiel = (id) => schreib("hr-spiele", spiele().filter((s) => s.id !== id));
export function loescheAlles() {
  try { ["hr-konto", "hr-angemeldet", "hr-spiele"].forEach((k) => localStorage.removeItem(k)); } catch { /* nichts gespeichert */ }
}
