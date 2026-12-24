// Verbindung zum Auswertungsprogramm (Ordner "mac"). Es läuft auf deinem eigenen Rechner.
// Auf der öffentlichen GitHub-Seite gibt es dieses Programm nicht, dort markiert man Szenen selbst.

let da = null;

export async function serverDa() {
  if (da === null) {
    if (!["localhost", "127.0.0.1"].includes(location.hostname)) da = false;
    else da = await fetch("api/status").then((a) => a.ok && a.json()).then((a) => Boolean(a?.bereit)).catch(() => false);
  }
  return da;
}

async function frage(weg, daten) {
  let antwort;
  try {
    antwort = await fetch(`api/${weg}`, daten instanceof Blob ? { method: "POST", body: daten }
      : daten ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(daten) } : undefined);
  } catch { throw new Error("Das Halbraum-Programm antwortet nicht. Prüfe, ob das Terminal-Fenster noch offen ist."); }
  const inhalt = await antwort.json().catch(() => ({}));
  if (!antwort.ok) throw new Error(inhalt.meldung || "Das hat nicht geklappt. Versuche es noch einmal.");
  return inhalt;
}

export const ladeLink = (link) => frage("link", { link });
export const ladeDatei = (datei) => frage(`datei?name=${encodeURIComponent(datei.name)}`, datei);
export const starte = (id) => frage("analyse", { id });
export const stand = (id) => frage(`stand/${id}`);
export const folge = (id, klicks, ids) => frage("folge", { id, klicks, ids });
export const loesche = (id) => frage("loeschen", { id });

// Fragt jede Sekunde nach, bis einer der Schritte erreicht ist. abbruch() beendet das Warten.
export async function warte(id, schritte, melde, abbruch = () => false) {
  while (!abbruch()) {
    const s = await stand(id);
    if (s.schritt === "fehler") throw new Error(s.meldung);
    if (schritte.includes(s.schritt)) return s;
    melde(s);
    await new Promise((r) => setTimeout(r, 1000));
  }
  return null;
}
