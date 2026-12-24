import { BEISPIEL, TYPEN, beschreibe, highlights, kennzahlen, minute, uhr } from "./daten.js";
import { feld } from "./feld.js";
import * as ki from "./analyse.js";
import * as speicher from "./speicher.js";

const buehne = document.querySelector("#app");
const videos = new Map(); // Spiel-ID -> Videodatei. Bleibt nur im geöffneten Tab, wird nie übertragen.

// Erkennt, was hinter einem Link steckt. "direkt" kann der Browser selbst abspielen,
// "plattform" (Veo, Hudl, YouTube ...) ist eine Webseite und braucht später den Server.
function pruefeLink(text) {
  let url;
  try { url = new URL(/^[a-z]+:/i.test(text.trim()) ? text.trim() : `https://${text.trim()}`); } catch { return null; }
  if (url.protocol !== "https:" && url.hostname !== "localhost" || !url.hostname.includes(".") && url.hostname !== "localhost") return null;
  const von = (d) => url.hostname === d || url.hostname.endsWith(`.${d}`);
  if (von("dropbox.com") && /\.(mp4|mov|m4v|webm)$/i.test(url.pathname)) { url.searchParams.delete("dl"); url.searchParams.set("raw", "1"); return { art: "direkt", url: url.href, name: "Dropbox" }; }
  if (/\.(mp4|mov|m4v|webm)$/i.test(url.pathname)) return { art: "direkt", url: url.href, name: url.hostname };
  const name = von("veo.co") || von("veo.com") ? "Veo" : von("hudl.com") ? "Hudl" : von("youtube.com") || von("youtu.be") ? "YouTube" : url.hostname.replace(/^www\./, "");
  return { art: "plattform", url: url.href, name };
}

// Liefert das Video eines Spiels, egal ob aus einer Datei oder von einem direkten Link.
function quelle(spiel) {
  if (spiel.server && server) return { url: `api/video/${spiel.server}`, cors: "", frei: () => {} };
  const datei = videos.get(spiel.id);
  if (datei) { const url = URL.createObjectURL(datei); return { url, cors: "", frei: () => URL.revokeObjectURL(url) }; }
  if (spiel.link?.art === "direkt") return { url: spiel.link.url, cors: spiel.link.cors ? 'crossorigin="anonymous"' : "", frei: () => {} };
  return null;
}
let aufraeumen = () => {};
let server = false; // true, wenn das Auswertungsprogramm auf diesem Rechner läuft

