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
    netz = YOLO(modell)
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
    alt, breite, hoehe = None, 0, 0

    for nr in range(gesamt):
        if not film.grab():
            break
        if nr % schritt:
            continue
        ok, bild = film.retrieve()
        if not ok:
            continue
        i = len(zeiten)
        zeiten.append(nr / fps)
        hoehe, breite = bild.shape[:2]
        erg = netz.predict(bild, imgsz=kante, conf=.08, classes=[0, 32], device=wo, verbose=False)[0].boxes
        art, sicher, kasten = erg.cls.cpu().numpy(), erg.conf.cpu().numpy(), erg.xyxy.cpu().numpy()
        personen = [k for a, s, k in zip(art, sicher, kasten) if a == 0 and s > .3 and k[3] - k[1] > 14]
        baelle.append([((k[0] + k[2]) / 2, (k[1] + k[3]) / 2, float(s)) for a, s, k in zip(art, sicher, kasten) if a == 32])
        farben = [trikotfarbe(bild, k) for k in personen]

        f = 640 / breite
        grau = cv2.cvtColor(cv2.resize(bild, None, fx=f, fy=f, interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY)
        m = kamerabewegung(alt, grau, [s.kaesten[-1] for s in aktiv if s.bilder[-1] == i - 1], f) if alt is not None else np.eye(3)
        bewegungen.append(m)
        alt = grau
        if m is None:  # Schnitt im Video: alle Wege enden hier.
            fertig += aktiv
            aktiv, m = [], np.eye(3)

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
    """Ein Ball je Bild. Liegengebliebene Bälle neben dem Feld fallen heraus, weil sie sich nicht bewegen."""
    if "ballweg" in d:
        return d["ballweg"]
    n, takt = len(d["zeiten"]), d["takt"]
    weg, letzte, seit = [None] * n, None, 99
    for i in range(n):
        m = d["bewegungen"][i]
        if m is None:
            letzte, seit = None, 99
        elif letzte is not None:
            letzte = bewege(m, letzte)
        seit += 1
        wahl = None
        for x, y, s in d["baelle"][i]:
            sprung = np.hypot(x - letzte[0], y - letzte[1]) / d["breite"] if letzte is not None else 0
            if letzte is not None and seit < takt and sprung > .06 * seit + .02:
                continue
            wert = s - sprung
            if s > .12 and (wahl is None or wert > wahl[0]):
                wahl = (wert, x, y)
        if wahl:
            weg[i], letzte, seit = (wahl[1], wahl[2]), np.array(wahl[1:]), 0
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
        y, h = k[:, 3], k[:, 3] - k[:, 1]
        gut = np.ones(len(y), bool)
        for _ in range(6):
            a, c = np.polyfit(y[gut], h[gut], 1)
            rest = abs(h - (a * y + c))
            gut = rest < max(3, 2 * np.median(rest[gut]))
        d["massstab"] = (float(a), float(c))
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
