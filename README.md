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

- **KI-Auswertung:** Anschluss in `assets/js/analyse.js`, Datenformat in `assets/js/daten.js`
- **Videos über Plattform-Links laden:** Dafür ist ein Server nötig, denn der Browser darf fremde Seiten nicht auslesen. Vorher die Nutzungsbedingungen der Anbieter prüfen.
- **Server und Datenbank:** Konten und Spiele liegen nur im Browser (`assets/js/speicher.js`)
- **Sichere Anmeldung:** Im Prototyp genügt die E-Mail-Adresse, es gibt kein Passwort
- **Rechtliches:** gelb markierte Stellen ausfüllen und prüfen lassen

## Lokal starten

```
python3 -m http.server 8000
```

Danach http://localhost:8000 öffnen.

## Schrift

Schibsted Grotesk, SIL Open Font License, Lizenz in `assets/fonts/LICENSE`.