const sicher = (s) => String(s ?? "").replace(/[&<>"']/g, (z) => `&#${z.charCodeAt(0)};`);
const datum = (d) => d ? new Date(`${d}T12:00`).toLocaleDateString("de-DE", { day: "numeric", month: "long", year: "numeric" }) : "Ohne Datum";
const $ = (s, w = buehne) => w.querySelector(s);
const $$ = (s, w = buehne) => [...w.querySelectorAll(s)];

function route() {
  aufraeumen(); aufraeumen = () => {};
  const [seite, id] = location.hash.replace(/^#\/?/, "").split("/");
  // Das Beispielspiel darf jeder ansehen, alles andere braucht ein Konto.
  if (!speicher.angemeldet() && !(seite === "spiel" && id === "beispiel")) return location.replace("anmelden.html");
  document.querySelectorAll("[data-nur-konto]").forEach((e) => { e.hidden = !speicher.angemeldet(); });
  document.querySelectorAll("[data-nur-gast]").forEach((e) => { e.hidden = speicher.angemeldet(); });
  if (seite === "neu") neuesSpiel();
  else if (seite === "spiel") spielSeite(id);
  else if (seite === "konto") kontoSeite();
  else uebersicht();
  document.querySelectorAll(".kopf nav a").forEach((a) => {
    a.toggleAttribute("aria-current", a.getAttribute("href") === `#/${seite}`);
  });
  window.scrollTo(0, 0);
}

/* ---------- Übersicht ---------- */
function uebersicht() {
  const eigene = speicher.spiele();
  const zeile = (s) => {
    const k = kennzahlen(s.aktionen);
    return `<tr><td><a href="#/spiel/${s.id}">${sicher(s.team)} gegen ${sicher(s.gegner)}</a>${s.beispiel ? '<br><span class="leise klein">Beispielspiel mit erfundenen Daten</span>' : ""}</td>
      <td class="nur-breit">${datum(s.datum)}</td><td class="zahl">${s.nummer}</td><td class="zahl">${s.aktionen.length}</td>
      <td class="zahl nur-breit">${k.pass.prozent === null ? "–" : k.pass.prozent + " %"}</td></tr>`;
  };
  buehne.innerHTML = `
    <div class="app-kopf"><div><h1>Hallo ${sicher(speicher.konto().vorname)}</h1>
      <p class="leise">${eigene.length ? "Hier findest du alle deine Spiele." : "Lade dein erstes Spiel hoch oder sieh dir das Beispiel an."}</p></div>
      <a class="knopf" href="#/neu">Spiel hochladen</a></div>
    <div class="scroll"><table class="spieltabelle"><thead><tr><th>Spiel</th><th class="nur-breit">Datum</th><th class="zahl">Trikot</th><th class="zahl">Aktionen</th><th class="zahl nur-breit">Passquote</th></tr></thead>
    <tbody>${eigene.map(zeile).join("")}${zeile(BEISPIEL)}</tbody></table></div>`;
}

/* ---------- Konto ---------- */
function kontoSeite() {
  const k = speicher.konto();
  buehne.innerHTML = `<div class="schmal"><div class="app-kopf"><h1>Dein Konto</h1></div>
    <dl class="datenliste"><div><dt>Name</dt><dd>${sicher(k.vorname)} ${sicher(k.nachname)}</dd></div>
    <div><dt>E-Mail</dt><dd>${sicher(k.email)}</dd></div><div><dt>Telefon</dt><dd>${sicher(k.telefon) || "Nicht angegeben"}</dd></div>
    <div><dt>Gespeichert</dt><dd>Nur in diesem Browser, nicht auf einem Server</dd></div></dl>
    <div class="knopf-reihe" style="margin-top:28px"><button class="knopf" id="abmelden">Abmelden</button>
    <button class="knopf zweit" id="loeschen">Konto und Spiele löschen</button></div>
    <div id="sicher" class="hinweis" style="margin-top:20px" hidden><p>Damit löschst du dein Konto und alle Auswertungen endgültig aus diesem Browser.</p>
    <div class="knopf-reihe" style="margin-top:12px"><button class="knopf" id="ja">Endgültig löschen</button><button class="knopf zweit" id="nein">Behalten</button></div></div></div>`;
  $("#abmelden").onclick = () => { speicher.setzeAngemeldet(false); location.href = "index.html"; };
  $("#loeschen").onclick = () => { $("#sicher").hidden = false; $("#nein").focus(); };
  $("#nein").onclick = () => { $("#sicher").hidden = true; };
  $("#ja").onclick = () => { speicher.loescheAlles(); location.href = "index.html"; };
}

/* ---------- Spiel hochladen ---------- */
function neuesSpiel() {
  let datei = null, link = null, auswahl = null, url = null, geladen = null, lauf = 0;
  aufraeumen = () => { lauf++; if (url) URL.revokeObjectURL(url); };
  buehne.innerHTML = `
    <div class="app-kopf"><div><h1>Spiel hochladen</h1><p class="leise">Link einfügen oder Datei auswählen, dich anklicken, fertig.</p></div></div>
    <form id="link-form" novalidate style="margin:0 0 28px"><div class="feldgruppe"><label for="link">Link zum Spielvideo</label>
      <div class="link-zeile"><input id="link" type="url" inputmode="url" placeholder="https://" autocomplete="off" aria-describedby="link-meldung"><button class="knopf">Link übernehmen</button></div>
      <p class="meldung" id="link-meldung" role="alert"></p>
      <p class="klein leise">${server ? "Freigabelink von Google Drive, Dropbox, Nextcloud oder ein direkter Videolink." : "Zum Beispiel von Veo, Hudl, YouTube oder Dropbox."}</p></div></form>
    <div class="feldgruppe"><label for="datei">Oder Videodatei auswählen <span class="leise">(MP4, MOV oder WebM)</span></label>
      <input type="file" id="datei" accept="video/*"><p class="meldung" id="datei-meldung" role="alert"></p>
      <p class="klein leise">Bei Veo und Hudl kannst du dein Spiel als Videodatei herunterladen, wenn dein Verein das erlaubt. Das Video bleibt auf deinem Gerät.</p></div>
    <p class="hinweis" id="lade-text" role="status" style="margin-top:24px" hidden></p>
    <div id="weiter" hidden>
      <p class="hinweis block" id="plattform-hinweis" role="status" hidden></p>
      <div class="block" id="bild-auswahl"><h2>Welcher Spieler bist du?</h2><p class="leise">Spule zu einer Stelle, an der du gut zu sehen bist, und klicke dich im Bild an.</p>
        <div class="video-buehne"><video id="video" playsinline muted preload="metadata"></video><div class="marker" id="marker" hidden></div></div>
        <div class="regler"><button type="button" class="knopf zweit" id="abspielen">Abspielen</button>
          <input type="range" id="zeit" min="0" max="1000" value="0" aria-label="Stelle im Video" style="accent-color:var(--blau)"><output id="zeit-text">0:00</output></div>
        <p class="klein" id="auswahl-text" role="status">Noch kein Spieler ausgewählt.</p></div>
      <form id="angaben" novalidate>
        <div class="felder">
          <div class="feldgruppe"><label for="team">Deine Mannschaft</label><input id="team" name="team" maxlength="60"></div>
          <div class="feldgruppe"><label for="gegner">Gegner</label><input id="gegner" name="gegner" maxlength="60"></div>
          <div class="feldgruppe"><label for="nummer">Deine Trikotnummer</label><input id="nummer" name="nummer" type="number" min="1" max="99" inputmode="numeric"></div>
          <div class="feldgruppe"><label for="farbe">Deine Trikotfarbe</label><input id="farbe" name="farbe" maxlength="30"></div>
          <div class="feldgruppe"><label for="datum">Spieldatum <span class="leise">(freiwillig)</span></label><input id="datum" name="datum" type="date"></div>
        </div>
        <label class="haken"><input type="checkbox" name="rechte"><span>Ich darf dieses Video verwenden, und die gefilmten Personen sind mit der Auswertung einverstanden.</span></label>
        <p class="meldung" id="angaben-meldung" role="alert"></p>
        <div><button class="knopf" id="absenden">Auswertung starten</button></div>
      </form></div>`;
  const video = $("#video"), marker = $("#marker"), zeit = $("#zeit");
  const setzeMarker = () => { marker.hidden = !auswahl || Math.abs(video.currentTime - auswahl.zeit) > 0.3; };

  const zeigeBild = (ja) => {
    auswahl = null; marker.hidden = true;
    $("#auswahl-text").textContent = "Noch kein Spieler ausgewählt.";
    $("#bild-auswahl").hidden = !ja; $("#plattform-hinweis").hidden = ja;
    $("#absenden").textContent = ja ? "Auswertung starten" : "Spiel speichern";
  };
  // Mit laufendem Programm holt der Server das Video, egal ob Link oder Datei.
  const holeVomServer = async (auftrag, meldung) => {
    const nr = ++lauf;
    $("#weiter").hidden = true; video.pause(); datei = null; link = null; geladen = null; meldung.textContent = "";
    $("#lade-text").hidden = false; $("#lade-text").textContent = "Video wird geladen …";
    try {
      const { id } = await auftrag();
      const s = await ki.warte(id, ["bereit", "fertig"], (z) => { $("#lade-text").textContent = z.anteil ? `Video wird geladen: ${Math.round(z.anteil * 100)} %` : "Video wird geladen …"; }, () => nr !== lauf);
      if (!s) return;
      geladen = id; zeigeBild(true); video.removeAttribute("crossorigin"); video.src = `api/video/${id}`;
    } catch (err) { if (nr === lauf) meldung.textContent = err.message; }
    if (nr === lauf) $("#lade-text").hidden = true;
  };
  $("#link-form").onsubmit = (e) => {
    e.preventDefault();
    if (server) {
      const text = $("#link").value.trim();
      $("#datei").value = "";
      return holeVomServer(() => ki.ladeLink(/^[a-z]+:/i.test(text) ? text : `https://${text}`), $("#link-meldung"));
    }
    const neu = pruefeLink($("#link").value);
    $("#link-meldung").textContent = neu ? "" : "Das ist kein gültiger Link. Er muss mit https:// beginnen.";
    if (!neu) return $("#link").focus();
    link = neu; datei = null; $("#datei").value = ""; $("#datei-meldung").textContent = "";
    video.pause();
    if (link.art === "direkt") {
      zeigeBild(true); $("#weiter").hidden = true;
      link.cors = true; video.crossOrigin = "anonymous"; video.src = link.url;
      return;
    }
    video.removeAttribute("src"); video.load();
    zeigeBild(false); $("#weiter").hidden = false;
    $("#plattform-hinweis").textContent = `Link von ${link.name} erkannt. Er wird mit deinem Spiel gespeichert, aber noch nicht automatisch ausgewertet. Dich erkennt die KI später an Trikotnummer und Trikotfarbe.`;
  };

  $("#datei").onchange = (e) => {
    datei = e.target.files[0]; if (!datei) return;
    if (server) { const d = datei; $("#link").value = ""; $("#link-meldung").textContent = ""; return holeVomServer(() => ki.ladeDatei(d), $("#datei-meldung")); }
    $("#datei-meldung").textContent = "";
    if (url) URL.revokeObjectURL(url);
    link = null; $("#link").value = ""; $("#link-meldung").textContent = "";
    zeigeBild(true);
    video.removeAttribute("crossorigin");
    video.src = url = URL.createObjectURL(datei);
  };
  video.onloadedmetadata = () => { $("#weiter").hidden = false; video.currentTime = Math.min(1, video.duration / 2); };
  video.onerror = () => {
    if (!video.getAttribute("src")) return;
    if (link?.cors) { // Manche Server erlauben nur das Abspielen, nicht das Weiterverarbeiten.
      link.cors = false; video.removeAttribute("crossorigin"); video.src = link.url; return;
    }
    if (link) { $("#weiter").hidden = true; $("#link-meldung").textContent = "Unter diesem Link lässt sich kein Video öffnen. Prüfe, ob er ohne Anmeldung erreichbar ist, oder wähle die Videodatei aus."; return; }
    $("#weiter").hidden = true;
    $("#datei-meldung").textContent = "Dein Browser kann dieses Video nicht öffnen. Speichere es als MP4 (H.264) und wähle es erneut aus.";
  };
  video.ontimeupdate = () => { zeit.value = (video.currentTime / video.duration) * 1000 || 0; $("#zeit-text").textContent = uhr(video.currentTime); setzeMarker(); };
  video.onplay = () => { $("#abspielen").textContent = "Anhalten"; };
  video.onpause = () => { $("#abspielen").textContent = "Abspielen"; };
  $("#abspielen").onclick = () => video.paused ? video.play() : video.pause();
  zeit.oninput = () => { video.pause(); video.currentTime = (zeit.value / 1000) * video.duration; };
  video.onclick = (e) => {
    video.pause();
    // Das Bild kann schwarze Ränder haben, deshalb auf die echte Bildfläche umrechnen.
    const r = video.getBoundingClientRect(), f = Math.min(r.width / video.videoWidth, r.height / video.videoHeight);
    const x = (e.clientX - r.left - (r.width - video.videoWidth * f) / 2) / (video.videoWidth * f);
    const y = (e.clientY - r.top - (r.height - video.videoHeight * f) / 2) / (video.videoHeight * f);
    if (x < 0 || x > 1 || y < 0 || y > 1) return;
    auswahl = { zeit: video.currentTime, x: +x.toFixed(4), y: +y.toFixed(4) };
    marker.style.left = `${e.clientX - r.left}px`; marker.style.top = `${e.clientY - r.top}px`;
    setzeMarker();
    $("#auswahl-text").textContent = `Spieler bei ${uhr(auswahl.zeit)} ausgewählt. Klicke erneut, um die Auswahl zu ändern.`;
  };

  $("#angaben").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target.elements, meldung = $("#angaben-meldung");
    const n = Number(f.nummer.value);
    const fehler = !auswahl && link?.art !== "plattform" ? ["Klicke dich zuerst im Video an.", video]
      : !f.team.value.trim() ? ["Gib deine Mannschaft ein.", f.team]
      : !f.gegner.value.trim() ? ["Gib den Gegner ein.", f.gegner]
      : !(Number.isInteger(n) && n >= 1 && n <= 99) ? ["Gib eine Trikotnummer von 1 bis 99 ein.", f.nummer]
      : !f.farbe.value.trim() ? ["Gib deine Trikotfarbe ein.", f.farbe]
      : !f.rechte.checked ? ["Bestätige, dass du das Video verwenden darfst.", f.rechte] : null;
    if (fehler) { meldung.textContent = fehler[0]; fehler[1].scrollIntoView({ block: "center" }); fehler[1].focus?.(); return; }
    const spiel = {
      id: `s${Date.now().toString(36)}`, team: f.team.value.trim(), gegner: f.gegner.value.trim(), datum: f.datum.value,
      server: geladen, klicks: geladen ? [auswahl] : undefined, ids: geladen ? [] : undefined,
      nummer: n, farbe: f.farbe.value.trim(), dauer: video.duration || null, auswahl, link, datei: datei?.name, groesse: datei?.size, aktionen: [],
    };
    if (geladen) {
      try { await ki.starte(geladen); } catch (err) { meldung.textContent = err.message; return; }
    }
    if (!speicher.sichereSpiel(spiel)) { meldung.textContent = "Dein Browser erlaubt kein Speichern. Schalte den privaten Modus aus und versuche es erneut."; return; }
    if (datei) videos.set(spiel.id, datei);
    location.hash = `#/spiel/${spiel.id}`;
  };
}

/* ---------- Auswertung ---------- */
function spielSeite(id) {
  const spiel = id === "beispiel" ? BEISPIEL : speicher.spiele().find((s) => s.id === id);
  if (!spiel) {
    buehne.innerHTML = `<div class="leer"><h2>Dieses Spiel gibt es nicht mehr</h2><p>Es wurde gelöscht oder in einem anderen Browser angelegt.</p><a class="knopf" href="#/">Zu deinen Spielen</a></div>`;
    return;
  }
  const reiter = [["spieler", "Spieler"], ["team", "Mannschaft"], ["highlights", "Highlight-Video"]];
  if (spiel.server) reiter.push(["szenen", "Szenen ergänzen"]);
  else if (!spiel.beispiel) reiter.unshift(["szenen", "Szenen markieren"]);
  buehne.innerHTML = `
    <div class="app-kopf"><div><h1>${sicher(spiel.team)} gegen ${sicher(spiel.gegner)}</h1>
      <p class="leise">Nummer ${spiel.nummer}, ${datum(spiel.datum)}</p></div>
      ${spiel.beispiel ? "" : '<button class="textknopf" id="spiel-weg">Spiel löschen</button>'}</div>
    ${spiel.beispiel ? '<p class="hinweis klein" style="margin-bottom:24px">Beispielspiel: Mannschaften, Spieler und alle Zahlen sind erfunden.</p>' : ""}
    <div class="reiter" role="tablist">${reiter.map(([k, n]) => `<button role="tab" id="tab-${k}" data-tab="${k}" aria-controls="inhalt">${n}</button>`).join("")}</div>
    <div id="inhalt" role="tabpanel" tabindex="-1"></div>`;
  const inhalt = $("#inhalt");
  let stop = () => {};
  aufraeumen = () => stop();
  const zeige = (k) => {
    stop(); stop = () => {};
    $$("[data-tab]").forEach((b) => { const an = b.dataset.tab === k; b.setAttribute("aria-selected", an); b.tabIndex = an ? 0 : -1; });
    inhalt.setAttribute("aria-labelledby", `tab-${k}`);
    stop = ({ szenen: tabSzenen, spieler: spiel.server ? tabKI : tabSpieler, team: tabTeam, highlights: tabHighlights })[k](inhalt, spiel, zeige) || (() => {});
  };
  $$("[data-tab]").forEach((b, i, alle) => {
    b.onclick = () => zeige(b.dataset.tab);
    b.onkeydown = (e) => {
      const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (d) { const z = alle[(i + d + alle.length) % alle.length]; z.focus(); zeige(z.dataset.tab); }
    };
  });
  if ($("#spiel-weg")) {
    $("#spiel-weg").onclick = (e) => {
      if (e.target.dataset.sicher) { if (spiel.server && server) ki.loesche(spiel.server).catch(() => {}); speicher.loescheSpiel(spiel.id); videos.delete(spiel.id); location.hash = "#/"; }
      else { e.target.dataset.sicher = "1"; e.target.textContent = "Wirklich löschen?"; }
    };
  }
  zeige(reiter[0][0] === "szenen" && spiel.aktionen.length ? "spieler" : reiter[0][0]);
}

function tabSpieler(ziel, spiel, zeige) {
  if (!spiel.aktionen.length) {
    ziel.innerHTML = `<div class="leer"><h2>Noch keine Aktionen</h2><p>Die automatische Auswertung ist noch nicht angeschlossen. Markiere deine Szenen im Video, dann rechnet die Seite deine Werte aus.</p><button class="knopf" id="hin">Szenen markieren</button></div>`;
    $("#hin").onclick = () => zeige("szenen");
    return;
  }
  const k = kennzahlen(spiel.aktionen), letzte = Math.max(90, Math.ceil((spiel.dauer || 0) / 60));
  const q = (w) => w.alle ? `${w.ok} von ${w.alle}` : "0";
  const fehlt = "Noch nicht verfügbar";
  const werte = [
    ["Ballaktionen", k.ballaktionen, "Pässe, Dribblings, Abschlüsse und Ballgewinne"],
    ["Angekommene Pässe", q(k.pass), k.pass.prozent === null ? "" : `${k.pass.prozent} % Passquote, ${k.pass.alle - k.pass.ok} Fehlpässe`],
    ["Gewonnene Zweikämpfe", q(k.zweikampf), k.zweikampf.prozent === null ? "" : `${k.zweikampf.prozent} % gewonnen`],
    ["Gelungene Dribblings", q(k.dribbling), ""],
    ["Abschlüsse aufs Tor", q(k.abschluss), ""],
    ["Ballgewinne", k.gewinn, ""],
    ["Laufstrecke", spiel.lauf?.strecke ?? "–", spiel.lauf ? "Schätzwert aus dem Video" : fehlt],
    ["Sprints", spiel.lauf?.sprints ?? "–", spiel.lauf ? "Schätzwert aus dem Video" : fehlt],
    ["Höchsttempo", spiel.lauf?.tempo ?? "–", spiel.lauf ? "Schätzwert aus dem Video" : fehlt],
    ["Vororientierung", spiel.orientierung ?? "–", spiel.orientierung ? "Schulterblicke vor der Ballannahme, experimentell" : fehlt],
  ];
  const knoepfe = [["alle", "Alle Aktionen"], ...Object.entries(TYPEN).filter(([t]) => spiel.aktionen.some((a) => a.typ === t)).map(([t, v]) => [t, v.mehr]), ["heat", "Heatmap"]];
  ziel.innerHTML = `
    <div class="bericht"><div class="tafel">
      <div class="auswahl" role="group" aria-label="Was das Spielfeld zeigt">${knoepfe.map(([t, n]) => `<button data-filter="${t}" aria-pressed="${t === "alle"}">${n}</button>`).join("")}</div>
      <div id="feld"></div>
      <div class="legende" id="legende"></div>
      <div class="regler"><input type="range" id="bis" min="1" max="${letzte}" value="${letzte}" aria-label="Bis zur Spielminute"><output id="bis-text"></output></div></div>
    <table class="werte"><thead><tr><th>Wert</th><th class="zahl">Nummer ${spiel.nummer}</th></tr></thead><tbody>
      ${werte.map(([n, w, z]) => `<tr><td>${n}${z ? `<small>${z}</small>` : ""}</td><td class="zahl wert">${w}</td></tr>`).join("")}</tbody></table></div>
    <div class="block"><h2>Wann du im Spiel warst</h2><p class="leise">Aktionen je Viertelstunde</p><div id="verlauf"></div></div>
    <div class="block"><h2>Alle Aktionen</h2><div class="scroll" style="max-height:420px;overflow-y:auto" tabindex="0" aria-label="Liste aller Aktionen"><table class="werte"><thead><tr><th>Minute</th><th>Aktion</th></tr></thead>
      <tbody>${spiel.aktionen.map((a) => `<tr><td>${minute(a.t)}.</td><td>${beschreibe(a)}</td></tr>`).join("")}</tbody></table></div></div>`;
  let filter = "alle";
  const zeichne = () => {
    const bis = Number($("#bis").value), heat = filter === "heat";
    const passend = spiel.aktionen.filter((a) => minute(a.t) <= bis && (filter === "alle" || heat || a.typ === filter));
    const ohneOrt = passend.filter((a) => a.x === undefined).length;
    // Laufwege haben keine Uhrzeit, deshalb gilt der Regler nicht für die Heatmap der ganzen Partie.
    const wege = heat ? spiel.wege ?? passend.filter((a) => a.x !== undefined).map((a) => [a.x, a.y]) : null;
    feld($("#feld"), { aktionen: heat ? [] : passend, wege, titel: heat ? "Heatmap der Positionen" : "Aktionen auf dem Spielfeld" });
    $("#bis").disabled = heat && Boolean(spiel.wege);
    $("#bis-text").textContent = heat && spiel.wege ? "Ganzes Spiel" : `Bis ${bis}. Min.`;
    $("#legende").innerHTML = heat ? `<span>Je heller, desto öfter warst du dort.</span>`
      : `<span><i class="voll"></i>gelungen</span><span><i></i>nicht gelungen</span>${ohneOrt ? `<span>${ohneOrt} ohne Position auf dem Feld</span>` : ""}`;
  };
  $$("[data-filter]", ziel).forEach((b) => { b.onclick = () => {
    filter = b.dataset.filter;
    $$("[data-filter]", ziel).forEach((c) => c.setAttribute("aria-pressed", c === b));
    zeichne();
  }; });
  $("#bis").oninput = zeichne;
  zeichne();
  verlauf($("#verlauf"), spiel.aktionen, letzte);
}

function verlauf(ziel, aktionen, letzte) {
  const n = Math.ceil(letzte / 15), zahl = Array(n).fill(0);
  aktionen.forEach((a) => { zahl[Math.min(n - 1, Math.floor((minute(a.t) - 1) / 15))]++; });
  const max = Math.max(...zahl, 1), W = Math.max(ziel.clientWidth, 320), b = W / n, breite = Math.min(56, b * 0.5);
  ziel.innerHTML = `<svg class="balken" viewBox="0 0 ${W} 220" role="img" aria-label="Aktionen je Viertelstunde: ${zahl.join(", ")}">
    <path d="M0 180.5H${W}" stroke="#8f897b"/>${zahl.map((z, i) => {
      const h = (z / max) * 145, x = i * b + (b - breite) / 2, r = Math.min(4, h);
      return `${z ? `<path d="M${x} 180V${180 - h + r}q0 ${-r} ${r} ${-r}H${x + breite - r}q${r} 0 ${r} ${r}V180Z" fill="#14284b"><title>${z} Aktionen</title></path>` : ""}
      <text x="${i * b + b / 2}" y="${172 - h}" text-anchor="middle" font-size="17" font-weight="650">${z}</text>
      <text x="${i * b + b / 2}" y="206" text-anchor="middle" font-size="${b < 60 ? 12 : 15}" fill="#56524a">${i * 15 + 1}–${Math.min(letzte, (i + 1) * 15)}</text>`;
    }).join("")}</svg>`;
}

function tabTeam(ziel, spiel) {
  if (!spiel.teamwerte) {
    ziel.innerHTML = `<div class="leer"><h2>Noch keine Mannschaftswerte</h2><p>Dafür muss die KI alle Spieler im Video verfolgen. Das ist noch nicht angeschlossen. Im Beispielspiel siehst du, wie es aussehen wird.</p><a class="knopf zweit" href="#/spiel/beispiel">Beispielspiel ansehen</a></div>`;
    return;
  }
  const k = kennzahlen(spiel.aktionen);
  const alle = [...spiel.mitspieler, [spiel.nummer, k.pass.alle, k.pass.ok, k.abschluss.alle]].sort((a, b) => a[0] - b[0]);
  ziel.innerHTML = `<div class="zweier" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,380px),1fr))"><div>
    <div class="teamnamen"><span><i></i>${sicher(spiel.team)}</span><span><i></i>${sicher(spiel.gegner)}</span></div>
    <div class="teamwerte">${spiel.teamwerte.map(([n, a, b, e]) => `<div class="zeile"><span class="name">${n}</span><span class="links">${a}${e}</span>
      <span class="spur"><i style="flex:${a}"></i><i style="flex:${b}"></i></span><span class="rechts">${b}${e}</span></div>`).join("")}</div></div>
    <div><table class="werte"><thead><tr><th>Trikot</th><th class="zahl">Pässe</th><th class="zahl">Angekommen</th><th class="zahl">Abschlüsse</th></tr></thead>
    <tbody>${alle.map(([n, p, o, s]) => `<tr${n === spiel.nummer ? ' style="background:var(--blau-hell);font-weight:650"' : ""}><td>&nbsp;${n}${n === spiel.nummer ? " (du)" : ""}</td><td class="zahl">${p}</td><td class="zahl">${Math.round((o / p) * 100)} %</td><td class="zahl">${s}</td></tr>`).join("")}</tbody></table>
    <p class="klein leise" style="margin-top:14px">Mitspieler erscheinen nur mit ihrer Trikotnummer.</p></div></div>`;
}

/* ---------- Automatische Auswertung ---------- */
function tabKI(ziel, spiel, zeige) {
  let weg = false, bild = 0;
  const aus = () => { weg = true; cancelAnimationFrame(bild); };
  if (!server) {
    ziel.innerHTML = '<div class="leer"><h2>Das Halbraum-Programm läuft nicht</h2><p>Starte es im Terminal und lade diese Seite neu.</p></div>';
    return aus;
  }
  const fehler = (text) => {
    ziel.innerHTML = `<div class="leer"><h2>Die Auswertung hat nicht geklappt</h2><p>${sicher(text)}</p><button class="knopf" id="nochmal">Noch einmal versuchen</button></div>`;
    $("#nochmal").onclick = async () => { try { await ki.starte(spiel.server); zeige("spieler"); } catch (e) { fehler(e.message); } };
  };
  const hole = async () => {
    const e = await ki.folge(spiel.server, spiel.klicks, spiel.ids);
    spiel.aktionen = [...spiel.aktionen.filter((a) => !a.ki), ...e.aktionen].sort((a, b) => a.t - b.t);
    speicher.sichereSpiel(spiel);
    return e;
  };
  (async () => {
    ziel.innerHTML = `<div class="leer"><h2>Dein Spiel wird ausgewertet</h2><progress id="balken" max="1" value="0" aria-label="Fortschritt der Auswertung"></progress>
      <p id="rest" role="status">Die KI wird vorbereitet …</p><p class="klein leise">Du kannst diese Seite schließen. Das Terminal-Fenster muss offen und dein Mac wach bleiben.</p></div>`;
    try {
      if ((await ki.stand(spiel.server)).schritt === "bereit") await ki.starte(spiel.server); // neue Programmversion wertet neu aus
      await ki.warte(spiel.server, ["fertig"], (s) => {
        if (weg || !$("#balken")) return;
        $("#balken").value = s.anteil || 0;
        const rest = s.anteil > 0.01 ? ((Date.now() / 1000 - s.seit) / s.anteil) * (1 - s.anteil) / 60 : null;
        $("#rest").textContent = s.schritt === "wartet" ? "Wartet, bis das vorherige Spiel fertig ist." : rest === null ? "Die KI wird vorbereitet …"
          : `${Math.round(s.anteil * 100)} % fertig, noch ungefähr ${Math.max(1, Math.round(rest))} Minuten`;
      }, () => weg);
      if (weg) return;
      const e = await hole();
      if (!weg) bericht(e);
    } catch (err) { if (!weg) fehler(err.message); }
  })();

  function bericht(e) {
    cancelAnimationFrame(bild);
    const min = (s) => (s < 90 ? `${Math.round(s)} s` : `${Math.round(s / 60)} Min.`);
    const eigene = kennzahlen(spiel.aktionen.filter((a) => !a.ki)), l = e.lauf, fehlt = "Noch nicht verfügbar";
    const kontakte = spiel.aktionen.filter((a) => a.typ === "kontakt");
    const hand = (w) => (w.alle ? [`${w.ok} von ${w.alle}`, "Von dir markiert"] : ["–", "Unter „Szenen ergänzen“ selbst markieren"]);
    const werte = [
      ["Im Bild gefunden", `${min(e.gefunden)}`, `von ${min(e.dauer)} Video. Alle Werte gelten nur für diese Zeit.`],
      ["Ballaktionen", kontakte.length, `Automatisch erkannt. Der Ball war in ${Math.round(e.ball * 100)} % der Bilder zu sehen, es fehlen also welche.`],
      ["Laufstrecke", l ? (l.meter < 1000 ? `${l.meter} m` : `${(l.meter / 1000).toFixed(1).replace(".", ",")} km`) : "–", l ? "Grobe Schätzung" : fehlt],
      ["Meter pro Minute", l ? Math.round(l.meter / (l.sekunden / 60)) : "–", l ? "Grobe Schätzung" : fehlt],
      ["Sprints", l ? l.sprints : "–", l ? "Grobe Schätzung, ab 25 km/h" : fehlt],
      ["Höchsttempo", l ? `${String(l.spitze).replace(".", ",")} km/h` : "–", l ? "Grobe Schätzung" : fehlt],
      ["Pässe", ...hand(eigene.pass)], ["Zweikämpfe", ...hand(eigene.zweikampf)], ["Abschlüsse", ...hand(eigene.abschluss)],
      ["Vororientierung", "–", fehlt],
    ];
    ziel.innerHTML = `<div class="bericht"><div>
        <div class="video-buehne"><video id="v" src="api/video/${spiel.server}" controls playsinline></video><canvas id="ring"></canvas></div>
        <h2 style="font-size:1.3rem;margin:28px 0 12px">Deine Ballaktionen</h2>
        <div class="tasten" id="kontakte">${kontakte.map((a) => `<button data-t="${a.t}">${uhr(a.t)}</button>`).join("") || "<p>In der gefundenen Zeit wurde keine Ballaktion erkannt.</p>"}</div></div>
      <table class="werte"><thead><tr><th>Wert</th><th class="zahl">Nummer ${spiel.nummer}</th></tr></thead><tbody>
        ${werte.map(([n, w, z]) => `<tr><td>${n}<small>${z}</small></td><td class="zahl wert">${w}</td></tr>`).join("")}</tbody></table></div>
      ${e.kandidaten.length ? `<div class="block"><h2>Bist du das auch?</h2><p class="leise">Läufst du aus dem Bild, verliert die KI dich. Wähle alle Szenen aus, in denen du zu sehen bist, dann werden deine Werte vollständiger.</p>
        <div class="galerie">${e.kandidaten.map((c) => `<label><input type="checkbox" value="${c.id}"><span>${Array.from({ length: c.fotos }, (_, i) => `<img src="api/foto/${spiel.server}/${c.id}/${i}" alt="" loading="lazy">`).join("")}</span>
          <small>ab ${uhr(c.zeit)}, ${c.sekunden} s</small></label>`).join("")}</div>
        <div class="knopf-reihe" style="margin-top:20px"><button class="knopf" id="dazu" disabled>Das bin ich</button></div><p class="meldung" id="dazu-meldung" role="alert"></p></div>` : ""}`;
    const video = $("#v"), ring = $("#ring"), stift = ring.getContext("2d");
    $("#kontakte").onclick = (ev) => { if (ev.target.dataset.t) { video.currentTime = Math.max(0, ev.target.dataset.t - 2); video.play(); video.scrollIntoView({ block: "center" }); } };
    const erste = e.spur[0]?.[0] ?? 0;
    video.addEventListener("loadedmetadata", () => { if (!video.currentTime) video.currentTime = kontakte[0] ? Math.max(0, kontakte[0].t - 2) : erste; }, { once: true });
    const male = () => {
      bild = requestAnimationFrame(male);
      const r = video.getBoundingClientRect();
      if (!r.width || !video.videoWidth) return;
      if (ring.width !== Math.round(r.width) || ring.height !== Math.round(r.height)) { ring.width = Math.round(r.width); ring.height = Math.round(r.height); }
      stift.clearRect(0, 0, ring.width, ring.height);
      const t = video.currentTime; let a = 0, b = e.spur.length - 1;
      while (a < b) { const m = (a + b) >> 1; if (e.spur[m][0] < t) a = m + 1; else b = m; }
      const q = e.spur[a], p = e.spur[a - 1] ?? q;
      if (!q || Math.min(Math.abs(q[0] - t), Math.abs(p[0] - t)) > 0.4) return;
      const g = q[0] > p[0] && q[0] - p[0] < 1 ? Math.min(1, Math.max(0, (t - p[0]) / (q[0] - p[0]))) : 1;
      const [x, y, h] = [1, 2, 3].map((i) => p[i] + (q[i] - p[i]) * g);
      const f = Math.min(r.width / video.videoWidth, r.height / video.videoHeight), B = video.videoWidth * f, H = video.videoHeight * f;
      const mx = (r.width - B) / 2 + x * B, my = (r.height - H) / 2 + y * H, rad = Math.max(9, h * H * 0.38);
      stift.beginPath(); stift.ellipse(mx, my, rad, rad * 0.36, 0, 0, 7);
      stift.lineWidth = 5; stift.strokeStyle = "#14284b"; stift.stroke(); stift.lineWidth = 2.5; stift.strokeStyle = "#fff"; stift.stroke();
    };
    male();
    const dazu = $("#dazu");
    if (!dazu) return;
    const wahl = () => $$(".galerie input:checked", ziel).map((c) => Number(c.value));
    $(".galerie").onchange = () => { dazu.disabled = !wahl().length; };
    dazu.onclick = async () => {
      const vorher = spiel.ids;
      dazu.disabled = true; dazu.textContent = "Wird berechnet …";
      spiel.ids = [...vorher, ...wahl()];
      try { const neu = await hole(); if (!weg) bericht(neu); }
      catch (err) { spiel.ids = vorher; dazu.disabled = false; dazu.textContent = "Das bin ich"; $("#dazu-meldung").textContent = err.message; }
    };
  }
  return aus;
}

/* ---------- Video wieder öffnen ---------- */
function brauchtVideo(ziel, spiel, danach) {
  const nurLink = spiel.link && !spiel.datei;
  ziel.innerHTML = `<div class="leer">${nurLink
    ? `<h2>Dein Link ist gespeichert</h2><p>Videos von ${sicher(spiel.link.name)} kann die Seite noch nicht selbst laden. Lade das Video dort herunter und wähle die Datei hier aus, um schon jetzt Szenen zu markieren.</p><a href="${sicher(spiel.link.url)}" target="_blank" rel="noopener noreferrer">Video bei ${sicher(spiel.link.name)} öffnen</a>`
    : `<h2>Wähle dein Video noch einmal aus</h2><p>Dein Video wird nirgends gespeichert. Öffne die Datei „${sicher(spiel.datei)}“, um weiterzumachen.</p>`}
    <input type="file" id="wieder" accept="video/*" aria-label="Spielvideo"><p class="meldung" id="wieder-meldung" role="alert"></p></div>`;
  $("#wieder").onchange = (e) => {
    const d = e.target.files[0]; if (!d) return;
    if (spiel.groesse && d.size !== spiel.groesse) { $("#wieder-meldung").textContent = `Das ist eine andere Datei. Gesucht ist „${spiel.datei}“.`; return; }
    if (!spiel.groesse) { spiel.datei = d.name; spiel.groesse = d.size; speicher.sichereSpiel(spiel); }
    videos.set(spiel.id, d); danach();
  };
}

/* ---------- Szenen selbst markieren ---------- */
const TASTEN = [["1", "pass", true, "Pass angekommen"], ["2", "pass", false, "Fehlpass"], ["3", "zweikampf", true, "Zweikampf gewonnen"], ["4", "zweikampf", false, "Zweikampf verloren"],
  ["5", "dribbling", true, "Dribbling gelungen"], ["6", "dribbling", false, "Ballverlust"], ["7", "abschluss", true, "Schuss aufs Tor"], ["8", "abschluss", false, "Schuss vorbei"], ["9", "gewinn", true, "Ballgewinn"]];

function tabSzenen(ziel, spiel, zeige) {
  const q = quelle(spiel);
  if (!q) return void brauchtVideo(ziel, spiel, () => zeige("szenen"));
  if (spiel.server) spiel = speicher.spiele().find((s) => s.id === spiel.id) ?? spiel;
  let letzte = null;
  ziel.innerHTML = `<p class="hinweis klein" style="margin-bottom:24px">${spiel.server ? "Ergänze hier, was die KI noch nicht erkennt, zum Beispiel ob ein Pass angekommen ist." : "Auf dieser Seite markierst du deine Aktionen selbst. Daraus entstehen Werte, Spielfeld und Highlight-Video."}</p>
    <div class="bericht"><div><div class="video-buehne"><video id="v" ${q.cors} src="${sicher(q.url)}" controls playsinline></video></div>
      <div class="tasten">${TASTEN.map(([t, , , n], i) => `<button data-i="${i}">${n}<kbd>${t}</kbd></button>`).join("")}</div>
      <p class="klein leise">Drücke beim Abspielen die passende Zahl oder klicke auf die Aktion.</p></div>
    <div><div class="tafel"><p class="klein" id="ort-text" style="margin-bottom:10px">Markiere eine Aktion. Danach kannst du hier anklicken, wo sie war.</p><div id="ort"></div></div>
      <ul class="szenen" id="liste" style="margin-top:24px;max-height:360px;overflow-y:auto"></ul></div></div>`;
  const video = $("#v");
  const sichern = () => {
    spiel.aktionen.sort((a, b) => a.t - b.t);
    if (!speicher.sichereSpiel(spiel)) $("#ort-text").textContent = "Die Szene konnte nicht gespeichert werden. Der Speicher deines Browsers ist voll oder gesperrt.";
    $("#liste").innerHTML = spiel.aktionen.length ? spiel.aktionen.map((a, i) => `<li style="grid-template-columns:7ch 1fr auto"><button class="textknopf" data-zeit="${a.t}">${uhr(a.t)}</button><span>${beschreibe(a)}</span><button class="textknopf" data-weg="${i}" aria-label="Szene bei ${uhr(a.t)} entfernen">Entfernen</button></li>`).join("") : '<li style="display:block">Noch keine Szenen markiert.</li>';
    zeichneOrt();
  };
  const zeichneOrt = () => feld($("#ort"), { aktionen: letzte ? [letzte] : [], titel: "Position der letzten Aktion", waehle: (x, y) => {
    if (!letzte) return;
    letzte.x = x; letzte.y = y; sichern();
    $("#ort-text").textContent = `Position für „${beschreibe(letzte)}“ gespeichert.`;
  } });
  const markiere = (i) => {
    const [, typ, ok] = TASTEN[i];
    letzte = { t: Math.round(video.currentTime * 10) / 10, typ, ok };
    spiel.aktionen.push(letzte); sichern();
    $("#ort-text").textContent = `${beschreibe(letzte)} bei ${uhr(letzte.t)}. Wo auf dem Feld war das?`;
  };
  $$("[data-i]", ziel).forEach((b) => { b.onclick = () => markiere(Number(b.dataset.i)); });
  $("#liste").onclick = (e) => {
    const { zeit, weg } = e.target.dataset;
    if (zeit !== undefined) video.currentTime = Math.max(0, zeit - 3);
    if (weg !== undefined) { if (spiel.aktionen.splice(Number(weg), 1)[0] === letzte) letzte = null; sichern(); }
  };
  const taste = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.matches("input,select,textarea")) return;
    const i = TASTEN.findIndex(([t]) => t === e.key);
    if (i >= 0) { e.preventDefault(); markiere(i); }
  };
  document.addEventListener("keydown", taste);
  sichern();
  return () => { document.removeEventListener("keydown", taste); video.pause(); q.frei(); };
}

