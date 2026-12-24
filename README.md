# Halbraum

Prototyp einer Website zur Spielanalyse für Amateurfußballer. Der Name ist ein Arbeitstitel und noch nicht auf Markenrechte geprüft.

## Was funktioniert

- Startseite, Registrierung, Anmeldung, Konto, Impressum, Datenschutz und AGB (Rechtstexte sind Entwürfe)
- Videodatei oder direkten Videolink (MP4, MOV, WebM) öffnen und den eigenen Spieler anklicken
- Links von Veo, Hudl, YouTube und anderen Seiten beim Spiel speichern
- Szenen selbst markieren; daraus entstehen Werte, Spielfeld, Heatmap und Spielverlauf
- Highlight-Video abspielen und herunterladen (ohne Ton)
- Beispielspiel mit erfundenen Daten

## Was noch fehlt

- **KI:** Pässe, Zweikämpfe, Heatmap und Mannschaftswerte automatisch erkennen (Datenformat in `assets/js/daten.js`)
- **Videos über Plattform-Links laden:** Dafür ist ein Server nötig, denn der Browser darf fremde Seiten nicht auslesen. Vorher die Nutzungsbedingungen der Anbieter prüfen.
- **Server und Datenbank:** Konten und Spiele liegen nur im Browser (`assets/js/speicher.js`)
- **Sichere Anmeldung:** Im Prototyp genügt die E-Mail-Adresse, es gibt kein Passwort
- **Rechtliches:** gelb markierte Stellen ausfüllen und prüfen lassen

## Auswertungsprogramm für den Mac

Im Terminal einfügen:

```
curl -LsSf https://raw.githubusercontent.com/geilomatico800max/halbraum/main/mac/start.sh | bash
```

Das Programm lädt Videos über Freigabelinks von Google Drive, Dropbox, Nextcloud oder direkte Videolinks, verfolgt den angeklickten Spieler, findet Ballaktionen und schätzt Laufwerte. Alles bleibt auf dem Rechner im Ordner `Halbraum`.

- `mac/auswertung.py`: Erkennung, Verfolgung und Kennzahlen
- `mac/server.py`: lokaler Server, nur von diesem Rechner erreichbar
- Die KI nutzt YOLO11 von Ultralytics (AGPL-3.0). Vor einem kommerziellen Start braucht es deren Lizenz oder ein anderes Modell.
- Getestet mit einem Ausschnitt aus SoccerTrack v2 (Scott et al., CC BY 4.0).

## Schrift

Schibsted Grotesk, SIL Open Font License, Lizenz in `assets/fonts/LICENSE`.
