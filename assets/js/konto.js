import { konto, setzeKonto, setzeAngemeldet } from "./speicher.js";

const REGELN = {
  vorname: (v) => v.trim() ? "" : "Gib deinen Vornamen ein.",
  nachname: (v) => v.trim() ? "" : "Gib deinen Nachnamen ein.",
  email: (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()) ? "" : "Gib eine gültige E-Mail-Adresse ein, zum Beispiel name@beispiel.de.",
  telefon: (v) => !v.trim() || /^\+?[\d\s/()-]{6,20}$/.test(v.trim()) ? "" : "Die Telefonnummer darf nur Ziffern, Leerzeichen und + enthalten.",
  alter: (_, f) => f.checked ? "" : "Die Registrierung ist zurzeit erst ab 18 Jahren möglich.",
  agb: (_, f) => f.checked ? "" : "Stimme den AGB zu, um ein Konto zu erstellen.",
  einwilligung: (_, f) => f.checked ? "" : "Ohne diese Einwilligung können wir dein Spiel nicht auswerten.",
};

function pruefe(feld) {
  const text = REGELN[feld.name]?.(feld.value, feld) ?? "";
  const meldung = document.querySelector(`#${feld.name}-meldung`);
  if (meldung) meldung.textContent = text;
  feld.setAttribute("aria-invalid", String(Boolean(text)));
  return !text;
}

const registrierung = document.querySelector("#registrierung");
if (registrierung) {
  const felder = [...registrierung.elements].filter((f) => f.name);
  // Fehler verschwinden schon beim Tippen, damit die Seite beim nächsten Klick nicht springt.
  felder.forEach((f) => f.addEventListener("input", () => { if (f.getAttribute("aria-invalid") === "true") pruefe(f); }));
  registrierung.addEventListener("submit", (e) => {
    e.preventDefault();
    const falsch = felder.filter((f) => !pruefe(f));
    if (falsch.length) return falsch[0].focus();
    const wert = (n) => registrierung.elements[n].value.trim();
    const ok = setzeKonto({
      vorname: wert("vorname"), nachname: wert("nachname"), email: wert("email"), telefon: wert("telefon"),
      zugestimmt: new Date().toISOString(),
    });
    if (ok) location.href = "app.html";
    else document.querySelector("#formular-meldung").textContent = "Dein Browser erlaubt kein Speichern. Schalte den privaten Modus aus und versuche es erneut.";
  });
}

const anmeldung = document.querySelector("#anmeldung");
if (anmeldung) {
  anmeldung.addEventListener("submit", (e) => {
    e.preventDefault();
    const feld = anmeldung.elements.email;
    if (!pruefe(feld)) return feld.focus();
    const k = konto();
    if (k && k.email.toLowerCase() === feld.value.trim().toLowerCase()) {
      setzeAngemeldet(true);
      location.href = "app.html";
    } else {
      document.querySelector("#email-meldung").textContent = "In diesem Browser gibt es kein Konto mit dieser Adresse. Prüfe die Schreibweise oder registriere dich.";
      feld.focus();
    }
  });
}
