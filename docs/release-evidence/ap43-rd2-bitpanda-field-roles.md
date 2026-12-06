# AP43.RD.2 · Bitpanda-Feldrollen bei fehlender Währung

Separat abnehmbarer erster Schritt von RD.2 auf [SW477 `2170d5b8dde90ddc7377a686915a3465720dace9`](https://github.com/joke0071/foliolab-open/commit/2170d5b8dde90ddc7377a686915a3465720dace9). Die Spezifikation und der Messvertrag stehen im [Planungsstand `f7c0e83649a7c04b574478e8a6cc9dbd776dc293`](https://github.com/joke0071/foliolab-open/blob/f7c0e83649a7c04b574478e8a6cc9dbd776dc293/docs/AP43_CSV_IMPORT_RELIABILITY.md#messvertrag-und-privates-release-gate).

## Feld- und Zeilenvertrag

| Fall | Diagnose | Buchungsschutz |
| --- | --- | --- |
| `transfer`, exakter `Asset market price` 0, `Asset market price currency` leer oder `-` | `optional-reference-currency-missing`. Die Quellzahl 0 und die fehlende Währung bleiben getrennt. Die Referenz liefert keinen Preis- oder FX-Beleg. | Die Intake-Dateisperre bleibt wirksam. Auch der direkte Providerentwurf hält die Zeile weiter zurück. Die Gegenbuchung benötigt einen eigenen Beleg. |
| Exakt positive `Fee`, `Fee asset` leer oder `-` | `positive-fee-currency-missing`. Der vollständige Dezimalwert bleibt mit fehlender Gebührenwährung beziehungsweise fehlendem Gebührenasset sichtbar. | Intake hält die Datei gesperrt. Der Providerentwurf sperrt die Gruppe auch im nativen Staking-Pfad vor der bisherigen Neutralbehandlung ohne Earn-Zuordnung. Der Entwurf erzeugt weder eine Gebühr noch eine Ersatzbewertung. |
| Vollständig belegte Nachbarzeile in derselben Datei | Eigene Quellzeile, ohne einen der beiden Feldbefunde. | Die Vorschau weist den Rückhalt durch die Dateisperre aus. Die vollständige Kontrollauswahl lässt sich im Test über den bisherigen Bestätigungspfad verarbeiten. |

Die additive `fieldFindings`-Liste am Bitpanda-Record enthält den typisierten Code, die physische Startzeile des logischen Records und die 1-basierten Positionen und Header beider Felder. `csv-intake` reicht diese Angaben beim jeweiligen Befund mit. Quellzellen und exakte Dezimalprojektion bleiben am ursprünglichen Record. Unter **Dateien und Formatdetails → Quellzeilen der gesperrten Datei** ist pro logischem Datenrecord die konkrete Feldursache oder der Rückhalt durch die Datei sichtbar. Vorspann, Kopfzeile und Leerzeilen bleiben außerhalb des Datenzeilennenners. [Record-Lexer](../../src/csv-records.js#L54) · [Bitpanda-Record](../../src/bitpanda-preview.js#L53) · [Intake](../../src/csv-intake.js#L111) · [Vorschau](../../src/shared-import-ui.js#L12)

Auf SW477 meldet der Bitpanda-Record-Parser beide Fälle als ungeklärte Währung zur Quellzahl. Die zweite Intake-Prüfung erzeugt „Betragswährung nicht bestimmbar“. Der reguläre Planer wertet diesen Befund als Dateisperre aus. Der Providerpfad prüft Parsermeldungen bei der Aktionsplanung. Der native Zweig ohne Earn-Zuordnung konnte vorher als `neutral` enden. Der Kandidat nutzt dort den typisierten Gebührenbefund vor der Verzweigung. Die Sperre für Dateien mit fehlender Referenzwährung bleibt bestehen, da die Lockerung bereits weitere Gruppen derselben Datei in den Buchungsentwurf bringen würde. [Datei-Gate](../../src/shared-import.js#L989) · [Provider-Aktionsprüfung](../../src/bitpanda-import.js#L53) · [Staking-Zweig](../../src/bitpanda-import.js#L191)

## Öffentliche synthetische Gegenproben

| Auswahl | Datenrecords | Erwartete Buchungswirkung im Test |
| --- | ---: | --- |
| Transfer mit fehlender optionaler Referenz und vollständiger Einzahlung | 2 | Null Buchungen. Die Referenz steht auf Zeile 5, die zurückgehaltene Einzahlung auf Zeile 6. Mit belegter Referenzwährung bleibt die Gegenbuchung offen und die Einzahlung ist im Kontrollentwurf einzeln buchbar. |
| Positive Gebühr ohne Währung und vollständige Einzahlung | 2 | Null Buchungen. Der separate Providerentwurf weist die Gebühr der gesperrten Gruppe zu. |
| Vollständige Einzahlung, Kauf und Verkauf | 3 | Drei Buchungen. Aus `169.625 − 112 + 43.25` folgen `100.875 EUR`. Von `4.375 ETH` bleiben nach dem Verkauf von `1.125 ETH` genau `3.25 ETH` mit `83.2 EUR` FIFO-Restbasis. Der Marktpreis stammt aus einem eigenen Feld und fließt in diese Rechnung nicht ein. |
| Widersprüchliche Zeilen zur bereits gespeicherten ID, geänderter Einzelbeleg und identische Wiederholung | 2 / 1 / 3 | Null neue Buchungen je Auswahl. Der Widerspruch bleibt offen. Alle drei vollständigen Wiederholungen sind als vorhanden erkannt. |

Die [Node-Gegenproben](../../tests/ap43-rd2-bitpanda.test.mjs) prüfen direkte und gebundene Parserzeilen, Feldpositionen, Providerentwurf und den Planer des regulären Pickers. Die [Browserprobe](../../tests/browser-p0-multi-csv.mjs) verwendet **Buchungen → CSV importieren** und Drag & Drop. Sie vergleicht die sichtbaren Zeilen, Datenbankrevision und Schreibvorgänge bei Vorschau und Abbruch. Mit der vollständigen Kontrolle prüft sie Bestätigung, Wiederimport, Backup/Restore und die importbezogene Rücknahme im ursprünglichen und im wiederhergestellten Profil. Die Tests enthalten ausschließlich neu konstruierte Beispieldaten.

```sh
node --test tests/ap43-rd2-bitpanda.test.mjs
P0_CSV_ENGINES=chromium node tests/browser-p0-multi-csv.mjs
```

Die Browserprobe verwendet wie die bestehende Integrations-CI eine lokal gestartete App auf `127.0.0.1:4173`. Mit `P0_CSV_ENGINES=firefox,webkit` prüft dieselbe Suite die weiteren Engines.

## Abnahmegrenze

RD.3–RD.11, flatex-Freigabe und generischer Mapper sind außerhalb dieses Kandidaten. Der neue Nachweis misst die logische Zeilenpartition der synthetischen Fälle und die konkreten Buchungswirkungen, getrennt von der Zahl der Diagnosemeldungen. Die öffentliche Gegenprobe liefert keine Anbieterquote und keine fachliche Releasefreigabe. Der private RD.1-Referenzstand wurde unabhängig reproduziert. Historische Fingerabdruck-Gegenprobe, tatsächlicher Gerätezustand und abschließender privater Originallauf mit Anbieter-Einzelgates bleiben getrennte Nachweise im isolierten Prüfbestand.
