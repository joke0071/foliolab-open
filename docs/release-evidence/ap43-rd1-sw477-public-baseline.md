# AP43.RD.1 · Öffentlicher Ausgangspunkt für SW477

| Stand | Öffentlicher Beleg |
| --- | --- |
| Vergleichsbasis SW473, Paketversion 1.3.3 | [`f89ccd4dd42363f98739fe41b147fa9c062f8fbf`](https://github.com/joke0071/foliolab-open/commit/f89ccd4dd42363f98739fe41b147fa9c062f8fbf), [Release-Abnahme 47488841651](https://github.com/joke0071/foliolab-open/actions/runs/47488841651) |
| Entwicklungsbasis SW477, Paketversion 1.3.3 | [`2170d5b8dde90ddc7377a686915a3465720dace9`](https://github.com/joke0071/foliolab-open/commit/2170d5b8dde90ddc7377a686915a3465720dace9), [Release-Abnahme 47575210743](https://github.com/joke0071/foliolab-open/actions/runs/47575210743) |
| RD.1-Abnahme und Messvertrag | [Planungsstand `f7c0e83649a7c04b574478e8a6cc9dbd776dc293`](https://github.com/joke0071/foliolab-open/blob/f7c0e83649a7c04b574478e8a6cc9dbd776dc293/docs/AP43_CSV_IMPORT_RELIABILITY.md#messvertrag-und-privates-release-gate) |

Die Node-Suite lief mit Node 24.22.3 auf beiden Ausgangsständen durch. SW473 bestand 1.726 Tests und SW477 1.785. Der Release-Workflow an SW477 enthält die Browserabnahme in Chromium, Firefox und WebKit.

## Synthetische Gegenproben

Mit Node ab Version 20 kann dasselbe [Diagnoseskript](../../tests/diagnose-ap43-rd1.mjs) beide unveränderten Checkouts untersuchen. Es erzeugt die Eingaben mit öffentlichen Fixtures und ruft mit `inspectCSVBytes` und `planBookingFileSelection(model, documents, {accounts: {}, transfers: {}})` den Planer des regulären Pickers auf. Die Ergebnisse sind JSON-Zeilen. Der Checkout als Positionsargument erlaubt den Vergleich ohne Änderungen am untersuchten Commit.

```sh
node tests/diagnose-ap43-rd1.mjs /path/to/sw473-checkout > /tmp/ap43-sw473-public.jsonl
node tests/diagnose-ap43-rd1.mjs /path/to/sw477-checkout > /tmp/ap43-sw477-public.jsonl
diff -u /tmp/ap43-sw473-public.jsonl /tmp/ap43-sw477-public.jsonl
```

Die Ausgaben waren an beiden Basiscommits identisch. Jede Zahl in der Tabelle bezeichnet eine eigene Einheit.

| Synthetischer Fall | Geparste Zeilen | Neue Buchungen | Findings | Beobachtung |
| --- | ---: | ---: | ---: | --- |
| Bitpanda, acht vollständige EUR-Einzahlungen | 8 | 8 | 0 | Acht fachlich unabhängige Einzahlungen. |
| Bitpanda, Referenzwährung beim Marktpreis null einmal leer | 8 | 0 | 1 | Dieselben acht Einzahlungen. Die fehlende Referenzwährung löst die Dateisperre aus. |
| Kraken, acht aufeinanderfolgende Einzahlungen | 8 | 8 | 0 | Acht Referenzen, vollständige Saldenfolge. |
| Kraken, dritter Typ unbekannt | 8 | 2 | 6 | Ein Typbefund und fünf abhängige Saldenbefunde. |
| flatex, Ausführung plus Abrechnung und Vortagseinzahlung | 3 | 3 | 0 | Ein Nettopaar. In der Fixture ergeben zwei Stück zu je 10 einen Bruttowert von 20 bei einer Abrechnung von 21. |
| flatex, zusätzlich positiver Zahlungseingang derselben Order | 4 | 0 | 1 | Beide Order-Kontozeilen gelten als `order-buy`. Kein Nettopaar. Der Picker-Planer meldet einen Widerspruch zur Order-Richtung. |
| Kraken, öffentliches USD-Beispiel | 4 | 4 | 0 | Zwei neue Journale mit EUR-UNKNOWN, getrennt von Findings. |
| Alle sechs Profile gemeinsam | 13 | 17 | 0 | Zwei verknüpfte Transfers. Flatex Konto/Depot 2/1, Kraken 4, Bitpanda 1, Bittr 2 und Ledger Live 3 geparste Zeilen. |

Bei den Bitpanda- und Kraken-Paaren sind die acht Einzahlungen beziehungsweise acht Quellreferenzen aus der Fixture vorgegeben. Bei flatex sind die negative Kontoabrechnung, die positive Geldbewegung und die Depotausführung durch die Eingangskonstruktion unterscheidbar. Die zusammengesetzte Vorschauzahl „offen“ enthält Entscheidungen, Transfervorschläge und sichtbare Findings. Sie misst weder Quellzeilen noch betroffene wirtschaftliche Vorgänge. EUR-UNKNOWN hier zählt neue Journale mit entsprechendem Posting.

## Regulärer Browser-Einstieg

Die vorhandene [Browserprobe](../../tests/browser-p0-multi-csv.mjs) startet über **Buchungen → CSV importieren** im lokalen, isolierten Browserprofil. Sie verwendet den Mehrfach-Dateipicker und Drag & Drop. Zu den geprüften Wirkungen gehören Salden, Gebühren, FIFO-Lots, verknüpfte Transfers, Vorschau ohne Schreibvorgang, Teilübernahme, atomare Speicherung, Wiederimport, Wiederherstellung und Rücknahme. Die 720 synthetischen Auswahlreihenfolgen laufen separat in der [Node-Suite](../../tests/p0-native-journal.test.mjs).

Für Chromium im Stamm des getesteten Checkouts die für den Workflow verwendete Playwright-Version installieren und in einem Terminal die App lokal starten.

```sh
npm install --no-save --package-lock=false playwright@1.56.1 axe-core@4.10.3
npx playwright install chromium --only-shell
python3 -m http.server 4173 --bind 127.0.0.1
```

In einem zweiten Terminal aus demselben Checkout ausführen.

```sh
P0_CSV_BASE=http://127.0.0.1:4173/ P0_CSV_ENGINES=chromium node tests/browser-p0-multi-csv.mjs
```

## Offener privater Abnahmebeleg

Der private A–J-Vergleich erfordert den vorhandenen SW473-Lauf, seine sechs unveränderten Quellen und die unabhängige Referenz im freigegebenen privaten Prüfbestand. Dort die Byte-Fingerabdrücke prüfen und vor dem SW477-Ergebnis die Referenzrevision festhalten. Je Lauf Basis, Browser, Zustand und Umfang erfassen. Synthetische Wallet-Kontrollzustände und der bestätigte Gerätestand sind eigenständige Nachweise.

| Messgröße | Privater Nachweis nach Messvertrag |
| --- | --- |
| Quellzeilen | Je Profil logische Records vollständig partitionieren. Vorspann, Kopf, Leerzeilen und physische Folgezeilen getrennt führen. Geparste Zeilen sowie normalisierte Beine separat zählen. |
| Referenzvorgänge | Je Anbieter die unabhängig auflösbaren Vorgänge einschließlich fachlich belegter, derzeit ununterstützter Fälle erfassen. Providerübergreifende Gruppen gesamt deduplizieren. Erstimportquote und Automatikquote je Anbieter und gesamt getrennt ausweisen. Mindestzahl `ceil(0,95 × N)`. |
| Ursachen und Reichweite | Ein Hauptstatus je logischem Record, ein Primärstatus je Referenzvorgang. Hauptursachen und betroffene Folgegruppen getrennt ausweisen. Neue Buchungen, bekannte Belege, neutrale Vorgänge, Ergänzungen und verknüpfte Transfers separat erfassen. |
| flatex Konto und Depot | EUR-Kontobewegungen getrennt von Depotstücken je ISIN, Orderrollen, Gebühren und Steuern. Anfang, Endsaldo und Einstand nur mit belastbarem Beleg. |
| Kraken | Anfang, Netto inklusive Gebühren und Endsaldo pro belegtem Wallet, Asset und Subklasse. |
| Bitpanda | Je belegtem Spot-/Earn-Konto und Asset Bestand zum gleichen Stichtag oder, ohne Endbestandsbeleg, Nettobewegung samt offener Bestandslücke. |
| Bittr | Je Kauf Fiat-Gesamtaufwand sowie Bruttomenge, Mininggebühr und Nettomenge. Die Kaufidentität bleibt auch bei Sammelauszahlung erhalten. |
| Ledger Live | Bestätigte Netto-Mengenbewegung, separat belegte Gebühr und absoluter Wallet-Bestand bei eigener Deckung. Einen gemeinsamen Transferbeleg nur einmal für den jeweiligen Nachweis verwenden. |
| FIFO und EUR | Journalintegrität, exakte Restlots und Anschaffungsbasis, EUR-Bewertungsabdeckung und UNKNOWN separat führen. Nicht separat instrumentierte Werte entsprechend kennzeichnen. |

Für A–I den privaten Planerlauf mit unveränderten Bytes und Review-Argument wiederholen. Für J beide ursprünglichen und verbleibenden Wirkungen nach Teilübernahme sowie die Rücknahme im regulären lokalen Dialog mit Revisionsvergleich prüfen. A–J und Anbieter-Einzelgates bleiben bis zum belegten Originallauf offen. FLH03, UH05 und die dokumentierten Freigaben SW461/#518 und SW462/#519 gelten in ihrem jeweiligen Umfang. X01 (Kraken-Originalfall mit Ausführung, Ledger und Gebührenwährung) und X03 (Bitpanda-Abgleich gegen unabhängig belegte Mengen und Cashsaldo) bleiben eigene Fachgates. [Roadmap und Altgates](../KONSOLIDIERTE_ROADMAP.md#4-aktiver-folgeumfang)
