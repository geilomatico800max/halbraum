"""Lokaler Halbraum-Server. Läuft nur auf diesem Rechner, lädt Videos über Links und wertet sie aus."""
import json
import os
import queue
import re
import shutil
import threading
import time
import traceback
import uuid
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

import requests

import auswertung

PORT = int(os.environ.get("HALBRAUM_PORT", 8787))
SEITE = Path(__file__).resolve().parent.parent
ABLAGE = Path(os.environ.get("HALBRAUM_ABLAGE", Path.home() / "Halbraum"))
TEST = os.environ.get("HALBRAUM_TEST") == "1"
ERKANNT = "erkannt-2.pkl"  # Nummer erhöhen, wenn sich die Erkennung ändert, dann wird neu ausgewertet
MAX_BYTES = 25 * 1024 ** 3
ENDUNGEN = {".mp4": "video/mp4", ".mov": "video/quicktime", ".m4v": "video/mp4", ".webm": "video/webm"}
NUR_ANSEHEN = {"veo.co": "Veo", "veo.com": "Veo", "hudl.com": "Hudl", "youtube.com": "YouTube", "youtu.be": "YouTube"}

stand, schlange, speicher, sperre = {}, queue.Queue(), {}, threading.Lock()


def download_adresse(link):
    """Macht aus einem Freigabelink die Adresse der Videodatei."""
    u = urlparse(link)
    host = (u.hostname or "").lower()
    if u.scheme != "https" and not TEST:
        raise ValueError("Der Link muss mit https:// beginnen.")
    for d, name in NUR_ANSEHEN.items():
        if host == d or host.endswith("." + d):
            raise ValueError(f"{name} gibt das Video hinter diesem Link nur zum Ansehen frei. Nimm einen Freigabelink von Google Drive, Dropbox oder Nextcloud.")
    if host.endswith("dropbox.com"):
        rest = "&".join(t for t in u.query.split("&") if t and not re.match(r"(dl|raw)=", t))
        return f"https://{host}{u.path}?{rest + '&' if rest else ''}dl=1"
    if host in ("drive.google.com", "docs.google.com"):
        m = re.search(r"/d/([\w-]+)", u.path)
        nr = m.group(1) if m else parse_qs(u.query).get("id", [None])[0]
        if not nr:
            raise ValueError("Das ist kein Link zu einer einzelnen Datei bei Google Drive.")
        return f"https://drive.usercontent.google.com/download?id={nr}&export=download&confirm=t"
    if re.fullmatch(r"(/index\.php)?/s/\w+/?", u.path):  # Nextcloud
        return link.split("?")[0].rstrip("/") + "/download"
    return link


def lade_link(nr, link):
    with requests.get(download_adresse(link), stream=True, timeout=30, headers={"User-Agent": "Halbraum"}) as a:
        if a.status_code in (401, 403, 404):
            raise ValueError("Der Link ist nicht erreichbar. Stelle die Freigabe auf „Jeder mit dem Link“.")
        a.raise_for_status()
        art = a.headers.get("Content-Type", "").split(";")[0]
        if art.startswith("text/"):
            raise ValueError("Hinter dem Link steckt eine Webseite, keine Videodatei. Prüfe, ob die Datei für jeden mit dem Link freigegeben ist.")
        name = re.search(r"filename\*?=(?:UTF-8'')?\"?([^\";]+)", a.headers.get("Content-Disposition", ""))
        endung = Path(unquote(name.group(1)) if name else urlparse(a.url).path).suffix.lower()
        if endung not in ENDUNGEN:
            endung = {"video/webm": ".webm", "video/quicktime": ".mov"}.get(art, ".mp4" if art.startswith("video/") else "")
        if not endung:
            raise ValueError("Die Datei hinter dem Link ist kein Video (MP4, MOV oder WebM).")
        speichere(nr, endung, a.iter_content(1 << 20), int(a.headers.get("Content-Length") or 0))


