# Fortsetzungsprompt · FolioLab Open

Arbeite in https://github.com/joke0071/foliolab-open. Setze mit der Integration von **AP03 / #484** fort. Der [Arbeitsplan](KONSOLIDIERTE_ROADMAP.md) liegt auf `feature/flh05-import-foundation`.

## Aktueller GitHub-Stand

- **SW423 / #482** ist auf `36231116` in `main`. [Pflicht-CI](https://github.com/joke0071/foliolab-open/actions/runs/46328450873), Cloudflare-Build und [Browserabnahme](https://github.com/joke0071/foliolab-open/actions/runs/46334752804) sind grün. Die Konto-Tönung und die Kontrastkorrektur aus #481 und #483 sind enthalten. AP01 einschließlich AP02 ist live abgenommen.
- **SW424 / #484** ist als Entwurf auf `main` mit Head `1a1a81dd` umgesetzt. Der bytebasierte CSV-Leser erkennt striktes UTF-8 mit oder ohne BOM und akzeptiert im eindeutigen Fallback ISO-8859-1. Mehrdeutige C1-/CP1252-Bytes im Fallback, UTF-16, binäre Steuerzeichen und fehlerhaftes UTF-8 mit BOM erzeugen Fehler. [Pflicht-CI](https://github.com/joke0071/foliolab-open/actions/runs/46341153551) und [Wallet-CI](https://github.com/joke0071/foliolab-open/actions/runs/46341153597) sind grün. `npm run check` und 1.573 Unit-Tests bestanden.

## Fortsetzung

Prüfe aktuellen `main`, PR-Diff, `sw.js` und den grünen CI-Nachweis für denselben Stand. Starte bei einem neuen Stand die Pflichtprüfungen erneut. Integriere #484 nach den üblichen Freigabekriterien. Danach bindet **AP04a** den Leser an den normalen Dateieinstieg. **AP04b** folgt getrennt für die Textadapter in `shared-import.js`. Der native flatex-Pfad erhält in beiden Schritten die unveränderten Originalbytes. Prüfe denselben Latin-1-Auszug in den jeweiligen Einstiegspfaden und die vorhandene native flatex-Bytefixture. Bei anhaltender Instabilität sichere den letzten geprüften GitHub-Stand mit Prüflink und kleinstem nächsten Schritt.
