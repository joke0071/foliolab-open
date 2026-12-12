# AP43.RD.2 · Bitpanda-Feldrollen bei fehlender Währung

Gegenprobe zum [CSV-Messvertrag](../AP43_CSV_IMPORT_RELIABILITY.md) auf [SW538](https://github.com/joke0071/foliolab-open/commit/f76e94eea9015093304468059f6844be6f9a6bad). SW539 übernimmt die Feldrollen aus [#546](https://github.com/joke0071/foliolab-open/pull/546) unter den heutigen Importregeln.

## Feld- und Zeilenvertrag

| Fall | Diagnose | Buchungsschutz |
| --- | --- | --- |
| `transfer`, exakter `Asset market price` 0, `Asset market price currency` leer oder `-` | `optional-reference-currency-missing`. Die Quellzahl 0 und die fehlende Währung bleiben getrennt. Die Referenz liefert keinen Preis- oder FX-Beleg. | Die Intake-Dateisperre bleibt wirksam. Auch der direkte Providerentwurf hält die Zeile weiter zurück. Die Gegenbuchung benötigt einen eigenen Beleg. |
| Exakt positive `Fee`, `Fee asset` leer oder `-` | `positive-fee-currency-missing`. Der vollständige Dezimalwert bleibt mit fehlender Gebührenwährung beziehungsweise fehlendem Gebührenasset sichtbar. | Intake hält die Datei gesperrt. Der Providerentwurf sperrt die Gruppe auch im nativen Staking-Pfad vor der bisherigen Neutralbehandlung ohne Earn-Zuordnung. Der Entwurf erzeugt weder eine Gebühr noch eine Ersatzbewertung. |
| Vollständig belegte Nachbarzeile in derselben Datei | Eigene Quellzeile, ohne einen der beiden Feldbefunde. | Die Vorschau weist den Rückhalt durch die Dateisperre aus. Die vollständige Kontrollauswahl lässt sich im Test über den bisherigen Bestätigungspfad verarbeiten. |

Der [Bitpanda-Parser](../../src/bitpanda-preview.js) erfasst in `fieldFindings` den Grund, die exakte Zahl, die physische Startzeile und beide Spalten ab 1, auch bei umgestellten Headern. Die [Dateiprüfung](../../src/csv-intake.js) erhält die bisherige Währungssperre. Unter **Dateien und Formatdetails → Quellzeilen der gesperrten Datei** zeigt die [Vorschau](../../src/shared-import-ui.js) die Feldursache oder den Rückhalt durch die Dateisperre. Vorspann, Kopfzeile und Leerzeilen zählen nicht als Datenzeilen.

Auf SW538 sperrt der [reguläre Planer](../../src/shared-import.js) beide Dateien bereits. Im [direkten Entwurf](../../src/bitpanda-import.js) konnte Staking ohne Earn-Zuordnung trotz einer positiven Gebühr ohne Asset als `neutral` gelten. Die Gebührenprüfung erfolgt jetzt nach der Konfliktprüfung und den bestehenden [Ausschlüssen für Serien und Kleinstbeträge](../../tests/bitpanda-ignore.test.mjs), vor der Einstufung als neutral. Die [Bestätigung von EUR-Gutschriften](../../tests/bitpanda-fiat-credit.test.mjs) bleibt erforderlich, wenn die entsprechende Gebühr vorliegt.

## Öffentliche synthetische Gegenproben

| Auswahl | Datenrecords | Erwartete Buchungswirkung im Test |
| --- | ---: | --- |
| Transfer mit fehlender optionaler Referenz und vollständiger Einzahlung | 2 | Null Buchungen. Die Referenz steht auf Zeile 5, die zurückgehaltene Einzahlung auf Zeile 6. Mit belegter Referenzwährung bleibt die Gegenbuchung offen und die Einzahlung ist im Kontrollentwurf einzeln buchbar. |
| Positive Gebühr ohne Währung und vollständige Einzahlung | 2 | Null Buchungen. Der separate Providerentwurf weist die Gebühr der gesperrten Gruppe zu. |
| Vollständige Einzahlung, Kauf und Verkauf | 3 | Drei Buchungen. Aus `169.625 − 112 + 43.25` folgen `100.875 EUR`. Von `4.375 ETH` bleiben nach dem Verkauf von `1.125 ETH` genau `3.25 ETH` mit `83.2 EUR` FIFO-Restbasis. Der Marktpreis stammt aus einem eigenen Feld und fließt in diese Rechnung nicht ein. |
| Widersprüchliche Zeilen zur bereits gespeicherten ID, geänderter Einzelbeleg und identische Wiederholung | 2 / 1 / 3 | Null neue Buchungen je Auswahl. Der Widerspruch bleibt offen. Alle drei vollständigen Wiederholungen sind als vorhanden erkannt. |
| Gesperrte Wiederwahl nach Restore | 4 | 25 Serienbelege, ein Kleinstbetrag und der gesondert gebuchte Reward bleiben unverändert. |

Die [Node-Gegenproben](../../tests/ap43-rd2-bitpanda.test.mjs) prüfen direkte und gebundene Parserzeilen, Feldpositionen, Providerentwurf und den Planer des regulären Pickers. Die [Browserprobe](../../tests/browser-p0-multi-csv.mjs) verwendet **Buchungen → CSV importieren** und Drag & Drop. Sie vergleicht die sichtbaren Zeilen, Datenbankrevision und Schreibvorgänge bei Vorschau und Abbruch. Mit der vollständigen Kontrolle prüft sie Bestätigung, Wiederimport, Backup/Restore und die importbezogene Rücknahme im ursprünglichen und im wiederhergestellten Profil. Die Tests enthalten ausschließlich neu konstruierte Beispieldaten.

```sh
node --test tests/ap43-rd2-bitpanda.test.mjs
P0_CSV_ENGINES=chromium node tests/browser-p0-multi-csv.mjs --rd2-identity
```

Die Browserprobe verwendet wie die bestehende Integrations-CI eine lokal gestartete App auf `127.0.0.1:4173`. Mit `P0_CSV_ENGINES=firefox,webkit` prüft dieselbe Suite die weiteren Engines.

## Abnahmegrenze

Alle Gegenproben verwenden synthetische Daten. Die fachliche Abnahme mit Originalen, Anbieterquoten und die Kontrolle historischer Fingerabdrücke bleiben offen. Der generische Import und die flatex-Sperren bleiben unverändert.
