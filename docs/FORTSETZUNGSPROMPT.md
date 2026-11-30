# Start-Prompt · AP01 nachweisen

```text
Arbeite im Repository https://github.com/joke0071/foliolab-open auf dem aktuellen main. Lies zuerst docs/KONSOLIDIERTE_ROADMAP.md und folge dem Link zum aktiven Arbeitsplan auf feature/flh05-import-foundation. Prüfe main-SHA, offene PRs/Issues und CACHE/ASSETS in sw.js. Der Abgleich vom 30.11.2026 fand SW426, AP01 in #482 und den Byte-Decoder in #484 bereits integriert.

Bearbeite ausschließlich AP01, das Nachweis-Gate für CSV-Delimiter-Sniffing bei zitierten Kopfzeilen. Öffentlicher Einstieg ist parseCSV → readCSVRecords. Verwende diese synthetische zweizeilige CSV:
Datum;"Notiz, Text, Quelle, Intern";Betrag
2025-01-02;"Text, intakt";20

Erwarte Semikolon, drei exakte Kopf-/Datenfelder einschließlich der Kommas im Notizkopf und im Datenfeld. Prüfe außerdem Komma, Tab, BOM, Leerzeilen, CRLF, "" und eingebetteten Zeilenumbruch, expliziten Trenner, Gleichstand, Quellzeilen und bestehende Fehlergrenzen. Nutze tests/csv-batch.test.mjs, tests/bitpanda-preview.test.mjs, tests/phase3-csv-wallet-defi.test.mjs und tests/flatex-native.test.mjs. Führe npm run check und npm test aus. Prüfe mit Playwright die normale Dateiauswahl im Tab Buchungen online und nach Offline-Neustart: drei Mappingoptionen plus Leeroption, unveränderte Portfolio-Revision. Die anonymen Providerprofile in der Architektur bilden die Regression gegen native Dialekte.

Wenn alles passt, melde „AP01 bestätigt“, den geprüften SHA und AP02 als ersten offenen Entwicklungsschritt. Erzeuge dafür keinen Produktcommit und keine Cacheversion. Nur bei reproduzierter Regression korrigiere den bestehenden Lexer mit Unit-Regression, prüfe den SW-Gate des Workflows und die Browserstrecke auf dem gemeinsamen Stand. Baue in AP01 weder den Multi-File-Planer noch Kontoanlage, FIFO oder UI.
```