def speichere(nr, endung, teile, gesamt):
    if gesamt > MAX_BYTES or gesamt and shutil.disk_usage(ABLAGE).free < gesamt + 1e9:
        raise ValueError("Das Video ist zu groß für den freien Speicherplatz.")
    (ABLAGE / nr).mkdir(parents=True, exist_ok=True)
    ziel, da = ABLAGE / nr / f"video{endung}", 0
    with open(ziel.with_suffix(".teil"), "wb") as f:
        for t in teile:
            f.write(t)
            da += len(t)
            if da > MAX_BYTES:
                raise ValueError("Das Video ist zu groß.")
            stand[nr]["anteil"] = da / gesamt if gesamt else 0
    if gesamt and da < gesamt:
        raise ValueError("Die Übertragung wurde unterbrochen. Versuche es noch einmal.")
    ziel.with_suffix(".teil").rename(ziel)
    stand[nr].update(schritt="bereit", anteil=1)


def video(nr):
    if not re.fullmatch(r"[0-9a-f]{12}", nr or ""):
        return None
    return next((p for p in (ABLAGE / nr).glob("video.*") if p.suffix in ENDUNGEN), None)


def daten(nr):
    with sperre:
        if nr not in speicher:
            speicher.clear()
            speicher[nr] = auswertung.lade(ABLAGE / nr / ERKANNT)
        return speicher[nr]


def zustand(nr):
    if nr in stand:
        return stand[nr]
    if not video(nr):
        return {"schritt": "fehler", "meldung": "Dieses Video gibt es auf diesem Rechner nicht mehr."}
    return {"schritt": "fertig" if (ABLAGE / nr / ERKANNT).exists() else "bereit", "anteil": 1}


def arbeite():
    while True:
        nr = schlange.get()
        try:
            stand[nr] = {"schritt": "analyse", "anteil": 0, "seit": time.time()}
            d = auswertung.erkenne(video(nr), lambda a: stand[nr].update(anteil=a))
            auswertung.sichere(d, ABLAGE / nr / ERKANNT)
            stand[nr] = {"schritt": "fertig", "anteil": 1}
        except Exception as e:
            traceback.print_exc()
            stand[nr] = {"schritt": "fehler", "meldung": str(e) if isinstance(e, ValueError) else "Die Auswertung ist abgebrochen. Einzelheiten stehen im Terminal-Fenster."}


