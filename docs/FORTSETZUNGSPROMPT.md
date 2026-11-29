# Fortsetzungsprompt · FolioLab Open

Arbeite in https://github.com/joke0071/foliolab-open. Schließe zuerst die laufende Integrationskette **#480 → #481 → #482** ab. Danach bearbeite **AP03**. Baue auf dem jeweils aktuellen `main` und den bestehenden PRs auf. Der [Arbeitsplan](KONSOLIDIERTE_ROADMAP.md) liegt auf `feature/flh05-import-foundation`.

## GitHub-Checkpoint vom 29.11.2026

- **#480 / SW412**, Head `62491ab3`. Speicherleiste in „Mehr“ und Marktklimafarben. Offen, [Pflicht-CI](https://github.com/joke0071/foliolab-open/actions/runs/46316771089) lief beim Checkpoint.
- **#481 / SW420**, Head `cbbfbcda`. Draft auf #480. Nur unter „Übersicht → Meine Konten und Depots“ werden Positionskarten in der vorhandenen Kontofarbe getönt. Lokal 1.567 Tests und 150 Ansichten in Chromium, Firefox und WebKit geprüft. Nativer Firefox-Zoom bei 200 % bestanden.
- **#482 / SW421**, Head `ace12895`. Draft auf #481. AP01 einschließlich AP02 ist implementiert. Die CSV-Erkennung zählt Semikolon, Komma und Tab im ersten nichtleeren logischen Kopfdatensatz außerhalb zitierter Felder. Lokal 1.570 Tests bestanden, davon 48 gezielte Importtests. Die gemeldete CSV ließ sich über die Dateiauswahl auch nach einem Offline-Neustart einlesen.
- `main` stand beim Checkpoint auf SW405 (`d0e10c99`). Die beiden lokalen Abnahmen der Entwürfe liegen vor. Ihre Pflicht-CI und Live-Abnahme stehen aus.

## Integration und Freigabe

1. Prüfe beim Start den aktuellen `main`, die Cacheversion in `sw.js`, Status, Basis und Head der drei PRs sowie die zugehörigen CI-Läufe. Verwende bereits laufende Prüfungen des aktuellen Stands. Falls #480 inzwischen abgeschlossen ist, setze beim ersten offenen PR fort. Falls #480 einen neuen Commit bekommen hat, prüfe dessen Änderungen und übernimm sie in der bestehenden Reihenfolge.
2. Führe #481 erst nach #480 und #482 erst nach #481 nach `main`. Stelle den jeweiligen Draft auf den dann aktuellen `main`, prüfe nach einem Squash den effektiven Diff und verwende die vorhandenen Feature-Commits. Halte Cacheversionen eindeutig. Auf dem tatsächlich zu mergenden Stand müssen Syntax, Tests und Pflicht-CI grün sein. Prüfe danach die ausgelieferte Version im bestehenden Live-Abnahmeweg. Bei #481 prüfe die Flatex- und Ledger-Karten in der Übersicht, bei #482 die CSV-Vorschau und den Offline-Neustart. Nutze für die Details die PR-Beschreibungen und den Arbeitsplan.
3. Sobald AP01 live abgenommen ist, setze **AP03** als eigenen Schnitt um. Baue in `src/csv-records.js` einen bytebasierten Leser mit strikter UTF-8-Erkennung einschließlich BOM, ISO-8859-1-Fallback und klarer Behandlung von C1-/CP1252-Bytes, UTF-16 und Binärdaten. Prüfe „Gebühr“, „Stück“ und „Müller“ mit Byte-Fixtures. Der native flatex-Decoder erhält weiterhin die Originalbytes. Die Anbindung an die Einstiegspfade folgt in AP04a und AP04b. Führe `npm run check` und `npm test` aus.

Bei einem reproduzierbaren Fehler grenze ein, ob er am neuen Commit, am Integrationsstand oder am Runner liegt. Korrigiere einen klaren Fehler im bestehenden Schnitt und wiederhole nur die betroffenen Prüfungen plus Pflicht-CI vor dem Merge. Bei anhaltender Instabilität hinterlasse einen GitHub-Checkpoint mit letztem geprüften Commit, PR, konkretem Fehler, Prüflink und dem kleinsten nächsten Schritt. Berichte am Ende getrennt über lokale Tests, CI, Merge und Live-Stand und aktualisiere die betroffenen Statuszeilen im Arbeitsplan.
