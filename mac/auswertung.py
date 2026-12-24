"""Findet alle Spieler und den Ball in einem Spielvideo und folgt dem angeklickten Spieler.

Schritt 1 (langsam, einmal pro Video): erkenne()  -> kurze Laufwege aller Personen, Ball, Kamerabewegung
Schritt 2 (schnell, je Klick):         folge()    -> Weg, Ballaktionen und Schätzwerte eines Spielers
"""
import math
import pickle

import cv2
import numpy as np
from scipy.optimize import linear_sum_assignment

BILDER_PRO_SEKUNDE = 6
MIN_BILD_SEKUNDEN = 1.5  # nur von längeren Wegen werden Fotos für "Bist du das auch?" behalten
SPIELERGROESSE = 1.8  # Meter, Maßstab für alle Schätzwerte
BALL = .22 / SPIELERGROESSE  # Balldurchmesser im Verhältnis zur Körpergröße


def geraet():
    import torch
    if torch.backends.mps.is_available():
        return "mps"
    return 0 if torch.cuda.is_available() else "cpu"


def trikotfarbe(bild, k):
    """Mittlere Farbe des Oberkörpers im Lab-Farbraum, ohne Rasen."""
    x1, y1, x2, y2 = k
    b, h = x2 - x1, y2 - y1
    a = bild[int(max(0, y1 + .18 * h)):int(y1 + .48 * h) + 1, int(max(0, x1 + .25 * b)):int(x2 - .25 * b) + 1]
    if a.size == 0:
        return np.zeros(3, np.float32)
    lab = cv2.cvtColor(a, cv2.COLOR_BGR2LAB).reshape(-1, 3).astype(np.float32)
    kein_rasen = lab[lab[:, 1] > 118]
    return np.median(kein_rasen if len(kein_rasen) > 5 else lab, axis=0)


def kamerabewegung(alt, neu, kaesten, f):
    """Verschiebung, Drehung und Zoom zwischen zwei Bildern, gemessen an allem außer den Spielern."""
    maske = np.full(alt.shape, 255, np.uint8)
    for x1, y1, x2, y2 in kaesten:
        maske[int(y1 * f):int(y2 * f) + 1, int(x1 * f):int(x2 * f) + 1] = 0
    p = cv2.goodFeaturesToTrack(alt, 300, .005, 8, mask=maske)
    if p is None or len(p) < 12:
        return None
    q, ok, _ = cv2.calcOpticalFlowPyrLK(alt, neu, p, None, winSize=(25, 25), maxLevel=4)
    ok = ok.ravel() == 1
    if ok.sum() < 12:
        return None
    m, drin = cv2.estimateAffinePartial2D(p[ok], q[ok], ransacReprojThreshold=2)
    if m is None or drin.sum() < 10:
        return None
    m = np.vstack([m, [0, 0, 1]])
    m[:2, 2] /= f
    return m


def bewege(m, p):
    v = m @ np.array([p[0], p[1], 1.0])
    return v[:2]


