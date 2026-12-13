# AP43.RD.5 · Kraken-Allokationen im regulären CSV-Import

Diese Diagnose überträgt [#552](https://github.com/joke0071/foliolab-open/pull/552) auf den [Stand nach #616](https://github.com/joke0071/foliolab-open/commit/36a087ae8f0fdf8fa1b043e0b837a5108a8593f4). Sie vergleicht die native Vorschau über Picker und Drop mit dem expliziten UH05-Prüfpfad. Das [Transferlabor](ap43-rd5-kraken-transfer-lab.md) und die [Spot-Vorgängerprüfung](ap43-rd5-kraken-spot-predecessor-lab.md) untersuchen separat die Quellenreihenfolge und Mengendeckung. Die synthetischen Daten von 1999 prüfen hier nur die Vorschau. Sie erfüllen keine Stichtagsprüfung des Labors.

Der [CSV-Messvertrag](../AP43_CSV_IMPORT_RELIABILITY.md) gilt weiterhin. Die Originalabnahme bleibt offen. Die produktive RD.5 setzt die Freigabe von RD.4 voraus.

## Wo vollständige Belege zurückgehalten werden

1. Picker und Drop reichen den erkannten Ledger-Export an `planBookingFileSelection` weiter. `automaticKraken` ruft `previewKrakenImport` mit `nativeAccounting: true` auf. [Picker-Buchungsplan](../../src/shared-import.js)
2. `prepareKrakenSourcePlan` markiert `earn/autoallocation` und `earn/autoallocate` bei der hier geprüften reinen BTC-/ETH-Referenz im nativen Modus als ausgeschlossen. Die Zeilen sind in `sourceGroups.members` mit ihren exakten Salden sichtbar. Eine Referenz aus ausschließlich ausgeschlossenen Beinen fehlt in `groups` und erreicht deshalb weder die Verbuchung noch den exakten Saldenpfadtest. Enthält die Referenz daneben reguläre Buchungsbeine, hält `nativeGroupHoldReason` die Gruppe zurück. Der Filter liegt vor der Journalprüfung. Gemischte Referenzen mit USD-Allokation haben einen eigenen Prüfpfad und sind von diesem Befund ausgenommen. [Quellplan](../../src/kraken-source-plan.js) · [Journaladapter](../../src/kraken-import.js)
3. Die nächste belegte ETH-Earn-Bewegung verlangt den Saldo nach der dokumentierten Allokation. Der Entwurf steht noch auf dem vorherigen Saldo. Der Review zeigt den exakten Anschluss im Quellenregister und führt beide zurückgehaltenen Erträge auf die dokumentierte Allokation zurück. Im Kontrolllauf mit demselben bestätigten synthetischen Anfang und einem Wechsel allein von `nativeAccounting` liefert der begrenzte explizite Vorschaupfad zwei interne Transfers. Dieser Pfad verlangt genau einen vollständigen Abgang und Zugang pro Asset und null Gebühren in der Allokation. `krakenAutoallocationPairs` prüft den belegten Subtyp `autoallocation`. Die Paarprüfung akzeptiert die Schreibweise `autoallocate` für diesen Mehrbeiner nicht. [Gruppenreview](../../src/kraken-group-review.js) · [UH05-Vertrag](../UH05_KRAKEN_ALLOCATION.md)

## Exakte synthetische Hauptprobe

Die Probe verwendet die vorhandenen UH05-Referenzwerte für die vier Hauptbeine. Früher datierte synthetische Zugänge stellen deren Anfang im leeren Picker-Entwurf her. Zwei explizite ETH-Earn-Erträge prüfen den Anschluss. Zu Diagnosezwecken steht zusätzlich ein künstlicher interner `FEE`-Credit unter derselben Referenz. Die Variante ohne Credit ergibt dieselben zurückgehaltenen Erträge und dieselben Stücksalden im Picker. Das Soll verwendet exakte Dezimalwerte je Asset, Wallet und Unterklasse. [UH05-Referenzwerte](uh05-kraken-allocation-oracle.json) · [Synthetische Probe](../../tests/ap43-rd5-kraken-diagnosis.test.mjs)

| Quellbereich | Synthetischer Anfang | Netto-Allokation bei Gebühr 0 | Exakter Saldo nach Allokation | Regulärer Entwurf auf #616 |
| --- | ---: | ---: | ---: | ---: |
| BTC Spot | 0.5 | −0.125000000000000001 | 0.374999999999999999 | 0.5 |
| BTC Earn | 0.02 | +0.125000000000000001 | 0.145000000000000001 | 0.02 |
| ETH Spot | 3 | −2.5 | 0.5 | 3 |
| ETH Earn | 0.25 | +2.5 | 2.75 | 0.25 |

- ETH Earn würde aus `2.75 + 0.125 − 0.005` exakt `2.87 ETH` und anschließend aus `2.87 + 0.04 − 0.01` exakt `2.9 ETH` erreichen. Die Erträge ergeben zusammen `+0.15 ETH` netto bei `0.015 ETH` Quellengebühr. Beide bleiben im Picker als Folgebefunde offen. Die Quellenwerte erscheinen als Mengenanker. Lotursprung, Kostenbasis und EUR-Bewertung bleiben offen.
- Die zeitgleiche unabhängige SOL-Gruppe bleibt buchbar. Der Entwurf zeigt `0.5 − 0.005 = 0.495 SOL` mit exakt `0.005 SOL` Gebühr und offenem EUR-Gebührenwert. Die bestehenden RD.3-Proben bestätigen die Abgrenzung auch für dasselbe Symbol in unterschiedlichen Wallets sowie für transitive Abhängigkeiten über Handels- und Gebührenbeine. [RD.3-Proben](../../tests/ap43-rd3-booking-groups.test.mjs)
- Beim künstlichen Credit verbleibt `+0.75 FEE` mit Gebühr null als eigene Quellbewegung. Die vorhandene Handelsprobe zeigt zusätzlich `0.37 − 0.00317 = 0.36683 ETH` und den getrennten BTC-Gebührenabgang `0.00000023 BTC`. Das Weglassen des internen Credits verändert diese Beträge und ihre Buchungswirkung um null. Ein zeitlich widersprüchlicher Credit hält den Handel zurück. Die Neutralität bezieht sich auf die wirtschaftlichen Beine dieser Proben. Für weitere Credit-Rollen und Gebührenwährungen ist die Wirkung je Quellenbereich eigenständig zu belegen. [Mehrbeiniger Handel](../../tests/ap43-rd3-booking-groups.test.mjs)

## Wo Belege tatsächlich fehlen

- Fehlt das ETH-Earn-Gegenbein, scheitert die Paarprüfung auch im expliziten Quellplan. Der erste Ertrag bekommt im regulären Review eine primäre Saldolücke. Der unabhängige SOL-Bereich behält sein exaktes Netto. Eine bloße Summengleichheit über mehrere Wallets wäre als Nachweis ungeeignet.
- Bei zwei vollständigen Reihenfolgen im selben Quellbereich bleibt die zeitgleiche Gruppe offen. Ein späterer Saldo, der nur zu einem Zwischenstand passt, begründet weder die Reihenfolge noch einen Mengenanker. Der unabhängige Bereich bleibt verfügbar. [Zeitgleiche Gegenproben](../../tests/ap43-rd3-booking-groups.test.mjs)
- Die Auswahl des einzelnen späteren Saldos `2.9 ETH` liefert einen rechnerisch erforderlichen Anfang von `2.87 ETH` und eine offene Saldolücke. Entwurf und Journal enthalten null Positionen, Eröffnungen, Buchungen und Lots. Die zusammenhängenden Ertragszeilen der Hauptprobe tragen einen dokumentierten Mengenanker für ihre Quellenbeobachtung. Dieser Wert autorisiert keine rückwirkende Buchung, Eröffnung, Basis oder Bewertung.

Die Anbieterabstimmung deckt den jeweils tatsächlich ausgewiesenen Spot-Bestand ab. Weitere Spot-Bereiche und Earn benötigen eigene Endsalden und Quellketten. Für die Zuordnung konkreter Originalfälle zum reproduzierten Filter sind vollständige Referenzmitglieder, bestätigte Bereiche und exakte Anschlüsse je betroffenem Stream nötig. Maßgeblich für die Abnahme ist der exakte Saldenabgleich.

## Bedingung für den nächsten Produktkandidaten

Nach Abschluss und Freigabe von RD.4 ist der kleinste sinnvolle Kraken-Kandidat ein belegter, vollständiger Spot-/Earn-Mehrbeiner im regulären Einstieg. Für den betroffenen Exportdialekt müssen Hauptbetrag, tatsächliche Gebühr und interner Credit getrennt qualifiziert sein. Jede beteiligte Kombination aus Quellasset, Wallet und Unterklasse braucht einen belegten oder lückenlos hergeleiteten Anfang, eine eindeutige Reihenfolge und einen unabhängig abgestimmten Endsaldo zum selben UTC-Stichtag. Dann können Quellplan, Paarprüfung, exakter Saldenpfad und Journaladapter zusammen auf denselben Beinen geprüft werden. Gegenproben für fehlende Belege sowie Replay, Wiederimport, Restore und Undo gehören zur Abnahme. Quellbestand, Journal und EUR-Bewertung werden getrennt geprüft.

## Späterer Vertrag für MATIC → POL und FTM → S

Ohne gemeinsame belegte Referenz bleiben Alt- und Neuticker unverbunden. Die spätere Konfliktansicht lässt den Nutzer belegten Abgang und Zugang, Teilmengen, Verhältnis und Wirksamkeitsdatum prüfen und die angezeigte Basisübertragung ausdrücklich bestätigen. Die Verknüpfung vorhandener Beine ist atomar und berücksichtigt jede Mengenwirkung genau einmal. FIFO-Reihenfolge, Anschaffungsdaten und belegte EUR-Basis bleiben für übertragene Lots erhalten. Teilmengen lassen den Rest im Alt-Lot, unbekannte Basis bleibt `UNKNOWN`. Widerspruch und bereits verbrauchte Belege sperren die Brücke. Belege, Auswahl und Begründung bleiben am Journal nachvollziehbar. Wiederimport, Restore und Undo prüfen dieselbe Identität und Mengenwirkung. Diese Anforderung aus #552 ist ein offener Entwurf. Der Test erzeugt keine Tickerverknüpfung.

## Reproduktion

```sh
node --test tests/ap43-rd5-kraken-diagnosis.test.mjs tests/ap43-rd3-booking-groups.test.mjs tests/kraken-allocation.test.mjs tests/kraken-source-plan.test.mjs
node --test tests/ap43-rd5-kraken-transfer-lab.test.mjs tests/ap43-rd5-kraken-predecessor.test.mjs tests/kraken-chronology.test.mjs
```

Für Chromium mit den im Importworkflow verwendeten Testbibliotheken im Checkout ausführen. [Browserprüfung über den regulären Picker und Drop](../../tests/browser-p0-multi-csv.mjs)

```sh
python3 -m http.server 4173 --bind 127.0.0.1
```

Die Browserprüfung in einem zweiten Terminal starten.

```sh
P0_CSV_ENGINES=chromium node tests/browser-p0-multi-csv.mjs --rd3-groups
```

Die Diagnose prüft Vorschau und Abbruch gegen den gespeicherten IndexedDB-Datensatz und die protokollierten Schreibvorgänge. Die Browserprobe liest die vollständige und die unvollständige Allokation jeweils über Picker und Drop ein und prüft auch den isolierten späteren Saldo.
