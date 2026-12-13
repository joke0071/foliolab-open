# AP43.RD.6 · Classic-flatex-Rollenlabor

Das Offline-Labor aus #554 ergänzt die [RD.6-Diagnose](ap43-rd6-flatex-funding-diagnosis.md) auf Basis von #619. Es ermittelt hypothetische Rollen für den Quellenvergleich. Es schreibt keine Buchungen und liefert immer `ready: false` und `writeEnabled: false`. Die [AP43-Abnahmebedingungen](../AP43_CSV_IMPORT_RELIABILITY.md) bleiben bestehen. Eine Original- oder Produktfreigabe ist damit nicht verbunden.
Die positive EUR-Gutschrift muss gemäß #604 als `order-credit-review` vorliegen. Die Laborrolle `collection` bezeichnet nur einen möglichen Einzug. Herkunft und Gegenbuchung bleiben offen, der Import bleibt gesperrt. Auch ein Aufschlag über dem Brutto bleibt eine ungeklärte Differenz. Viergliedrige Stornos haben [eine eigene Diagnose](ap43-rd6-classic-cancellation-probe.md) und erhalten hier keine Dreierrollen.

## Rolle und Beleggrenze

- Der Kandidat verwendet Classic-Depot12 und Classic-Konto10 mit nativer Depot-/Kontokennung und eigenständigen Transaktionsreferenzen. Eine eindeutige neunstellige Kauforderreferenz und dieselbe ISIN müssen auf allen drei Beinen belegt sein. Die zwei Geldbeine müssen auf demselben nativen Konto liegen. Eine im Datenpaket mehrdeutige Order oder geänderte Quellidentität bleibt offen. Identische belegte Exportvorkommen teilen sich eine Rolle und behalten ihre Zeilenverweise.
- Eine Dreiergruppe besteht aus einer positiven Stückausführung mit EUR-Kurs, einer negativen EUR-Abrechnung und einem positiven EUR-Einzug mit nativem Kauftext. Der Einzug entspricht exakt dem Betrag der Belastung. Eine Belastung unter dem exakt berechneten Brutto kommt ausschließlich bei exakter Übereinstimmung mit dem kaufmännisch gerundeten EUR-Centbetrag in Betracht. Der Halbcent rundet auf. Das ungerundete Brutto, das gerundete Brutto und die ungerundete Differenz bleiben sichtbar. Beide Geldbeine bleiben mit eigenen Vorzeichen und je null Stücken erhalten. Nur die Depotausführung liefert einen FIFO-Eingang. Gebühren, Steueraufteilung und absolute Basis bleiben offen. Ohne Beleg des Gegenkontos bleibt die Kapitalflussrolle `null`.
- Buchtag und Valuta bleiben je Bein erhalten. In jeder der beiden Datumsreihen dürfen maximal sieben Kalendertage zwischen frühestem und spätestem Bein liegen. Das Fenster begrenzt die Suche. Eine spätere Valuta erhält `later-value-date` und liefert keine rückwirkende Deckung. Auch bei früherer oder gleicher Valuta bleibt die Deckung mangels unabhängigem Saldenpfad `unproven`.
- Zweiergruppen und belegte Mehrfachfüllungen werden über das Ergebnis des vorhandenen Nettoprüfers ausgewiesen. Ihre Quellzeilen bleiben einzeln sichtbar und erhalten keine neuen Rollen aus dem Labor. Ein zusätzlicher oder widersprüchlicher Beleg hält die betreffende Kandidatengruppe offen. Steuerabgang und Thesaurierung laufen außerhalb des Labors. Ein separat belegtes Ereignisdelta trägt keine Aussage über absolute Nachherbasis oder historische Lot-Bindung.

## Reproduzierbarer Lauf

```sh
node --test tests/ap43-rd6-role-lab.test.mjs tests/ap43-rd6-flatex.test.mjs
```

Lokaler Aufruf mit synthetischen Classic-Dateien

```sh
node tools/flatex-rd6-role-lab.mjs -- "$CLASSIC_DEPOT" "$CLASSIC_KONTO"
node tools/flatex-rd6-role-lab.mjs --details -- "$CLASSIC_DEPOT" "$CLASSIC_KONTO"
```

Der erste Aufruf schreibt nur aggregierte Zähler auf stdout. `--details` zeigt zusätzlich Quellreferenzen, Stückzahlen, Beträge sowie Buchtag und Valuta für den privaten Vergleich. `sourceIndex` ist nullbasiert und folgt der Reihenfolge der Dateipfade. Der Aufruf liest die Dateien lokal und speichert keinen Bericht. Den Detailbericht im privaten Validierungskontext halten. Die Grenzen des nativen Prüfers liegen bei 2 MB je Datei, 20 Dateien und 5.000 Quellzeilen insgesamt.

Den privaten Referenzbestand für jede belegte Dreierorder anhand von Orderreferenz, ursprünglichen Zeilen und Transaktionsreferenzen gegen die drei Rollen prüfen. Pro realer Ausführung genau eine Stückwirkung kontrollieren. Abrechnung und Einzug je einmal getrennt abgleichen. `collectionRowsWithQuantityEffect` und `roleSourceCollisions` müssen null sein. Die Liste `existing-pair` mit den bereits belegten Paaren des Vergleichslaufs abgleichen und bei Mehrfachfüllungen jede tatsächliche Depotausführung einzeln zählen. Bloße Gleichheit der Summenzähler ersetzt den Zeilenvergleich nicht. Offene Quellen, fehlende Kostensplits, separate Steuerbelege und unbelegte Deckung getrennt festhalten. Die Zahl der Orders bezeichnet wirtschaftliche Gruppen, unabhängig von der Zahl ihrer Exportvorkommen.
