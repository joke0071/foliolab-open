# AP43.RD.4 · Bitpanda-Feldrollen und Buchungsgruppen

Review-Basis ist der Branch `codex/ap43-rd3-booking-groups` von #548 am Commit `5cd931ccfa9d3dbb938b862f7c26902114b80d09`. Maßgeblich sind RD.4 und Messvertrag 4 aus dem [Arbeitsplan in #537](https://github.com/joke0071/foliolab-open/blob/f7c0e83649a7c04b574478e8a6cc9dbd776dc293/docs/AP43_CSV_IMPORT_RELIABILITY.md).

- Intake und Providerentwurf verwenden dieselben Feldbefunde mit physischer Quellzeile und Spalte. Eine Lücke in Marktpreis, Spread oder im Fiat-Referenzwert einer Kryptobewegung bleibt in den Formatdetails. Fiatbewegung und EUR-Handel benötigen ihre eigenen wirksamen Beträge. Für Trades gilt die Richtung des Fiatbeins.
- Geprüfte Käufe und Verkäufe verwenden den belegten EUR-Kontoumsatz. Positive Gebühren brauchen ein Asset und eine belegte Abgrenzung. Der reguläre Entwurf verwendet die bestehende Netto-Konvention für EUR-Handelsgebühren und führt belegte Gebühren im Assetbein separat. Positive Steuern ohne gesonderten Nettoabgleich bleiben offen.
- Explizite Swap-Beine brauchen dieselbe Transaktions-ID, dieselbe Zeit, entgegengesetzte Richtungen und getrennte Assets. Beide Mengen werden atomar mit gemeinsamer Quellenherkunft und offener Bewertung erfasst. Ein Assetabgang verbraucht seine FIFO-Lots. Das erworbene Lot erhält offene Basis. Ein belegter Mehrbetrag im Gebührenasset desselben Beins wird separat gebucht. Die Kapitalflussrechnung erkennt nur das vollständige unveränderte Paar als internen Tausch. Zeit und Referenzwert sind für sich allein kein Verknüpfungsbeleg.
- Der reguläre Entwurf kann für einen eindeutigen Spot-/Earn-Quellbereich ein eigenes Earn-Konto erzeugen. Ein interner Transfer erhält Ursprung, Datum und Basis der übertragenen Lots. Ein eigenständiger Reward folgt seinem eigenen Quellrecord. Der Zeitpunkt einer Umbuchung erzeugt keine Reward-Zuordnung.
- Formatschäden bleiben Dateibefunde. Im Review bleiben strittige Gruppen und zeitgleiche oder spätere verbundene Mengen- und FIFO-Pfade offen. Unabhängige Gruppen können nach Bestätigung übernommen werden. Gespeicherte geänderte Altbelege, fremde Buchungen, Wallet-Positionen und nachträglich entdeckte frühere Quellzeiten werden geprüft.

## Synthetische Abnahme

| Szenario | Logische CSV-Zeilen | Eindeutige Vorgänge | Neue Buchungen | Offen | Endbestände nach Replay |
| --- | ---: | ---: | ---: | ---: | --- |
| Vollständiger Satz mit einer Referenzwährungslücke | 10 | 9 | 12 | 0 | 6 unabhängig vorgegebene Sollmengen stimmen exakt |
| Gegenprobe mit unbekanntem Gebührenasset, abhängigem Reward und zwei zeitgleichen Swap-Zeilen mit unterschiedlichen IDs | 15 | 10 | 13 | 4 | Dieselben 6 Sollmengen und 1 geprüfter Teilbestand bis zur Gebührenlücke |

Die [synthetischen Vorgaben](../../tests/ap43-rd4-fixture.mjs) definieren Mengen und FIFO-Restlots vor dem Produkt-Replay. Die [Node-Proben](../../tests/ap43-rd4-bitpanda.test.mjs) prüfen außerdem isolierte Steuer- und Betragslücken, atomaren Rückhalt eines Swaps mit Fehler im Gegenbein, Gegenproben zur Chronologie, Wiederwahl und Backup/Restore. Die [Browserprobe](../../tests/browser-p0-multi-csv.mjs) verwendet den regulären Picker und Drop und prüft exakte Revisionsgleichheit bei Vorschau, Abbruch und Wiederwahl, genau eine Revision bei Übernahme sowie Undo.

## Privates Originalgate

Der Ablationsbefund von 1.231 geplanten Buchungen bleibt der Ausgangsbefund aus dem Plan. Der unabhängige Lauf auf dem Review-Head steht aus. Im Entwicklungsnachweis liegen **0 von 1 unveränderten Bitpanda-Originalexporten** und **0 historische, unabhängig belegte Endbestände** vor. Der Nenner der Asset-/Kontobereiche ist ohne das vorab fixierte private Referenzmanifest nicht bezifferbar. Für jeden belegten Fiat-, Spot- und Earn-Bereich ist am selben Stichtag ein unabhängiger Endsaldo oder ein belegter Beginn mit vollständiger Nettobewegung nötig. Wo beides fehlt, bleibt nach dem Bewegungsvergleich je Bereich eine absolute Endbestandslücke offen. Historische Gebühren-, Steuer-, Swap- und Umbuchungsbelege sowie die FIFO-Basis werden separat im privaten Prüfbestand abgeglichen.