class Antwort(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript"}

    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(SEITE), **k)

    def log_message(self, *a):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def json(self, was, code=200):
        t = json.dumps(was).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(t)))
        self.end_headers()
        self.wfile.write(t)

    def erlaubt(self):
        """Nur die eigene Website auf diesem Rechner darf den Server benutzen."""
        hosts = {f"localhost:{PORT}", f"127.0.0.1:{PORT}"}
        herkunft = self.headers.get("Origin")
        if self.headers.get("Host") in hosts and (not herkunft or urlparse(herkunft).netloc in hosts):
            return True
        self.close_connection = True
        self.json({"meldung": "Nicht erlaubt."}, 403)
        return False

    def do_GET(self):
        if not self.erlaubt():
            return
        teile = urlparse(self.path).path.strip("/").split("/")
        if teile[0] != "api":
            return super().do_GET()
        if teile[1:] == ["status"]:
            return self.json({"bereit": True})
        if len(teile) == 3 and teile[1] == "stand":
            return self.json(zustand(teile[2]))
        if len(teile) == 3 and teile[1] == "video" and video(teile[2]):
            return self.sende(video(teile[2]))
        if len(teile) == 5 and teile[1] == "foto" and video(teile[2]):
            try:
                b = daten(teile[2])["spuren"][int(teile[3])]["fotos"][int(teile[4])]
            except (ValueError, IndexError, OSError):
                return self.json({"meldung": "Nicht gefunden."}, 404)
            self.send_response(200)
            self.send_header("Content-Type", "image/jpeg")
            self.send_header("Content-Length", str(len(b)))
            self.end_headers()
            return self.wfile.write(b)
        self.json({"meldung": "Nicht gefunden."}, 404)


    def sende(self, pfad):
        groesse, m = pfad.stat().st_size, re.fullmatch(r"bytes=(\d+)-(\d*)", self.headers.get("Range", ""))
        von = int(m.group(1)) if m else 0
        bis = min(int(m.group(2)) if m and m.group(2) else groesse - 1, groesse - 1)
        if von > bis:
            return self.json({}, 416)
        self.send_response(206 if m else 200)
        self.send_header("Content-Type", ENDUNGEN[pfad.suffix])
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(bis - von + 1))
        if m:
            self.send_header("Content-Range", f"bytes {von}-{bis}/{groesse}")
        self.end_headers()
        try:
            with open(pfad, "rb") as f:
                f.seek(von)
                rest = bis - von + 1
                while rest and (t := f.read(min(1 << 20, rest))):
                    self.wfile.write(t)
                    rest -= len(t)
        except (BrokenPipeError, ConnectionResetError):
            self.close_connection = True

    def do_POST(self):
        if not self.erlaubt():
            return
        weg, laenge = urlparse(self.path), int(self.headers.get("Content-Length") or 0)
        if weg.path == "/api/datei":
            nr, endung = uuid.uuid4().hex[:12], Path(parse_qs(weg.query).get("name", [""])[0]).suffix.lower()
            stand[nr] = {"schritt": "laden", "anteil": 0}
            try:
                if endung not in ENDUNGEN:
                    raise ValueError("Wähle eine Datei im Format MP4, MOV oder WebM.")
                speichere(nr, endung, self.stueckweise(laenge), laenge)
            except ValueError as e:
                self.close_connection = True
                return self.json({"meldung": str(e)}, 400)
            return self.json({"id": nr})
        if laenge > 1 << 20:
            self.close_connection = True
            return self.json({"meldung": "Zu groß."}, 413)
        try:
            e = json.loads(self.rfile.read(laenge) or b"{}")
            if weg.path == "/api/link":
                download_adresse(e["link"])
                nr = uuid.uuid4().hex[:12]
                stand[nr] = {"schritt": "laden", "anteil": 0}

                def lauf():
                    try:
                        lade_link(nr, e["link"])
                    except Exception as f:
                        shutil.rmtree(ABLAGE / nr, ignore_errors=True)
                        stand[nr] = {"schritt": "fehler", "meldung": str(f) if isinstance(f, ValueError) else "Das Video konnte nicht geladen werden. Prüfe den Link und deine Internetverbindung."}
                threading.Thread(target=lauf, daemon=True).start()
                return self.json({"id": nr})
            if not video(e.get("id")):
                raise ValueError("Dieses Video gibt es auf diesem Rechner nicht mehr.")
            if weg.path == "/api/analyse":
                if zustand(e["id"])["schritt"] in ("bereit", "fehler"):
                    stand[e["id"]] = {"schritt": "wartet", "anteil": 0}
                    schlange.put(e["id"])
                return self.json(zustand(e["id"]))
            if weg.path == "/api/folge":
                return self.json(auswertung.folge(daten(e["id"]), e["klicks"], e.get("ids", [])))
            if weg.path == "/api/loeschen":
                if zustand(e["id"])["schritt"] in ("analyse", "wartet"):
                    raise ValueError("Das Spiel wird gerade ausgewertet. Lösche es, sobald die Auswertung fertig ist.")
                shutil.rmtree(ABLAGE / e["id"])
                stand.pop(e["id"], None), speicher.pop(e["id"], None)
                return self.json({})
        except (ValueError, KeyError, TypeError, IndexError) as f:
            return self.json({"meldung": str(f) if type(f) is ValueError else "Die Anfrage war unvollständig."}, 400)
        self.json({"meldung": "Nicht gefunden."}, 404)

    def stueckweise(self, rest):
        while rest and (t := self.rfile.read(min(1 << 20, rest))):
            rest -= len(t)
            yield t


if __name__ == "__main__":
    ABLAGE.mkdir(parents=True, exist_ok=True)
    os.chdir(ABLAGE)  # hier landet auch das KI-Modell
    threading.Thread(target=arbeite, daemon=True).start()
    dienst = ThreadingHTTPServer(("127.0.0.1", PORT), Antwort)
    adresse = f"http://localhost:{PORT}/"
    print(f"\n  Halbraum läuft: {adresse}\n  Lass dieses Fenster offen. Beenden mit Ctrl + C.\n")
    if not TEST:
        webbrowser.open(adresse)
    try:
        dienst.serve_forever()
    except KeyboardInterrupt:
        print("\n  Halbraum wurde beendet.")