def rasenkante(bild):
    """Oberster Rasenpunkt für jede Bildspalte. Darüber sind Bäume, Zuschauer und Häuser, kein Ball."""
    f = 160 / bild.shape[1]
    hsv = cv2.cvtColor(cv2.resize(bild, None, fx=f, fy=f, interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2HSV)
    gruen = cv2.inRange(hsv, (32, 55, 35), (92, 255, 255))
    gruen = cv2.morphologyEx(cv2.morphologyEx(gruen, cv2.MORPH_OPEN, np.ones((3, 3))), cv2.MORPH_CLOSE, np.ones((7, 7)))
    n, bereiche, werte, _ = cv2.connectedComponentsWithStats(gruen)
    if n < 2 or werte[1:, 4].max() < .15 * gruen.size:
        return lambda x: 0.0  # kein Rasen erkennbar, dann nichts ausschließen
    feld = bereiche == 1 + werte[1:, 4].argmax()
    oben = np.where(feld.any(0), feld.argmax(0), feld.shape[0]).astype(np.uint8)
    oben = cv2.medianBlur(oben.reshape(1, -1), 5).ravel() / f
    return lambda x: float(oben[min(159, max(0, int(x * f)))])


def bewegtes(vorher, jetzt, m, kaesten, f, groesse):
    """Kleine helle Flecken, die sich zwischen zwei direkt folgenden Bildern anders bewegen als die Kamera."""
    k = m.copy()
    k[:2, 2] *= f
    h, b = jetzt.shape
    diff = cv2.subtract(jetzt, cv2.warpAffine(vorher, k[:2], (b, h), borderMode=cv2.BORDER_REPLICATE))
    diff[:4], diff[-4:], diff[:, :4], diff[:, -4:] = 0, 0, 0, 0
    for x1, y1, x2, y2 in kaesten:  # Arme und Beine bewegen sich auch, deshalb Spieler ausblenden
        rx, ry = .15 * (x2 - x1), .04 * (y2 - y1)
        diff[max(0, int((y1 - ry) * f)):int((y2 + ry) * f), max(0, int((x1 - rx) * f)):int((x2 + rx) * f)] = 0
    _, _, werte, mitte = cv2.connectedComponentsWithStats((diff > 38).astype(np.uint8))
    liste = []
    for (_, _, w, hh, a), (x, y) in zip(werte[1:], mitte[1:]):
        soll = groesse(y / f) * f
        if .5 * soll < max(w, hh) < 3.5 * soll + 2 and min(w, hh) < 2 * soll + 1 and a >= 3:
            liste.append((float(x / f), float(y / f), .1, float(max(w, hh) / f)))
    return liste if len(liste) <= 12 else []  # sehr viele Flecken heißt: Kamera wackelt, Regen oder Rauschen


class Ruhepunkte:
    """Merkt sich Stellen, an denen immer wieder ein "Ball" gemeldet wird: Schrift, Hütchen, Ersatzbälle."""

    def __init__(self, breite):
        self.radius, self.punkte = breite / 200, []

    def weiter(self, m, i, takt):
        for p in self.punkte:
            p[0] = bewege(m, p[0])
        self.punkte = [p for p in self.punkte if i - p[3] < 40 * takt]

    def melde(self, x, y, i):
        for p in self.punkte:
            if np.hypot(p[0][0] - x, p[0][1] - y) < self.radius:
                if p[3] < i:
                    p[1] += 1
                p[3] = i
                p[0] = .7 * p[0] + .3 * np.array([x, y])
                return p
        self.punkte.append([np.array([x, y], float), 1, i, i])
        return self.punkte[-1]


class Spur:
    __slots__ = ("bilder", "kaesten", "farben", "tempo", "zuletzt", "fotos")

    def __init__(self, i, k, farbe):
        self.bilder, self.kaesten, self.farben = [i], [k], [farbe]
        self.tempo, self.fotos = np.zeros(2), []
        self.zuletzt = np.array([(k[0] + k[2]) / 2, k[3]])


def foto(bild, k):
    """Kleines Bild des Spielers mit etwas Rand."""
    b, h = k[2] - k[0], k[3] - k[1]
    a = bild[max(0, int(k[1] - .08 * h)):int(k[3] + .05 * h), max(0, int(k[0] - .25 * b)):int(k[2] + .25 * b)]
    f = 150 / a.shape[0]
    return cv2.imencode(".jpg", cv2.resize(a, None, fx=f, fy=f), [cv2.IMWRITE_JPEG_QUALITY, 80])[1].tobytes()


def erkenne(pfad, melde=lambda anteil: None, bis=None):
    from ultralytics import YOLO
    wo = geraet()
    # Mit Grafikchip das genauere Modell in voller Auflösung, sonst dauert es zu lange.
    modell, kante = ("yolo11s.pt", 1280) if wo == "cpu" else ("yolo11m.pt", 1920)
    netz, zoom = YOLO(modell), kante * 2 // 3 // 32 * 32
    film = cv2.VideoCapture(str(pfad))
    if not film.isOpened():
        raise ValueError("Das Video lässt sich nicht öffnen.")
    fps = film.get(cv2.CAP_PROP_FPS) or 25
    gesamt = int(film.get(cv2.CAP_PROP_FRAME_COUNT)) or 1
    if bis:
        gesamt = min(gesamt, int(bis * fps))
    schritt = max(1, round(fps / BILDER_PRO_SEKUNDE))
    takt = fps / schritt
    aktiv, fertig, baelle, bewegungen, zeiten = [], [], [], [], []
    alt, vorher, breite, hoehe = None, None, 0, 0
    ruhe, ballort, ballzeit, hoehen = None, None, -99, []

    for nr in range(gesamt):
        if not film.grab():
            break
        if nr % schritt:
            if nr % schritt == schritt - 1:  # direkt vorheriges Bild, zeigt schnelle Bälle
                ok, bild = film.retrieve()
                vorher = cv2.cvtColor(cv2.resize(bild, None, fx=.5, fy=.5, interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY) if ok else None
            continue
        ok, bild = film.retrieve()
        if not ok:
            continue
        i = len(zeiten)
        zeiten.append(nr / fps)
        hoehe, breite = bild.shape[:2]
        erg = netz.predict(bild, imgsz=kante, conf=.05, classes=[0, 32], device=wo, verbose=False)[0].boxes
        art, sicher, kasten = erg.cls.cpu().numpy(), erg.conf.cpu().numpy(), erg.xyxy.cpu().numpy()
        personen = [k for a, s, k in zip(art, sicher, kasten) if a == 0 and s > .3 and k[3] - k[1] > 14]
        kante_oben = rasenkante(bild)
        funde = [((k[0] + k[2]) / 2, (k[1] + k[3]) / 2, float(s), max(k[2] - k[0], k[3] - k[1])) for a, s, k in zip(art, sicher, kasten) if a == 32]
        farben = [trikotfarbe(bild, k) for k in personen]

        f = 640 / breite
        grau = cv2.cvtColor(cv2.resize(bild, None, fx=f, fy=f, interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY)
        m = kamerabewegung(alt, grau, [s.kaesten[-1] for s in aktiv if s.bilder[-1] == i - 1], f) if alt is not None else np.eye(3)
        bewegungen.append(m)
        alt = grau
        if m is None:  # Schnitt im Video: alle Wege enden hier.
            fertig += aktiv
            aktiv, m, ballort, ruhe = [], np.eye(3), None, None

        # Ball: ganzes Bild, bewegte Flecken und ein vergrößerter Ausschnitt dort, wo er zuletzt war.
        hoehen = (hoehen + [(k[3], k[3] - k[1]) for k in personen])[-400:]
        a, c = gerade(hoehen)
        groesse = lambda y: max(5, BALL * max(20, a * y + c))
        if vorher is not None:
            halb = cv2.cvtColor(cv2.resize(bild, None, fx=.5, fy=.5, interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY)
            kurz = kamerabewegung(vorher, halb, personen, .5)
            if kurz is not None:
                funde += [b for b in bewegtes(vorher, halb, kurz, personen, .5, groesse) if b[1] > kante_oben(b[0]) + 4]
        ruhe = ruhe or Ruhepunkte(breite)
        ruhe.weiter(m, i, takt)
        if ballort is not None:
            ballort = bewege(m, ballort)
        ziel = ballort if ballort is not None and i - ballzeit < 2 * takt else np.median([[(k[0] + k[2]) / 2, k[3]] for k in personen], axis=0) if personen else np.array([breite / 2, hoehe / 2])
        zb, zh = breite // 3, min(hoehe, breite // 3 * 9 // 16)
        zx, zy = int(np.clip(ziel[0] - zb / 2, 0, breite - zb)), int(np.clip(ziel[1] - zh / 2, 0, hoehe - zh))
        nah = netz.predict(cv2.resize(bild[zy:zy + zh, zx:zx + zb], (zoom, round(zoom * zh / zb)), interpolation=cv2.INTER_CUBIC),
                           imgsz=zoom, conf=.08, classes=[32], device=wo, verbose=False)[0].boxes
        for (x, y, w, h), s in zip(nah.xywh.cpu().numpy() * zb / zoom, nah.conf.cpu().numpy()):
            funde.append((zx + x, zy + y, float(s), max(w, h)))
        gut = []
        for x, y, s, w in funde:
            if not .35 < w / groesse(y) < 4 or y < kante_oben(x) - 2 * groesse(y):
                continue
            p = ruhe.melde(x, y, i)
            gut.append((float(x), float(y), s))
            if (p[1] < 4 or i - p[2] < 1.5 * takt) and s > .15 and (ballort is None or i - ballzeit > takt or np.hypot(x - ballort[0], y - ballort[1]) < .12 * breite):
                ballort, ballzeit = np.array([x, y]), i
        baelle.append(gut)

        for s in aktiv:
            s.zuletzt = bewege(m, s.zuletzt + s.tempo)
        if aktiv and personen:
            kosten = np.full((len(aktiv), len(personen)), 1e3)
            for a, s in enumerate(aktiv):
                h = s.kaesten[-1][3] - s.kaesten[-1][1]
                pause = i - s.bilder[-1]
                for b, k in enumerate(personen):
                    fuss = np.array([(k[0] + k[2]) / 2, k[3]])
                    weg = np.linalg.norm(fuss - s.zuletzt) / h
                    farbe = np.linalg.norm(farben[b] - s.farben[-1])
                    if weg < .55 + .2 * pause and farbe < 55 and .6 < (k[3] - k[1]) / h < 1.6:
                        kosten[a, b] = weg + farbe / 60
            paare = [(a, b) for a, b in zip(*linear_sum_assignment(kosten)) if kosten[a, b] < 1e3]
        else:
            paare = []
        for a, b in paare:
            s, k = aktiv[a], personen[b]
            fuss = np.array([(k[0] + k[2]) / 2, k[3]])
            pause = i - s.bilder[-1]
            s.tempo = .6 * s.tempo + .4 * (s.tempo + (fuss - s.zuletzt) / pause)
            s.zuletzt = fuss
            s.bilder.append(i); s.kaesten.append(k); s.farben.append(.8 * s.farben[-1] + .2 * farben[b])
        for a, b in paare:  # alle zwei Sekunden ein Foto, die drei größten bleiben am Ende übrig
            s, k = aktiv[a], personen[b]
            if (i - s.bilder[0]) % round(2 * takt) == round(takt):
                s.fotos.append((float(k[3] - k[1]), foto(bild, k)))
        belegt = {b for _, b in paare}
        aktiv += [Spur(i, k, farben[b]) for b, k in enumerate(personen) if b not in belegt]
        fertig += [s for s in aktiv if i - s.bilder[-1] > takt]
        aktiv = [s for s in aktiv if i - s.bilder[-1] <= takt]
        if i % 10 == 0:
            melde(nr / gesamt)
    fertig += aktiv
    if not zeiten:
        raise ValueError("Das Video enthält keine lesbaren Bilder.")
    return {"zeiten": zeiten, "takt": takt, "breite": breite, "hoehe": hoehe, "baelle": baelle, "bewegungen": bewegungen,
            "spuren": [{"b": np.array(s.bilder), "k": np.array(s.kaesten, np.float32), "f": np.median(np.array(s.farben, np.float32), axis=0),
                        "fotos": [f for _, f in sorted(s.fotos, key=lambda f: -f[0])[:3]] if len(s.bilder) > MIN_BILD_SEKUNDEN * takt else []}
                       for s in fertig if len(s.bilder) >= 3]}


def gerade(paare):
    """Körpergröße h = a * y + c aus (Fußposition y, Größe h), unempfindlich gegen Ausreißer."""
    if len(paare) < 12:
        return 0.0, float(np.median([h for _, h in paare])) if paare else 80.0
    y, h = np.array(paare).T
    if np.ptp(y) < 40:
        return 0.0, float(np.median(h))
    gut = np.ones(len(y), bool)
    for _ in range(6):
        a, c = np.polyfit(y[gut], h[gut], 1)
        rest = abs(h - (a * y + c))
        gut = rest < max(3, 2 * np.median(rest[gut]))
    return float(a), float(c)


def kamera_zwischen(d, i, j):
    m = np.eye(3)
    for n in range(i + 1, j + 1):
        if d["bewegungen"][n] is None:
            return None
        m = d["bewegungen"][n] @ m
    return m


def verlaengere(d, start, belegt, vor):
    """Sucht nach einer Lücke die eindeutig passende Fortsetzung. Im Zweifel lieber aufhören als verwechseln."""
    if "grenzen" not in d:
        d["grenzen"] = np.array([(s["b"][0], s["b"][-1]) for s in d["spuren"]])
        d["farben"] = np.array([s["f"] for s in d["spuren"]])
    s, kette = d["spuren"][start], []
    while True:
        ende = s["b"][-1] if vor else s["b"][0]
        k = s["k"][-1] if vor else s["k"][0]
        h, fuss = k[3] - k[1], ((k[0] + k[2]) / 2, k[3])
        treffer = []
        luecken = d["grenzen"][:, 0] - ende if vor else ende - d["grenzen"][:, 1]
        abweichung = np.linalg.norm(d["farben"] - s["f"], axis=1)
        for n in np.flatnonzero((luecken > 0) & (luecken <= 3 * d["takt"]) & (abweichung < 22)):
            if n in belegt:
                continue
            t, luecke, fd = d["spuren"][n], luecken[n], abweichung[n]
            anfang = ende + luecke if vor else ende - luecke
            m = kamera_zwischen(d, min(ende, anfang), max(ende, anfang))
            if m is None:
                continue
            erwartet = bewege(m if vor else np.linalg.inv(m), fuss)
            q = t["k"][0] if vor else t["k"][-1]
            weg = np.linalg.norm(np.array([(q[0] + q[2]) / 2, q[3]]) - erwartet) / h
            sek = luecke / d["takt"]
            if weg < .6 + 2.2 * sek and .6 < (q[3] - q[1]) / h < 1.6:
                treffer.append((weg + fd / 20 + sek, n))
        treffer.sort()
        if not treffer or (len(treffer) > 1 and treffer[1][0] < treffer[0][0] * 1.5 + .2):
            return kette
        kette.append(treffer[0][1]); belegt.add(treffer[0][1])
        s = d["spuren"][treffer[0][1]]


def folge(d, klicks, ids=()):
    """klicks: [{zeit, x, y}] mit x und y als Anteil der Bildbreite und Bildhöhe. ids: bestätigte Wege."""
    zeiten, B, H = np.array(d["zeiten"]), d["breite"], d["hoehe"]
    gewaehlt, ungenutzt = set(), 0
    for c in klicks:
        i, x, y = int(np.argmin(abs(zeiten - c["zeit"]))), c["x"] * B, c["y"] * H
        best = None
        for n, s in enumerate(d["spuren"]):
            j = int(np.argmin(abs(s["b"] - i)))
            if abs(s["b"][j] - i) > 3:
                continue
            x1, y1, x2, y2 = s["k"][j]
            h = y2 - y1
            weg = math.hypot(max(x1 - x, 0, x - x2), max(y1 - y, 0, y - y2)) / h
            if weg < .5 and (best is None or weg + abs(s["b"][j] - i) * .1 < best[0]):
                best = (weg + abs(s["b"][j] - i) * .1, n)
        if best is None:
            ungenutzt += 1
            continue
        if best[1] in gewaehlt:
            continue
        gewaehlt.add(best[1])
        belegt = set(gewaehlt)
        gewaehlt |= set(verlaengere(d, best[1], belegt, True)) | set(verlaengere(d, best[1], belegt, False))
    for n in ids:
        if n not in gewaehlt:
            gewaehlt.add(n)
            belegt = set(gewaehlt)
            gewaehlt |= set(verlaengere(d, n, belegt, True)) | set(verlaengere(d, n, belegt, False))
    if not gewaehlt:
        raise ValueError("An dieser Stelle wurde kein Spieler erkannt. Klicke dich an einer anderen Stelle an, an der du größer im Bild bist.")

    weg = {}
    for n in sorted(gewaehlt, key=lambda n: len(d["spuren"][n]["b"])):  # längste Spur gewinnt bei Überschneidung
        for b, k in zip(d["spuren"][n]["b"], d["spuren"][n]["k"]):
            weg[int(b)] = k
    bilder = sorted(weg)
    aktionen = ballaktionen(d, weg, gewaehlt)
    lauf = laufwerte(d, weg)
    return {
        "spur": [[round(float(zeiten[b]), 2)] + [round(float(v), 4) for v in
                 ((weg[b][0] + weg[b][2]) / 2 / B, weg[b][3] / H, (weg[b][3] - weg[b][1]) / H)] for b in bilder],
        "aktionen": aktionen, "lauf": lauf,
        "gefunden": round(len(bilder) / d["takt"], 1), "dauer": round(len(zeiten) / d["takt"], 1),
        "ball": round(sum(bool(b) for b in ballweg(d)) / max(1, len(zeiten)), 3), "ohneTreffer": ungenutzt,
        "kandidaten": kandidaten(d, gewaehlt, weg),
    }


def kandidaten(d, eigene, weg, anzahl=24):
    """Andere Wege mit gleicher Trikotfarbe, die der Spieler sein könnten, längste zuerst."""
    farbe = np.average([d["spuren"][n]["f"] for n in eigene], axis=0, weights=[len(d["spuren"][n]["b"]) for n in eigene])
    liste = []
    for n, s in enumerate(d["spuren"]):
        if n in eigene or not s["fotos"] or np.linalg.norm(s["f"] - farbe) > 26:
            continue
        if sum(int(b) in weg for b in s["b"]) > .1 * len(s["b"]):  # gleichzeitig zu sehen, also jemand anderes
            continue
        liste.append((len(s["b"]), n))
    return [{"id": int(n), "zeit": round(float(d["zeiten"][d["spuren"][n]["b"][0]]), 1), "sekunden": round(l / d["takt"]), "fotos": len(d["spuren"][n]["fotos"])}
            for l, n in sorted(liste, reverse=True)[:anzahl]]


def ballweg(d):
    """Der wahrscheinlichste Ballweg: Funde, die zusammen eine mögliche Flugbahn ergeben und nicht stillstehen.

    Als Ball zählt nur, was die KI selbst erkannt hat. Bewegte Flecken (Sicherheit .1) füllen kurze Lücken dazwischen.
    """
    if "ballweg" in d:
        return d["ballweg"]
    n, takt, (a, c) = len(d["zeiten"]), d["takt"], massstab(d)
    ruhe, mitglied, funde = None, [], []
    for i in range(n):
        m = d["bewegungen"][i]
        if m is None or ruhe is None:
            ruhe = Ruhepunkte(d["breite"])
        else:
            ruhe.weiter(m, i, takt)
        mitglied.append([ruhe.melde(x, y, i) for x, y, _ in d["baelle"][i]])
    for i in range(n):  # erst jetzt ist bekannt, wie oft an jeder Stelle etwas gemeldet wurde
        funde.append([f for f, p in zip(d["baelle"][i], mitglied[i]) if not (p[1] >= 5 and p[3] - p[2] > 3 * takt)])

    wert, von = [[] for _ in range(n)], [[] for _ in range(n)]
    luecke = max(2, round(.8 * takt))
    for i in range(n):
        m, frueher = np.eye(3), []
        for j in range(i - 1, max(-1, i - luecke - 1), -1):
            if d["bewegungen"][j + 1] is None:
                break
            m = m @ d["bewegungen"][j + 1]
            frueher += [(j, q, bewege(m, funde[j][q])) for q in range(len(funde[j]))]
        for x, y, s in funde[i]:
            meter = max(8, a * y + c) / SPIELERGROESSE
            best, her = 0.0, None
            for j, q, p in frueher:
                weg = math.hypot(x - p[0], y - p[1]) / meter
                tempo = weg / ((i - j) / takt)
                if tempo < 32:
                    w = wert[j][q] - .06 * (i - j - 1) - .004 * tempo
                    if w > best:
                        best, her = w, (j, q)
            wert[i].append(best + s)
            von[i].append(her)

    weg, frei = [None] * n, np.ones(n, bool)
    for w, i, q in sorted(((w, i, q) for i in range(n) for q, w in enumerate(wert[i])), reverse=True):
        if w < .55:
            break
        kette, stelle = [], (i, q)
        while stelle and frei[stelle[0]]:
            kette.append(stelle)
            stelle = von[stelle[0]][stelle[1]]
        kette.reverse()
        sicher = [n for n, (j, k) in enumerate(kette) if funde[j][k][2] > .1]
        teile = []
        for n in sicher:
            if teile and kette[n][0] - kette[teile[-1][-1]][0] <= takt:
                teile[-1].append(n)
            else:
                teile.append([n])
        for teil in teile:
            werte = [funde[kette[n][0]][kette[n][1]][2] for n in teil]
            if len(teil) < 3 or sum(werte) < .6 or max(werte) < .25:
                continue
            stueck = kette[teil[0]:teil[-1] + 1]
            frei[stueck[0][0]:stueck[-1][0] + 1] = False
            for (j, k), (jj, kk) in zip(stueck, stueck[1:] + [stueck[-1]]):
                weg[j] = funde[j][k][:2]
                if jj - j > 1:  # kurze Lücken geradlinig füllen
                    ende = bewege(np.linalg.inv(kamera_zwischen(d, j, jj)), funde[jj][kk])
                    for t in range(j + 1, jj):
                        g = (t - j) / (jj - j)
                        weg[t] = tuple(bewege(kamera_zwischen(d, j, t), (1 - g) * np.array(funde[j][k][:2]) + g * ende))
    d["ballweg"] = weg
    return weg


def ballaktionen(d, weg, eigene):
    """Zeitpunkte, an denen der Ball am Fuß ist und kein anderer Spieler näher dran ist."""
    baelle, andere = ballweg(d), {}
    for n, s in enumerate(d["spuren"]):
        if n not in eigene:
            for b, k in zip(s["b"], s["k"]):
                if baelle[b] is not None:
                    andere.setdefault(int(b), []).append(k)

    def abstand(k, p):
        h = k[3] - k[1]
        return math.hypot(max(k[0] - p[0], 0, p[0] - k[2]), max(k[1] + .45 * h - p[1], 0, p[1] - k[3] - .05 * h)) / h

    nah = []
    for b, k in sorted(weg.items()):
        if baelle[b] is None:
            continue
        a = abstand(k, baelle[b])
        if a < .28 and all(abstand(o, baelle[b]) >= a for o in andere.get(b, [])):
            nah.append(b)
    gruppen = []
    for b in nah:
        if gruppen and b - gruppen[-1][-1] <= 1.5 * d["takt"]:
            gruppen[-1].append(b)
        else:
            gruppen.append([b])
    return [{"t": round(float(d["zeiten"][g[0]]), 1), "bis": round(float(d["zeiten"][g[-1]]), 1), "typ": "kontakt", "ok": True, "ki": True}
            for g in gruppen]


def massstab(d):
    """Körpergröße in Pixeln als Funktion der Fußposition: h = a * (y - horizont), aus allen Spielern geschätzt."""
    if "massstab" not in d:
        k = np.concatenate([s["k"] for s in d["spuren"]])
        d["massstab"] = gerade(np.stack([k[:, 3], k[:, 3] - k[:, 1]], axis=1))
    return d["massstab"]


def laufwerte(d, weg):
    """Grobe Schätzung ohne vermessenes Feld. Gezählt wird nur, wo der Spieler im Bild ist."""
    a, c = massstab(d)
    if a <= .02:  # Kamera zu flach, um Entfernungen zu schätzen
        return None
    fenster = max(2, round(d["takt"]))  # eine Sekunde, glättet das Zittern der Kästen
    brennweite = .9 * d["breite"]
    bilder, tempi = sorted(weg), []
    fuss = {b: np.array([(weg[b][0] + weg[b][2]) / 2, weg[b][3]]) for b in bilder}

    def mittel(b):
        """Mittlere Fußposition um Bild b, in den Koordinaten von Bild b."""
        punkte = []
        for n in range(b - 2, b + 3):
            if n in fuss:
                m = kamera_zwischen(d, min(n, b), max(n, b))
                if m is not None:
                    punkte.append(bewege(m if n <= b else np.linalg.inv(m), fuss[n]))
        return np.mean(punkte, axis=0)

    b, strecke = bilder[0], 0.0
    while b <= bilder[-1] - fenster:
        z = b + fenster
        if b not in fuss or z not in fuss:
            b += 1
            continue
        m = kamera_zwischen(d, b, z)
        if m is None:
            b = z
            continue
        p, q = bewege(m, mittel(b)), mittel(z)
        hp, hq = max(8, a * p[1] + c), max(8, a * q[1] + c)
        quer = (q[0] - p[0]) * SPIELERGROESSE / ((hp + hq) / 2)
        tief = brennweite * SPIELERGROESSE * (1 / hq - 1 / hp)
        tempo = math.hypot(quer, tief) / (fenster / d["takt"])
        if tempo < 10.5:  # schneller als 38 km/h ist ein Messfehler
            tempi.append(tempo)
            strecke += tempo * fenster / d["takt"] if tempo > .4 else 0
        b = z
    if len(tempi) < 5:
        return None
    sprints, im = 0, False
    for t in tempi:
        if t > 6.9 and not im:
            sprints += 1
        im = t > 6.9
    return {"meter": round(strecke), "sekunden": round(len(tempi) * fenster / d["takt"]), "sprints": sprints,
            "spitze": round(float(np.percentile(tempi, 99)) * 3.6, 1)}


def sichere(d, pfad):
    with open(pfad, "wb") as f:
        pickle.dump(d, f)


def lade(pfad):
    with open(pfad, "rb") as f:
        return pickle.load(f)
