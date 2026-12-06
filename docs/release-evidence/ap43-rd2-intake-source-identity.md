# AP43.RD.2 · Intake und Quellidentität

Synthetischer Folgeprüfstand zum [Arbeitsplan aus #537](https://github.com/joke0071/foliolab-open/blob/f7c0e83649a7c04b574478e8a6cc9dbd776dc293/docs/AP43_CSV_IMPORT_RELIABILITY.md). Basis ist [#546 am Head 08419e8](https://github.com/joke0071/foliolab-open/commit/08419e8cf2ba953841fb38ca900ac0eea7eadfa7). Der Folgecommit baut beim Service-Worker und der Versionsanzeige auf dessen Stand auf.

## Vorhandene Verträge

| Gegenstand | Prüfbeleg |
| --- | --- |
| CP1252 und vollständige Quelltexte | [AP02](../../tests/shared-import.test.mjs) prüft flatex-Depot mit echtem CP1252-C1-Eurozeichen, Text mit eingebettetem CRLF, Zusatzspalte und Originalreferenz, außerdem flatex-Konto und den regulären Erkennungsvertrag. [AP02 im Browser](../../tests/browser-shared-import.mjs) prüft die sechs Originalprofile mit synthetischen Dateien. [CSV-Bytevertrag](../../tests/csv-batch.test.mjs) schützt die Ablehnung uneindeutiger C1-Bytes im generischen Import und kaputter BOM-Dateien. |
| BOM und kurzer Bitpanda-Dialekt | [CSV-Bytevertrag](../../tests/csv-batch.test.mjs), [Kraken-Ledger](../../tests/kraken-ledger.test.mjs) und [AP02](../../tests/shared-import.test.mjs) prüfen BOM sowie Bitpanda mit fünf logischen Vorspannrecords, Kopfzeile 7 und Datenzeilen 8–11. Drei kurze Altzeilen behalten für Tax Fiat den Wert unbekannt. [Bitpanda-Vorschau](../../tests/bitpanda-preview.test.mjs) prüft die Grenzen des Kurzdialekts und identische bzw. widersprüchliche IDs. |
| Identitätsgrenzen | [AP03](../../tests/p0-import-identity.test.mjs) und [flatex](../../tests/flatex-native-identity.test.mjs) prüfen Payload, Kontobereich, Quellherkunft und Backup. [Kraken-Quellplan](../../tests/kraken-source-plan.test.mjs) prüft identische und widersprüchliche Ledger-Beine bei überlappenden Dateien. [#546](./ap43-rd2-bitpanda-field-roles.md) belegt die Bitpanda-Feldrollen und die Dateisperre. |

## Synthetische Gegenproben

Die neuen Proben laufen über [Bytes und regulären Buchungsplan](../../tests/ap43-rd2-intake-identity.test.mjs) sowie [Dateiauswahl und Drop im Buchungsdialog](../../tests/browser-p0-multi-csv.mjs).

| Probe | Erwartete und gemessene Wirkung |
| --- | --- |
| Kraken mit UTF-8-BOM, Asset und Gebührenasset S | Eine Ledger-ID, eine Referenzgruppe, zwei Buchungen. Exakt 0.135792468013579246 S Eingang und 0.000000000000000003 S Gebühr ergeben 0.135792468013579243 S. Kein fälschlicher Währungsbefund. Die umbenannte identische Datei plant null Änderungen. |
| Dieselbe Kraken-ID mit einer anderen Referenz in der Auswahl | Vier logische Ledger-Datenrecords ergeben drei Referenzen. Zwei widersprüchliche Records, ein weiterer Record in einer gesperrten Referenz und ein unabhängiger Record. Beide belegten Konfliktorte bleiben auffindbar. Einzig 0.75 ETH wird geplant. |
| Dieselbe Kraken-ID mit einer neuen Referenz nach der Übernahme | Basisfehler im Picker mit drei geplanten Buchungen und null offenen Vorgängen. Nach Korrektur ein offener Kraken-Konflikt in Datenzeile 2 und eine unabhängige Bitpanda-Buchung für 37 EUR. Sie trägt denselben ID-Text im eigenen Quellbereich. Die bestehenden Kraken-Buchungen, Mengen und AP03-Links bleiben im Test exakt gleich. Die Journal-Evidenz greift auch in einem validierten Backup ohne AP03-Links, soweit das gespeicherte Konto den Ledger-Beleg nachweist. |
| Dokumentarische Wiederholungen und Ausschlüsse | Der Kraken-Quellplan weist vier Records genau einmal aus, davon einen beobachteten, einen wiederholten und zwei durch bestehende Fachregeln ausgefilterte Records. Bei Bittr ergeben Datenzeilen 2 und 4 mit Leerzeile 3 genau einen Kaufbeleg. 0.00247019 BTC brutto minus 0.00000408 BTC Mininggebühr ergibt genau 0.00246611 BTC netto, bei 59.23 EUR Fiatbetrag und 0.82 EUR Servicegebühr im Quellbeleg. Kauf und Auslieferung wirken je einmal. |
| Browserzustand | Der Test vergleicht alle Portfolio-Store-Records inklusive Revision und Undo sowie beobachtete Schreiboperationen vor Vorschau und nach Abbruch. Die Übernahme der synthetischen Kraken-Ausgangsdatei erhöht die Revision einmal. Die Fälle mit abgebrochener Vorschau hinterlassen identische Records und keine weiteren Schreiboperationen. |

Die Zeilenbilanz in diesen Proben bezieht sich auf Intake und native Quellen. Bei unlesbarer Struktur greift weiterhin die Dateisperre. Die vollständige wirtschaftliche Partition auf unveränderten Originalen, Salden und Bewertungsabdeckung sowie die Anbieterquoten aus dem Arbeitsplan brauchen den separaten fachlichen Lauf. Das Einordnen ausgefilterter Kraken-Beine in Saldopfade und die fachliche Auswertung fehlgeschlagener Ledger-Operationen sind spätere Arbeitsschritte. Eine ältere Buchung ohne Quelllink oder erhaltene Ledger-Evidenz belegt keinen historischen Ledger-ID-Vergleich über geänderte Referenzen.