/* ---------- Highlight-Video ---------- */
const VOR = 5, NACH = 4;
function schnitte(aktionen, dauer) {
  const teile = [];
  for (const a of [...aktionen].sort((m, n) => m.t - n.t)) {
    const von = Math.max(0, a.t - VOR), bis = Math.min(dauer, a.t + NACH), vorher = teile.at(-1);
    if (vorher && von <= vorher.bis) vorher.bis = Math.max(vorher.bis, bis); // Überlappende Szenen zusammenfassen
    else if (bis > von) teile.push({ von, bis });
  }
  return teile;
}

function tabHighlights(ziel, spiel, zeige) {
  if (!spiel.aktionen.length) {
    if (!spiel.server) return void tabSpieler(ziel, spiel, zeige);
    ziel.innerHTML = '<div class="leer"><h2>Noch keine Szenen</h2><p>Sobald die Auswertung Ballaktionen findet, entsteht hier dein Highlight-Video.</p></div>';
    return;
  }
  const q = spiel.beispiel ? null : quelle(spiel);
  if (!spiel.beispiel && !q) return void brauchtVideo(ziel, spiel, () => zeige("highlights"));
  const beste = new Set(highlights(spiel.aktionen));
  ziel.innerHTML = `<div class="bericht"><div>
      ${spiel.beispiel ? '<div class="tafel"><p id="szene-text" style="margin-bottom:12px"></p><div id="feld"></div></div>' : `<div class="video-buehne"><video id="v" ${q.cors} src="${sicher(q.url)}" playsinline></video></div>`}
      <div class="knopf-reihe" style="margin-top:16px"><button class="knopf" id="los">Highlights abspielen</button>
      <button class="knopf zweit" id="export" ${spiel.beispiel ? "disabled" : ""}>Video herunterladen</button></div>
      <p class="klein leise" id="status" role="status" style="margin-top:12px">${spiel.beispiel ? "Zum Beispielspiel gibt es kein echtes Video. Deshalb siehst du die Szenen auf dem Spielfeld." : "Beim Herunterladen läuft das Video einmal komplett durch. Lass den Tab so lange offen. Der Ton wird nicht übernommen."}</p></div>
    <div><h2 style="font-size:1.3rem;margin-bottom:14px">Szenen im Video</h2><ul class="szenen" style="max-height:520px;overflow-y:auto">${spiel.aktionen.map((a, i) => ({ a, i })).filter(({ a }) => a.ok || a.typ === "abschluss").map(({ a, i }) =>
      `<li style="grid-template-columns:24px 1fr"><input type="checkbox" id="sz${i}" value="${i}" ${beste.has(a) ? "checked" : ""}><label for="sz${i}" style="font-weight:400">${minute(a.t)}. Minute: ${beschreibe(a)}</label></li>`).join("")}</ul></div></div>`;
  const gewaehlt = () => $$(".szenen input:checked", ziel).map((c) => spiel.aktionen[c.value]);
  const status = $("#status"), los = $("#los");
  let lauf = 0; // Jede neue Wiedergabe bekommt eine Nummer, ältere brechen dadurch ab.

  if (spiel.beispiel) {
    const zeigeSzene = (a) => { feld($("#feld"), { aktionen: [a], titel: beschreibe(a) }); $("#szene-text").textContent = `${minute(a.t)}. Minute: ${beschreibe(a)}`; };
    zeigeSzene([...beste][0]);
    los.onclick = async () => {
      const nr = ++lauf, liste = gewaehlt();
      if (!liste.length) { status.textContent = "Wähle mindestens eine Szene aus."; return; }
      for (const a of liste) { if (nr !== lauf) return; zeigeSzene(a); await new Promise((r) => setTimeout(r, 1500)); }
    };
    return () => { lauf++; };
  }

  const video = $("#v"), exportKnopf = $("#export");
  const spring = (t) => new Promise((r) => {
    if (Math.abs(video.currentTime - t) < 0.02) return r();
    video.addEventListener("seeked", r, { once: true }); video.currentTime = t;
  });
  async function spiele(nr, proTeil = async () => {}) {
    const teile = schnitte(gewaehlt(), video.duration);
    for (const [i, teil] of teile.entries()) {
      video.pause(); await spring(teil.von);
      if (nr !== lauf) return false;
      await proTeil(i, teile.length);
      await video.play();
      while (video.currentTime < teil.bis && !video.ended) {
        await new Promise((r) => setTimeout(r, 40));
        if (nr !== lauf) return false;
      }
    }
    video.pause();
    return true;
  }
  los.onclick = async () => {
    const nr = ++lauf;
    if (!gewaehlt().length) { status.textContent = "Wähle mindestens eine Szene aus."; return; }
    if (await spiele(nr, async (i, n) => { status.textContent = `Szene ${i + 1} von ${n}`; })) status.textContent = "Alle Szenen abgespielt.";
  };
  exportKnopf.onclick = async () => {
    if (!spiel.server && !videos.has(spiel.id) && !spiel.link?.cors) { status.textContent = "Der Anbieter dieses Links erlaubt nur das Abspielen. Lade die Videodatei herunter und lege das Spiel damit neu an, um das Highlight-Video zu speichern."; return; }
    if (!gewaehlt().length) { status.textContent = "Wähle mindestens eine Szene aus."; return; }
    if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) { status.textContent = "Dein Browser kann keine Videos erstellen. Öffne die Seite in Chrome, Edge oder Firefox."; return; }
    const nr = ++lauf, leinwand = document.createElement("canvas"), stift = leinwand.getContext("2d");
    const f = Math.min(1, 1280 / video.videoWidth);
    leinwand.width = Math.round(video.videoWidth * f / 2) * 2; leinwand.height = Math.round(video.videoHeight * f / 2) * 2;
    const art = ["video/mp4;codecs=avc1.42E01F", "video/webm;codecs=vp9", "video/webm"].find((m) => MediaRecorder.isTypeSupported(m));
    const recorder = new MediaRecorder(leinwand.captureStream(30), { mimeType: art, videoBitsPerSecond: 6e6 });
    const stuecke = []; recorder.ondataavailable = (e) => e.data.size && stuecke.push(e.data);
    const fertig = new Promise((r) => { recorder.onstop = r; });
    let malen = setInterval(() => { if (!video.seeking) stift.drawImage(video, 0, 0, leinwand.width, leinwand.height); }, 33);
    exportKnopf.disabled = los.disabled = true;
    let ok = false;
    try {
      ok = await spiele(nr, async (i, n) => {
        status.textContent = `Video wird erstellt: Szene ${i + 1} von ${n}`;
        stift.drawImage(video, 0, 0, leinwand.width, leinwand.height);
        recorder.state === "inactive" ? recorder.start(1000) : recorder.resume();
        // Zwischen zwei Szenen pausiert die Aufnahme, damit keine Standbilder entstehen.
        video.addEventListener("pause", () => recorder.state === "recording" && recorder.pause(), { once: true });
      });
    } catch { ok = false; }
    clearInterval(malen);
    if (recorder.state !== "inactive") { recorder.stop(); await fertig; }
    exportKnopf.disabled = los.disabled = false;
    if (!ok) { if (nr === lauf) status.textContent = "Das Video konnte nicht erstellt werden. Lade die Seite neu und versuche es noch einmal."; return; }
    const link = document.createElement("a"), blob = new Blob(stuecke, { type: art });
    link.href = URL.createObjectURL(blob); link.download = `Highlights Nummer ${spiel.nummer}.${art.includes("mp4") ? "mp4" : "webm"}`; link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    status.textContent = "Dein Highlight-Video ist fertig und wurde heruntergeladen.";
  };
  return () => { lauf++; video.pause(); q.frei(); };
}

server = await ki.serverDa();
document.querySelectorAll("[data-ohne-server]").forEach((e) => { e.hidden = server; });
window.addEventListener("hashchange", route);
route();
