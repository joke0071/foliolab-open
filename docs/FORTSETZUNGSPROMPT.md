# Fortsetzungsprompt · FolioLab Open

Arbeite in https://github.com/joke0071/foliolab-open. Schließe zuerst die laufende Integrationskette **#480 → #481 → #482** ab. Danach bearbeite **AP03**. Baue auf dem jeweils aktuellen `main` und den bestehenden PRs auf. Der [Arbeitsplan](KONSOLIDIERTE_ROADMAP.md) liegt auf `feature/flh05-import-foundation`.

## GitHub-Checkpoint

- **#480 / SW412** ist auf `56e217b5` in `main`. [Pflicht-CI](https://github.com/joke0071/foliolab-open/actions/runs/46316771089) und [Cloudflare- und Release-Paketabnahme](https://github.com/joke0071/foliolab-open/actions/runs/46318566142) sind grün.
- **#481 / SW420** ist auf `68a43a60` in `main`. [Integrations-CI](https://github.com/joke0071/foliolab-open/actions/runs/46318601133) grün. Die [Release-Abnahme](https://github.com/joke0071/foliolab-open/actions/runs/46324518044) läuft. Unter „Übersicht → Meine Konten und Depots“ werden die Positionskarten in der Kontofarbe getönt. Lokal 1.567 Tests, 150 Browseransichten und nativer Firefox-Zoom bei 200 % bestanden.
- **#482 / SW421**, Head `ace12895`, zielt auf `main`. [Integrations-CI](https://github.com/joke0071/foliolab-open/actions/runs/46324546755) läuft. AP01 einschließlich AP02 ist implementiert. Lokal 1.570 Tests bestanden, darunter 48 gezielte Importtests. Die gemeldete CSV ließ sich über die Dateiauswahl auch nach einem Offline-Neustart einlesen.

Warte vor dem Merge von #482 auf dessen grüne Pflicht-CI und die SW420-Release-Abnahme. Ein weiterer `main`-Push bricht den laufenden Release-Workflow auf diesem Branch ab. AP03 beginnt nach der Live-Abnahme von AP01.

## Integration und Freigabe

1. Prüfe beim Start den aktuellen `main`, die Cacheversion in `sw.js`, Status, Basis und Head der drei PRs sowie die zugehörigen CI-Läufe. Verwende bereits laufende Prüfungen des aktuellen Stands. Falls #480 inzwischen abgeschlossen ist, setze beim ersten offenen PR fort. Falls #480 einen neuen Commit bekommen hat, prüfe dessen Änderungen und übernimm sie in der bestehenden Reihenfolge.
2. Führe #481 erst nach #480 und #482 erst nach #481 nach `main`. Stelle den jeweiligen Draft auf den dann aktuellen `main`, prüfe nach einem Squash den effektiven Diff und verwende die vorhandenen Feature-Commits. Halte Cacheversionen eindeutig. Auf dem tatsächlich zu mergenden Stand müssen Syntax, Tests und Pflicht-CI grün sein. Prüfe danach die ausgelieferte Version im bestehenden Live-Abnahmeweg. Bei #481 prüfe die Flatex- und Ledger-Karten in der Übersicht, bei #482 die CSV-Vorschau und den Offline-Neustart. Nutze für die Details die PR-Beschreibungen und den Arbeitsplan.
3. Sobald AP01 live abgenommen ist, setze **AP03** als eigenen Schnitt um. Baue in `src/csv-records.js` einen bytebasierten Leser mit strikter UTF-8-Erkennung einschließlich BOM, ISO-8859-1-Fallback und klarer Behandlung von C1-/CP1252-Bytes, UTF-16 und Binärdaten. Prüfe „Gebühr“, „Stück“ und „Müller“ mit Byte-Fixtures. Der native flatex-Decoder erhält weiterhin die Originalbytes. Die Anbindung an die Einstiegspfade folgt in AP04a und AP04b. Führe `npm run check` und `npm test` aus.

Bei einem reproduzierbaren Fehler grenze ein, ob er am neuen Commit, am Integrationsstand oder am Runner liegt. Korrigiere einen klaren Fehler im bestehenden Schnitt und wiederhole nur die betroffenen Prüfungen plus Pflicht-CI vor dem Merge. Bei anhaltender Instabilität hinterlasse einen GitHub-Checkpoint mit letztem geprüften Commit, PR, konkretem Fehler, Prüflink und dem kleinsten nächsten Schritt. Berichte am Ende getrennt über lokale Tests, CI, Merge und Live-Stand und aktualisiere die betroffenen Statuszeilen im Arbeitsplan.
