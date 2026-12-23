# Halbraum

Prototyp einer Website zur Spielanalyse für Amateurfußballer. Der Name ist ein Arbeitstitel und noch nicht auf Markenrechte geprüft.

## Was funktioniert

- Startseite, Registrierung, Anmeldung, Konto, Impressum, Datenschutz und AGB (Rechtstexte sind Entwürfe)
- Spielvideo öffnen und den eigenen Spieler anklicken
- Szenen selbst markieren; daraus entstehen Werte, Spielfeld, Heatmap und Spielverlauf
- Highlight-Video abspielen und herunterladen (ohne Ton)
- Beispielspiel mit erfundenen Daten

## Was noch fehlt

- **KI-Auswertung:** Anschluss in `assets/js/analyse.js`, Datenformat in `assets/js/daten.js`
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
