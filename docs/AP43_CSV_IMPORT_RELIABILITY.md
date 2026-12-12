# AP43.RD · Abnahme mehrjähriger CSV-Importe

**Die fachliche Gesamtabnahme ist offen.** Dieser Messvertrag ergänzt die [verbindliche P0-Abnahme](KONSOLIDIERTE_ROADMAP.md#verbindliche-abnahme) für fünf Anbieter und sechs Originalprofile. Er übernimmt die Prüfkriterien aus [#537](https://github.com/joke0071/foliolab-open/pull/537) auf [SW537](https://github.com/joke0071/foliolab-open/commit/491746855a742c7d576cc76314d6741e0ffb4061). Er beschreibt Sollprüfungen. Er genehmigt weder einen Originalimport noch eine Änderung an Zuordnungen, Buchungen oder Sperren.

## Referenz und Zählweise

Vor Sichtung des Produktergebnisses erstellt ein unabhängiger Prüfer aus den unveränderten Quellen ein versioniertes privates Verzeichnis. Es enthält je Vorgang Quellzeilen, Rollen und Beziehungen, Konten, Zeitpunkte, Mengen, Gebühren, Steuern, bekannte und offene Kostenbasis, Sollwirkung und Begründung. Widersprüche und fehlende Belege erhalten eine eigene Restliste mit Gegenprobe. Eine Korrektur der Referenz erfordert Begründung und Auswertung mit altem und neuem Nenner.

| Messgröße | Zählregel | Abnahme |
|---|---|---|
| Zeilendeckung | Logische Datenrecords mit genau einem dokumentierten Hauptstatus geteilt durch alle logischen Datenrecords. Wiederholungen und ausgefilterte Records bleiben enthalten. Vorspann, Kopf, Leerzeilen und Umbrüche in zitierten Feldern separat ausweisen. | 100 % je Datei und insgesamt |
| Automatikquote | A korrekt und ohne Einzelfallentscheidung verarbeitete Vorgänge von N unabhängig auflösbaren wirtschaftlichen Vorgängen. Die gemeinsame Bestätigung der Vorschau zählt nicht als Einzelfallentscheidung. Auch fachlich belegte, vom Produkt nicht unterstützte Fälle zählen zu N. | A ≥ ⌈0,95 × N⌉ für jeden der fünf Anbieter und separat für den Gesamtlauf |
| Erstimportquote | Dieselbe Rechnung unter Ausschluss bereits vorhandener Vorgänge aus Zähler und Nenner. | Zusätzlich je Anbieter und insgesamt ausweisen |

Ein Swap, eine Ausführung mit Gebühren oder eine belegte Umbuchung zählt einmal. Bei einer Sammelauszahlung bleibt jeder Bittr-Kauf eigenständig. Eine anbieterübergreifende Gruppe zählt je beteiligtem Anbieter einmal und insgesamt einmal. Deshalb die Gesamtquote direkt aus den eindeutigen Vorgängen berechnen. Bei N = 0 gilt die Quote als nicht nachgewiesen. Eine unvollständige Zuordnung der Records oder eine unbegründete Restliste verhindert die Abnahme.

Je Szenario und Anbieter Rohrecords, geparste Records, normalisierte Beine und Referenzvorgänge getrennt ausgeben. Neue und bekannte Buchungen, Ergänzungen, neutrale und rein dokumentarische Belege, Transfers, UNKNOWN, Konflikte, Primärursachen und abhängige Gruppen jeweils in ihrer eigenen Einheit zählen. Fehlende Messwerte als „nicht separat messbar“ kennzeichnen. Ein einzelner Fehler mit fünf abhängigen Gruppen bleibt als eine Ursache mit fünf Folgen sichtbar.

**Gegenproben zur Fehlergrenze.** Bei acht unabhängigen Bitpanda-Einzahlungen eine fehlende Referenzwährung zu einem Marktpreis von null mit einer positiven Gebühr ohne Währung vergleichen. Bei acht aufeinanderfolgenden Kraken-Einzahlungen einen unbekannten Typ an dritter Stelle einsetzen. Primärfehler, fünf mögliche Saldenfolgen und die Wirkung eines unabhängigen Assets getrennt erfassen. Nach Nachlieferung nur den betroffenen Pfad neu bewerten. Identische und widersprüchliche Quell-IDs, BOM, CP1252, einstellige Assets und ältere Spaltenformate getrennt prüfen.

## Unabhängige Sollwerte und Schutzgrenzen

| Anbieter | Erforderlicher Vergleich |
|---|---|
| flatex | Depot und ISIN in Stücken, Verrechnungskonto in EUR separat abstimmen. Buchtag und Valuta unterscheiden. Je belegter Kaufausführung genau ein Kauf, keine zusätzlichen Stücke aus der Finanzierung und jede Cashbewegung einmal. Teilfüllungen, Storno mit Original, Ausschüttung, Steuerlots und Fondsverkauf gegen Nettozahlung, Kosten und FIFO prüfen. |
| Bitpanda | Für X03 nach FIFO-Replay je Asset und belegtem Spot-/Earn-Konto zum selben Stichtag Mengen und Cash gegen unabhängigen Endsaldo oder belegten Anfang plus vollständige Nettobewegungen prüfen. Beide Swap-Beine, Gebührenasset, Steuern, Rewards und interne Bewegungen einzeln abgleichen. Eine geplante Buchungszahl ersetzt keinen Saldo. |
| Kraken | Für X01 je Dialekt zusammengehörige Ausführungen, Ledgerbeine und Gebührenwährung belegen. Je Wallet, Asset und Unterklasse Anfang, Bewegungen, Gebühren und letzten eindeutigen Endsaldo abstimmen. Interne Credits, Spot/Earn und Drittgebühren getrennt prüfen. Ein späterer Saldo beweist keinen fehlenden Anfang. |
| Bittr | Je Kauf Bruttomenge abzüglich Mininggebühr mit Nettozugang und Fiat-Gesamtaufwand abgleichen. Bei Sammelauszahlung die Nettosumme in Satoshi gegen den eindeutig belegten Eingang prüfen. |
| Ledger Live | Je Konto, Netz und Asset bestätigte Mengen, separate Gebühren und Nettobewegungen prüfen. Eine fehlgeschlagene Operation belegt keinen erfolgreichen Hauptbetrag. Gebühren brauchen eigene Evidenz. Dieselbe Umbuchung nicht doppelt als unabhängigen Saldennachweis verwenden. |

**flatex bleibt geschützt.** Nach [#553 und #604](release-evidence/ap43-rd6-flatex-funding-diagnosis.md) bleibt ein positiver Eingang mit bloßer Kaufreferenz offen. Weder ein passender Gegenbetrag noch eine ausgeglichene Summe über fremde Orders oder ISINs belegt Finanzierung. Unaufgeteilte Differenzen begründen keine Gebühr oder Steuer. Die davon abhängige Basis und das Ergebnis bleiben unbekannt. Vor jeder Lockerung der Paketsperre sind alle 357 von 357 wirtschaftlichen Kontrollfälle privat einzeln zu klären und zu bestehen. Auch dann erfordert eine Eingrenzung der Steuersperre eine gesonderte Entscheidung.

**Klassen getrennt bewerten.** Der [Kraken-Nachweis aus #603](release-evidence/card16-kraken-receive-fee.md) gilt nur für den qualifizierten Krypto/Krypto-Swap mit einbehaltener Empfangsgebühr. Gleiche Zeit oder ähnliche Ticker belegen weder Swap noch Migration. Ohne belegte Verbindung bleiben Alt- und Neuticker getrennt. Für Bitpanda und Ledger bei fehlendem Absolutsaldo die Nettobewegung ausweisen und den Endbestand offenlassen. Die [externen Nachweise](KONSOLIDIERTE_ROADMAP.md#5-externe-nachweise) behalten ihre jeweilige Reichweite.

**Quellenübergreifende Belege.** Für die private Bittr/Ledger-Referenz aus #537 sind dieselben 112 von 112 belegten CSV-Korrespondenzen in allen Wallet-Zuständen aus Lauf H nachzuweisen. Netzwerk, TXID, Richtung, eindeutiger bestätigter Eingang und exakte Nettomenge müssen zusammenpassen. Mehrdeutige Outputs oder Mengenabweichungen bleiben offen. Ein Beleglink allein beweist kein Wallet-Eigentum. Bei späterer Evidenz in beiden Reihenfolgen Mengen, Gebühren, Kapitalfluss und Lots nur einmal zählen.

## Laufmatrix A–J für AP43.RD

Die Buchstaben bezeichnen hier die Messläufe aus #537. Die P0-Fälle A–D der Roadmap gelten zusätzlich. Für A–I die unveränderten Bytes über [inspectCSVBytes](../src/csv-intake.js) prüfen und die Standarddokumente wie im [regulären Einstieg](../src/app.js) an [planBookingFileSelection](../src/shared-import.js) übergeben. Mit leeren Entscheidungen beginnt die Vorschau mit `{accounts:{}, transfers:{}, fiatCredits:{}}`. Das Weglassen des Review-Arguments prüft einen anderen Pfad. Den Zustand nach bestätigter Teilübernahme separat als Eingabe vergleichen.

| Lauf | Prüfung |
|---|---|
| A | Leeres Modell als reproduzierbaren Ausgangszustand festhalten. |
| B | Jedes der sechs Profile einzeln und jeden Anbieter getrennt prüfen. |
| C | flatex Depot und Konto gemeinsam prüfen, einschließlich positiver Gegenzeile und abweichender Valuta. |
| D | Bittr und Ledger gemeinsam prüfen, mit Sammelauszahlung, fehlendem Gegenbein und konkurrierenden Partnern. |
| E | Alle sechs Profile zusammen gegen die deduplizierte Referenz abstimmen. |
| F | Dateireihenfolge variieren und Teilpakete zeitlich getrennt in beiden Richtungen bestätigen. Den Verlauf ab dem frühesten betroffenen Datum vergleichen. |
| G | Vorhandene Konten, Mengen, manuelle Änderungen und geänderten Altbeleg neben einer unabhängigen Gruppe prüfen. |
| H | Leeres Modell sowie ungebundene, gültige und veraltete Wallet-Evidenz vergleichen. |
| I | Neu laden, Altbackup und verschlüsseltes Backup wiederherstellen, erneut importieren und Undo prüfen. Beim Öffnen keine automatische Reparatur. |
| J | In einem frischen lokalen Browserprofil Picker und Drop bis zu Abbruch, bestätigter Teilübernahme und Rücknahme bedienen. Bei konkurrierender Revision und geänderter Wirkung die aktualisierte Vorschau erneut bestätigen lassen. Speicherfehler dürfen keine Teiländerung hinterlassen. |

## Freigabeentscheidung

1. **Öffentlich** auf demselben Commit Unit- und Vertragsprüfungen, synthetische Mehrjahresdaten, alle 720 Dateireihenfolgen, Picker und Drop in Chromium, Firefox und WebKit sowie Offline-, Mehrtab-, Restore-, Fehler- und Undo-Fälle nachweisen. Parser- und Planerverträge wie [FLH03](FLH03_KRAKEN_LEDGER_CONTRACT.md) und [UH05](UH05_SHARED_IMPORT.md) jeweils nur in ihrer geprüften Reichweite werten. Für öffentliche Gegenproben ausschließlich die verletzte Regel übernehmen und vollständig neue Daten konstruieren. Vor Veröffentlichung Mathematik und Wiedererkennbarkeit unabhängig prüfen.
2. **Privat** erst nach gesonderter Freigabe A–J netzisoliert mit sechs unveränderten Exporten und separaten kontrollierten Modellen durchführen. Produktiv-Origin und bestehende Nutzerdatenbank bleiben unberührt. Commit, Version, Browser, Datum, Eingabefingerabdrücke, Referenzversion und Dezimalvergleich bleiben beim Betreiber. Öffentlich genügen Prüfstand, Umfang und Ergebnis ohne Originalwerte oder Identifikatoren.
3. **Nulltoleranz** gilt unabhängig von der Quote für falsche Automatiken, verlorene Records, Dubletten, unbelegte Links, erfundene Eröffnungen, Kosten oder Kurse, unzulässige Bewegungen und Abweichungen belegbarer Salden. Ein lokaler Fehler darf keine unabhängige Gruppe sperren. Wiederimport, Restore und Rücknahme müssen die jeweils erwarteten Identitäten, Belegsperren, Gebühren, Steuern und Lots erhalten.
4. **Entscheidung** je Anbieter und insgesamt dokumentieren. Quellbestände, Journal, FIFO mit exakten Restlots und Anschaffungsreihenfolge sowie EUR-Bewertungsabdeckung getrennt ausweisen. Fehlende Kurse oder Basis bleiben sichtbar unbekannt. Eine nachgewiesene Verletzung bedeutet „nicht bestanden“. Fehlende Läufe oder unzureichende Belege bleiben „offen“. Erst technische CI, privater Vergleich und sämtliche Einzel- und Gesamtbedingungen zusammen tragen die fachliche Abnahme.
