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

Der Ablationsbefund von 1.231 geplanten Buchungen bleibt der Ausgangsbefund aus dem Plan. Die Originalabnahme für den neuen Kandidaten steht aus. Der Entwicklungsnachweis verwendet ausschließlich synthetische Eingaben. Für jeden belegten Fiat-, Spot- und Earn-Bereich ist am selben Stichtag ein unabhängiger Endsaldo oder ein belegter Beginn mit vollständiger Nettobewegung nötig. Wo beides fehlt, bleibt nach dem Bewegungsvergleich je Bereich eine absolute Endbestandslücke offen. Historische Gebühren-, Steuer-, Swap- und Umbuchungsbelege sowie die FIFO-Basis werden separat im privaten Prüfbestand abgeglichen.

## Gegenprüfung des eingefrorenen Review-Heads

Die synthetischen Vergleichsproben wurden zuerst auf `b20c051cdffa9ac6be22abdf7a0354595b45c29b` ausgeführt. Der Commit bleibt die Referenz des ursprünglichen privaten Prüflaufs.

| Befund | Vergleich am Basisstand und korrigiertes Verhalten |
| --- | --- |
| EUR- und USD-Ziele nebeneinander | Der EUR-Kauf war im regulären Review gesperrt. Jetzt wird ein eindeutiges EUR-Ziel verwendet. Ein alleiniges USD-Ziel bleibt gesperrt, zwei geeignete EUR-Ziele brauchen eine Wahl. Die USD-Position bleibt unverändert. |
| Fiat-Referenzwert `N/A` | Die Fiat-Gutschrift war im Picker und Providerentwurf gesperrt. Jetzt bleibt der Formatbefund sichtbar, während 250,625 EUR exakt gebucht werden. Der gleiche Wert in der wirksamen Kryptomenge bleibt gesperrt. |
| Platzhalter in der Abhängigkeitsprüfung | Leer und `-` sind verschiedene Schlüssel. Nur derselbe ungültige Schlüssel konnte im Basisstand die künstliche Kante bilden. Im isolierten Vergleich änderte das den unabhängigen Buchungsausgang nicht. Die Prüfung verwirft Platzhalterschlüssel und erhält die Kante für ein tatsächlich bezeichnetes Drittasset. |
| Vorhandenes Earn-Konto | Ein Konto mit Anzeigename Earn wurde doppelt angelegt. Beim umbenannten Gegenfall hielt die mehrdeutige Vorauswahl die Umbuchung zurück. Die ausdrückliche Wahl eines kompatiblen getrennten Kontos wird mit der Buchung gespeichert und über Wiederwahl, Umbenennung und Restore wiedererkannt. Die Probe erhält Menge, Anschaffungsdatum und EUR-Basis beider Restlots. |
| Anfangsbestand | Zwei belegte gleichdatierte Schlussgrenzen zählen jetzt separat als enthalten. Ein später datierter Saldo begründet im vorhandenen Modell keine Aufnahme eines bestimmten früheren Vorgangs. Widersprüchliche oder undatierte Grenzen bleiben offen. |

### Synthetische Gegenproben zur Sperrkaskade

| Probe | Basisstand | Korrigierter Review |
| --- | --- | --- |
| Ungeklärte Fiat-Gebühr, späterer belegter Zufluss, Kauf mit ungeklärter Deckung, unabhängiger nativer Zugang | 1 von 2 unabhängig belegten Zuflüssen | 2 von 2 Zuflüssen als Teilbewegung. Gebühr und davon abhängiger Kauf bleiben offen. Der EUR-Teilbestand beträgt 95, der native Zugang 0,5 BNB. |
| Nativer Transfer ohne belegte Gegenrolle, nachfolgender Verkauf, unabhängiger Zufluss | 1 von 1 unabhängig belegten Zuflüssen | Der unabhängige Zufluss bleibt buchbar. Der Verkauf wird als Abhängigkeit vom ungeklärten Transfer ausgewiesen. |
| Gebündelter Export aus Earn-Perspektive mit Kauf, Stake, Unstake, identischer Wiederholung derselben Unstake-Quellzeile und getrenntem Reward | 3 von 5 eindeutig belegten wirtschaftlichen Vorgängen | 5 von 5 Vorgängen. Stake und Unstake bewegen vorhandene Lots in wirtschaftlicher Richtung aus dem Transaktionstyp. Die identische Wiederholung wirkt einmal. Spot und Earn halten 0,75 bzw. 0,25 ETH mit EUR-Basis 75 bzw. 25. |

Ein belegter Zufluss beansprucht weder vorhandenes Guthaben noch vorhandene Lots. Ein offener Abgang, eine ungeklärte Nettobewegung oder eine unbekannte Kontorolle bleibt eine Sperrursache für den Verbrauch von Bestand oder Guthaben im selben Mengenpfad innerhalb der Auswahl. Primärbefunde, weitere direkte Befunde auf einem bereits gesperrten Pfad und Folgebefunde sind getrennt auswertbar. Bereits vorhandene, im Eröffnungsbestand enthaltene und explizit mengen- und kostenneutrale Vorgänge erscheinen getrennt von offenen Fällen. Ein optionales Referenzfeld zählt nicht als Vorgang.

