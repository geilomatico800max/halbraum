// Aktionen, Kennzahlen und das erfundene Beispielspiel.
//
// Eine Aktion sieht immer so aus, egal ob sie von Hand oder später von der KI kommt:
// { t: Sekunde im Spiel, typ: "pass", ok: true, x: 0-105, y: 0-68, x2, y2 }
// x läuft immer in Angriffsrichtung. x, y, x2, y2 dürfen fehlen.

export const TYPEN = {
  pass:      { name: "Pass", mehr: "Pässe", ja: "angekommen", nein: "Fehlpass" },
  zweikampf: { name: "Zweikampf", mehr: "Zweikämpfe", ja: "gewonnen", nein: "verloren" },
  dribbling: { name: "Dribbling", mehr: "Dribblings", ja: "gelungen", nein: "Ballverlust" },
  abschluss: { name: "Abschluss", mehr: "Abschlüsse", ja: "aufs Tor", nein: "vorbei oder geblockt" },
  kontakt:   { name: "Ballaktion", mehr: "Ballaktionen", ja: "", nein: "" },
  gewinn:    { name: "Ballgewinn", mehr: "Ballgewinne", ja: "", nein: "" },
};

export const minute = (t) => Math.floor(t / 60) + 1;
export const uhr = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

export function beschreibe(a) {
  const typ = TYPEN[a.typ];
  if (a.typ === "pass" && !a.ok) return typ.nein;
  const zusatz = a.ok ? typ.ja : typ.nein;
  return zusatz ? `${typ.name}, ${zusatz}` : typ.name;
}

export function kennzahlen(aktionen) {
  const von = (typ) => aktionen.filter((a) => a.typ === typ);
  const quote = (typ) => {
    const alle = von(typ);
    const ok = alle.filter((a) => a.ok).length;
    return { alle: alle.length, ok, prozent: alle.length ? Math.round((ok / alle.length) * 100) : null };
  };
  return {
    ballaktionen: aktionen.filter((a) => a.typ !== "zweikampf").length,
    pass: quote("pass"),
    zweikampf: quote("zweikampf"),
    dribbling: quote("dribbling"),
    abschluss: quote("abschluss"),
    gewinn: von("gewinn").length,
  };
}

// Wählt die stärksten Szenen aus: Abschlüsse zuerst, dann Dribblings, Pässe ins letzte Drittel, Ballgewinne.
export function highlights(aktionen, anzahl = 10) {
  const punkte = (a) => {
    if (a.typ === "abschluss") return a.ok ? 100 : 70;
    if (!a.ok) return 0;
    if (a.typ === "dribbling") return 60 + (a.x ?? 0) / 10;
    if (a.typ === "pass" && a.x2 > 70 && a.x2 - a.x > 12) return 50 + (a.x2 - a.x) / 4;
    if (a.typ === "kontakt") return 45 + Math.min(4, (a.bis ?? a.t) - a.t); // lange am Ball zuerst
    if (a.typ === "gewinn") return 40;
    if (a.typ === "zweikampf") return 30;
    return 0;
  };
  return aktionen
    .map((a) => ({ a, p: punkte(a) }))
    .filter((e) => e.p > 0)
    .sort((m, n) => n.p - m.p)
    .slice(0, anzahl)
    .map((e) => e.a)
    .sort((m, n) => m.t - n.t);
}

// Fester Zufall, damit das Beispielspiel bei jedem Aufruf gleich aussieht.
function zufall(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function baueBeispiel() {
  const r = zufall(1908);
  const g = () => (r() + r() + r() - 1.5) / 1.5;
  const halt = (v, a, b) => Math.min(b, Math.max(a, v));
  const aktionen = [];
  const plan = [["pass", 46], ["zweikampf", 14], ["dribbling", 6], ["abschluss", 3], ["gewinn", 7]];
  for (const [typ, n] of plan) {
    for (let i = 0; i < n; i++) {
      const a = { t: Math.round(40 + r() * 5300), typ, ok: true };
      a.x = halt(55 + g() * 34, 14, 92);
      a.y = halt(41 + g() * 24, 5, 63);
      if (typ === "pass") {
        a.ok = r() < 0.8;
        a.x2 = halt(a.x + 6 + g() * 26, 4, 101);
        a.y2 = halt(a.y + g() * 26, 3, 65);
      } else if (typ === "abschluss") {
        a.x = 84 + r() * 10; a.y = 26 + r() * 18; a.ok = i !== 1;
        a.x2 = 105; a.y2 = a.ok ? 32 + r() * 4 : 25;
      } else if (typ === "dribbling") {
        a.ok = i % 3 !== 0; a.x2 = halt(a.x + 8 + r() * 8, 4, 98); a.y2 = halt(a.y + g() * 8, 4, 64);
      } else if (typ === "zweikampf") a.ok = r() < 0.57;
      for (const k of ["x", "y", "x2", "y2"]) if (a[k] !== undefined) a[k] = Math.round(a[k] * 10) / 10;
      aktionen.push(a);
    }
  }
  aktionen.sort((a, b) => a.t - b.t);
  const wege = Array.from({ length: 1400 }, () => [halt(53 + g() * 40, 3, 102), halt(41 + g() * 29, 2, 66)]);
  return { aktionen, wege };
}

const beispiel = baueBeispiel();

export const BEISPIEL = {
  id: "beispiel",
  beispiel: true,
  team: "FC Beispielstadt",
  gegner: "SV Musterdorf",
  datum: "2026-11-14",
  nummer: 8,
  dauer: 5400,
  aktionen: beispiel.aktionen,
  wege: beispiel.wege,
  lauf: { strecke: "10,4 km", sprints: "17", tempo: "28,3 km/h" },
  orientierung: "31",
  teamwerte: [
    ["Ballbesitz", 54, 46, " %"],
    ["Angekommene Pässe", 316, 251, ""],
    ["Abschlüsse", 13, 9, ""],
    ["Gewonnene Zweikämpfe", 58, 51, ""],
    ["Ballgewinne", 47, 42, ""],
  ],
  // Mitspieler erscheinen nur mit Nummer, nie mit Namen oder Gesicht.
  mitspieler: [
    [1, 24, 19, 0], [2, 41, 32, 0], [3, 38, 31, 0], [4, 47, 41, 1], [5, 44, 39, 0], [6, 51, 43, 1],
    [7, 29, 20, 3], [9, 18, 11, 4], [10, 36, 27, 1], [11, 23, 16, 0],
  ],
};
