// HIER WIRD DIE KI ANGESCHLOSSEN.
//
// Diese Funktion bekommt das Video (Datei oder Link) und den angeklickten Spieler und soll zurückgeben:
// { aktionen: [...], wege: [[x, y], ...], lauf: { strecke, sprints, tempo }, orientierung }
// Das Format der Aktionen steht in daten.js. Fehlende Werte zeigt die Website als "noch nicht verfügbar".
//
// Solange BEREIT auf false steht, markiert der Nutzer seine Szenen selbst.

export const BEREIT = false;

export async function analysiere(/* dateiOderLink, { nummer, farbe, auswahl: { zeit, x, y } } */) {
  throw new Error("Die KI-Auswertung ist noch nicht angeschlossen.");
}