[Bitpanda Earn](https://support.bitpanda.com/hc/en-us/articles/4824180360092-Bitpanda-Earn) beschreibt automatisch erneut gestakte Erträge. [Passive Earn](https://support.bitpanda.com/hc/en-us/articles/24873644625820-Bitpanda-Passive-Earn) beschreibt Erträge auf frei gehaltene Assets. Bei einem belegten getrennten Spot-/Earn-Bereich benötigt ein generischer Reward daher einen Beleg für sein Ziel. Aus dem allgemeinen Produktverhalten folgt keine pauschale Zuordnung aller historischen Reward-Zeilen.

Für die private Wiederprüfung werden pro Bereich die belegte Kontorolle der Rewards, stabile Unstake-Identität bei abweichenden Quellzeilen, belastete Währung und tatsächlicher Brutto-/Netto-Cashabzug sowie bei Rebalancings die vollständigen zusammengehörigen Beine benötigt. Die Freigabe erfordert den unabhängigen Stichtagsabgleich. Dauerhaft unvollständige Bestandsdeckung über getrennte Dateiauswahlen und der Nachweis älterer Vorgänge aus einem späteren Eröffnungssaldo benötigen eine gesonderte Modellprüfung.

### Zielbeleg für Krypto-Zugänge

Eine weitere Probe am Folgecommit `a34a0993a2dedd03dc1a7f5d6a1fff48f79786a4` zeigt einen Zugang von 0,5 ETH, der trotz einer belegten Spot-/Earn-Aufteilung im Spot-Konto landete. Der korrigierte Review hält diesen Zugang zurück. Die Gegenproben prüfen eine im selben Export sichtbare Aufteilung, eine aus früheren importierten Umbuchungen gespeicherte Aufteilung, mehrere bestehende Konten und einen früher ohne Zielbeleg automatisch zugeordneten Zugang. Diese Fälle bleiben beim erneuten Lesen offen und ändern gespeicherte Buchungen nicht. Ein bestätigtes Ziel braucht einen individuellen Quell- oder Anbieterbeleg, der den Zielbereich scheidet. Die Auswahl eines Kontos für Käufe oder ein gemeinsames Kürzel reicht dafür nicht.

### Entwurf für chronologische Nachholung

Die [Referenzprobe](../../tests/ap43-rd4-audit.test.mjs) beginnt mit drei bereits gespeicherten Vorgängen. Sie belegt 220,625 EUR und ein Restlot von 0,5 ETH mit Basis 40 EUR. Ein früher belegter Zufluss über 100 EUR und der dazu passende Kauf bleiben wegen der später gespeicherten Quellzeiten offen. Der Picker-/Drop-Gegenfall belegt unveränderten Speicher und unveränderte Revision. Ein Zufluss in einem unabhängigen Bereich ist weiterhin möglich.

Ein von einem leeren Modell aus chronologisch geordneter Lauf mit allen fünf Belegen liefert ebenfalls 220,625 EUR, aber 1,5 ETH mit zwei Restlots. Das ältere Restlot beträgt 0,5 ETH mit Basis 50 EUR. Das jüngere Lot beträgt 1 ETH mit Basis 80 EUR. Der bereits vorhandene Verkauf hat damit eine andere FIFO-Wirkung. Seine Quell-ID und sein Quell-Payload stimmen in beiden Läufen überein. Eine manuelle Gutschrift im betroffenen Bereich bleibt in der blockierten Nachholprobe unverändert.

Die kleinste sichere Nachholung erfordert folgenden abgegrenzten Entwurf für einen belegten Quellbereich.

1. Den Ausgangszustand samt Speicherrevision, belegtem Eröffnungspunkt, Berichtszeitraum und unveränderten Quellbelegen einfrieren. Betroffene Positionen und verknüpfte Cash-, Gebühren-, Transfer- und FIFO-Beine bis zum letzten Folgeereignis erfassen. Unbekannte Grenzen, konkurrierende Reihenfolgen und fehlende Beine zurückhalten.
2. Ausschließlich unveränderte, vollständig belegte Bitpanda-Buchungen dieses Bereichs chronologisch in einer abgetrennten Kopie erneut aus den gespeicherten Aktionen und den neuen Belegen ableiten. Für gleichzeitige Mehrbeiner die belegte Reihenfolge erhalten. Identitäten, Bindungen, Löschsperren, ursprüngliche Quell-Payloads und vorhandene numerische FX-Werte bewahren. Manuelle Buchungen sowie Quellen mit Überschneidungen außerhalb des nachweisbaren Bereichs bilden eine Schutzgrenze. Einen unbekannten Deckungsbeitrag aus einer späteren Zahlung nicht vorziehen.
3. Vor der Übernahme exakte Mengen, Cash, Gebühren, FIFO-Lots und realisierte Ergebnisse vor und nach dem Replay anzeigen. Dieselbe bestätigte Vorschau mit einem einzigen revisionsgebundenen Schreibvorgang übernehmen und den vorherigen Zustand als Undo sichern. Bei neuer Revision eine neue Vorschau verlangen. Vor Freigabe Quota, Abbruch, Wiederimport, Altbackup, Restore und gezielte Rücknahme einschließlich abhängiger Folge-Lots prüfen.

Der bestehende Replay-Kern und der revisionsgebundene Writer sind wiederverwendbar. Das Umordnen gespeicherter Buchungen und die Änderungen ihrer Folge-Lots sind Kompatibilitätsumfang aus RD.10. Die Nachholsperre bleibt deshalb im RD.4-Kandidaten aktiv. Die Referenzprobe liefert die Sollrechnung für einen getrennten Architekturturn.
