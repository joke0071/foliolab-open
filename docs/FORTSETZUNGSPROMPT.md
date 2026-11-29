# Fortsetzungsprompt · FolioLab Open · AP01

Arbeite im Repository https://github.com/joke0071/foliolab-open. Setze jetzt **AP01 – automatische CSV-Trennzeichenerkennung für zitierte Kopfzeilen** um. Liefere die Änderung und den tatsächlich ausgeführten Nachweis in diesem Durchlauf.

**Einstieg.** Hole den aktuellen `main`, prüfe `sw.js`, offene PRs und den Parser. Historischer Bezug vom 29.11.2026: `main` war `6b59477014c0ebea21b0e49d79ee5fcbcc0554b0` (SW399, 1.568 bestandene Node-Tests). Beim Veröffentlichen des Plans war #478 mit den flachen Belegkarten als SW400 auf `main` (`7302a8eb`) integriert. Entwickle vom aktuellen Produktzweig. Der Planungszweig `feature/flh05-import-foundation` enthält historische Produktstände. Übernimm daraus keine Produktdateien. Der aktualisierte Plan heißt `docs/KONSOLIDIERTE_ROADMAP.md`. Du kannst AP01 auch allein mit diesem Prompt ausführen.

**Produktkontext.** FolioLab ist eine lokale Vanilla-JS-PWA mit fünf Tabs, IndexedDB, Revisionsvergleich gegen konkurrierende Schreibvorgänge, einem Buchungsjournal und optionalen Datenquellen. 6/6 Kernbereiche und 18/29 historische Folgepakete sind im definierten Umfang abgenommen. Die neue Priorität ist ein App-Tipp auf CSV-Import, System-Dateiwahl, danach automatische Verarbeitung mit Batch-Undo und Ledger Replay. Darauf folgen direktes Bearbeiten und Löschen mit einem 6–8 Sekunden sichtbaren Rückgängig-Toast. Bekannte EUR-Cash- und begrenzte flatex-Folgefälle haben bereits einen Schnellweg. Ungeklärte Quellgruppen bleiben erkennbar und erzeugen keine zweifelhaften Finanzbuchungen.

**AP01 im Code.** Lies `src/csv-records.js` und den Aufrufer `parseCSV` in `src/csv-import.js`. `readCSVRecords` zählt auf SW399 Trennzeichen auch innerhalb von Anführungszeichen in der ersten physischen Zeile. Der eigentliche Lexer unterstützt bereits quoted Felder. Reproduziere zuerst diesen Fall mit Node im Repo-Root:

```js
import assert from 'node:assert/strict';
import { parseCSV } from './src/csv-import.js';

const input = 'Datum;"Notiz, Text, Quelle, Intern";Betrag\r\n2026-11-01;"a,b";12,50';
const parsed = parseCSV(input);
assert.equal(parsed.delimiter, ';');
assert.deepEqual(parsed.headers, ['Datum', 'Notiz, Text, Quelle, Intern', 'Betrag']);
assert.equal(parsed.rows[0]['Notiz, Text, Quelle, Intern'], 'a,b');
assert.equal(parsed.rows[0].Betrag, '12,50');
```

Führe die Probe als ES-Modul aus, z. B. mit `node --input-type=module` und Eingabe über stdin. Auf dem geprüften SW399 bricht sie mit „CSV enthält ein ungültiges Anführungszeichen.“ ab. Falls ein neuerer main den Fall bereits korrekt löst, prüfe die unten genannten Gegenfälle, dokumentiere den belegten Umfang und ergänze ausschließlich eine fehlende dauerhafte Regression, bevorzugt in `tests/csv-batch.test.mjs`. Sind Verhalten und Tests vollständig vorhanden, belege den Abschluss am exakten Stand.

**Umsetzung und Abnahme.** Erkenne `;`, `,` und Tab anhand des ersten nichtleeren, vollständigen logischen Kopfdatensatzes. Zähle Kandidaten nur außerhalb zitierter Felder, auch bei einem längeren zulässigen Kopf. Berücksichtige BOM, führende Leerzeilen, LF und CRLF, maskierte doppelte Anführungszeichen sowie Zeilenumbrüche und Trennzeichen in zitierten Feldern. Erhalte explizite Delimitervorgaben, Zeilenpositionen, Obergrenzen und das Fehlerverhalten bei kaputten Daten. Achte auf bestehende mehrzeilige Anbieter-Präambeln und erhalte die bisherigen Auswahlregeln bei Gleichstand und Einspaltigkeit. Nutze den vorhandenen Parser. Die Korrektur gehört nach `src/csv-records.js`. Für ausgelieferte Assets verlangt der Workflow eine frische Cacheversion in `sw.js`. Bestimme sie erst am aktuellen Integrationsstand. Für AP01 höchstens drei Dateien: Parser, eine passende bestehende CSV-Testdatei und die vom Workflow verlangte Cache-Revision. Bei einer reinen Teständerung greift die Cachepflicht für ausgelieferte Assets nicht. UI und Journal liegen außerhalb dieses Schnitts.

Prüfe die obige Eingabe, je eine echte Komma- und Tab-Datei, einen mehrzeiligen zitierten Header, eine einspaltige Datei, einen explizit gesetzten Trenner und ein nicht geschlossenes Zitat. Prüfe Feldinhalte, Zeilenposition und das dokumentierte Verhalten bei Grenzen. Prüfe einfache Altformate, BOM und die numerischen Kontrollwerte `1.234,56` und `1,234.56`. Führe `node --test tests/csv-batch.test.mjs tests/phase3-csv-wallet-defi.test.mjs tests/flatex-native.test.mjs tests/shared-import.test.mjs`, `npm run check` und `npm test` aus. Verwende synthetische Testdaten. Bestehende Browser-, Wallet-, Offline- und Release-Gates gelten am gemeinsamen Integrationsstand. Für diesen reinen Parser-Schnitt genügt lokal die Node-Prüfung. Mit der dauerhaften Regression in AP01 ist der frühere AP02 abgedeckt. Der nächste fachliche Schnitt ist AP03 zur Byte-Erkennung von UTF-8/ISO-8859-1 unter Erhalt des nativen flatex-Decoders.

**Designregeln für die Fortsetzung.** Material Design 3 für Übersicht, Verlauf, Positionen, Buchungen und Mehr. Einheitliche getönte Header-Karten, linksbündige Unterreiter auf Mobile/Desktop, Speicher und Drive in der kompakten Statusleiste „System & Daten“ unter Mehr. Marktklima mit vier Stufen und Popover, „Teilweise“ bei unzureichenden Daten. Einheitliche Leerzustände, in Buchungen flache Gradient-Belege mit CSV/Manuell. Nach **jeder UI-Änderung** alle fünf Tabs leer und befüllt auf **320, 390, 430, 1024 und 1440 CSS-px** in Chromium, Firefox und WebKit selbst ansehen. Fokus, Touch, Tastatur, echten 200-%-Zoom, Überlauf, Statusansage und Rückkehr prüfen. Bei Änderungen am Buchungs-Breakpoint zusätzlich 767/768 px. AP01 ist ein Parser-Schnitt.

Berichte am Ende Produktbasis, geänderte Dateien, Ergebnis der Vorher-/Nachher-Probe, Testzahlen und nächsten AP. Weise lokale Verifikation, CI, Merge und Live-Abnahme jeweils nur dann aus, wenn sie tatsächlich stattgefunden haben.
