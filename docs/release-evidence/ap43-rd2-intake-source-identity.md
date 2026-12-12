# AP43.RD.2 · Quellidentität beim CSV-Import

Synthetische Gegenproben zum [Messvertrag](../AP43_CSV_IMPORT_RELIABILITY.md) auf Basis von [#608](https://github.com/joke0071/foliolab-open/commit/3eb2a48f0817a0cfc86f83f46244c3f962e22497). Der [Buchungsplan](../../tests/ap43-rd2-intake-identity.test.mjs) und der [Buchungsdialog](../../tests/browser-p0-multi-csv.mjs) nutzen dieselben [Testdaten](../../tests/ap43-rd2-identity-fixture.mjs).

| Probe | Erwartete Wirkung |
| --- | --- |
| Kraken mit BOM und einstelliger Assetkennung S | 0.135792468013579246 S Eingang abzüglich 0.000000000000000003 S Gebühr ergeben 0.135792468013579243 S. Eine umbenannte Wiederholung ändert nichts. |
| Eine Ledger-ID in zwei widersprüchlichen Referenzen | Beide Gruppen bleiben in beiden Dateireihenfolgen offen, einschließlich des weiteren Beins in der zweiten Gruppe. Nur die unabhängigen 0.75 ETH sind übernehmbar. |
| Geänderte Referenz nach Backup und Restore | Auf der Basis entstanden zwei zusätzliche Kraken-Buchungen. Jetzt bleibt die Zeile 2 offen. Nur die unabhängige Bitpanda-Gutschrift von 37 EUR mit gleichem ID-Text ist übernehmbar. Kraken-Buchungen und bestehende Quelllinks bleiben unverändert. |
| Interner FEE-Beleg | Eine wiederholte EUR/USD-Gruppe weist einmal 0.025 FEE nach. Beansprucht ein Spot/Earn-Bein dieselbe Ledger-ID, bleiben beide Gruppen offen. |
| Bittr mit einer Leerzeile | Zeilen 2 und 4 ergeben einen Kaufbeleg mit 0.00246611 BTC netto. Zeile 4 bleibt als Wiederholung sichtbar. Kauf und Auslieferung wirken je einmal. |
| Picker, Drop und Abbruch | Die Übernahme erhöht die Revision einmal. Abgebrochene Vorschauen bewahren die IndexedDB-Einträge einschließlich Undo und lösen keine weiteren Schreibvorgänge aus. |

Der [bestehende Identitätsvertrag](../../tests/p0-import-identity.test.mjs) trennt Quellbereiche. Bei älteren Backups ohne AP03-Links greift der Vergleich über erhaltene Kraken-Journalbelege im zugeordneten Konto. Fehlen beide Nachweise, lässt sich eine historische Ledger-ID über geänderte Referenzen hinweg nicht belegen. Es gibt keine nachträgliche Zuordnung und keine Änderung am Backupformat. Die fachliche Abnahme mit Originaldaten bleibt offen.
