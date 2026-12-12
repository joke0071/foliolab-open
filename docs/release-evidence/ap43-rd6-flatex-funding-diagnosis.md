# AP43.RD.6 · Classic-flatex: Kauf und Sparplanfinanzierung

Maßgeblich ist [der Planstand aus #537 an `f7c0e83649a7c04b574478e8a6cc9dbd776dc293`](https://github.com/joke0071/foliolab-open/blob/f7c0e83649a7c04b574478e8a6cc9dbd776dc293/docs/AP43_CSV_IMPORT_RELIABILITY.md). Die Diagnosezweigbasis ist [Main SW477 `2170d5b8dde90ddc7377a686915a3465720dace9`](https://github.com/joke0071/foliolab-open/commit/2170d5b8dde90ddc7377a686915a3465720dace9). Der Zusatzlauf verwendet [#548 SW481 `5cd931ccfa9d3dbb938b862f7c26902114b80d09`](https://github.com/joke0071/foliolab-open/commit/5cd931ccfa9d3dbb938b862f7c26902114b80d09). #548 erweitert die gemeinsame Planer-/Vorschau-Schnittstelle um Kraken-Buchungsgruppen. Die vier flatex-Module für Parser, Orderlinks, Nettoprüfung und Journal sind auf beiden Ständen identisch. Der flatex-Befund ist über beide Vorschauverträge reproduzierbar. #552 ist eine eigenständige Kraken-Diagnose.

## Lokal reproduzieren

```sh
node --test tests/ap43-rd6-flatex.test.mjs
```

Der Planertest braucht nur Node und läuft mit vollständig erfundenen Classic-Depot12- und Konto10-Belegen. Für den regulären Browserpicker und Drop den lokalen Server mit `python3 -m http.server 4173 --bind 127.0.0.1` starten. In einem zweiten Terminal ausführen:

```sh
npm install --no-save --package-lock=false playwright@1.56.1 axe-core@4.10.3
npx playwright install chromium --only-shell
P0_CSV_ENGINES=chromium node tests/browser-p0-multi-csv.mjs --ap43-rd6
```

Mit `P0_CSV_CHROMIUM` lässt sich eine vorhandene Chromium-Installation angeben. Der Browserlauf prüft dieselbe Vorschau über den Tastaturpicker und Drag-and-drop. Vor der Auswahl, in der offenen Vorschau und nach `Escape` vergleicht er das gespeicherte Modell, die Revision, den Undo-Zustand und die IndexedDB-Schreibaufrufe. Der bestehende Integrationsworkflow führt die Planertests und den Browserfall über seinen regulären Testaufruf aus.

## SW537 · Rollen und Kosten im Classic-Journal

Der reguläre Import unterscheidet im Classic-Konto die positive EUR-Gutschrift mit bloßer Kaufreferenz von der negativen Abrechnung. Die Gutschrift bleibt mit Bankreferenz, Ordertext, Buchtag und Valuta zur Prüfung offen. Auch mit passendem Gegenbetrag gibt es keine Teilfreigabe, Finanzierungsannahme oder Rückdatierung.

Bei einem eindeutig verbundenen Einzelkauf oder Verkauf bleiben beide Belege verknüpft. Die nach Abgleich von Bruttoausführung und Nettobetrag verbleibende Differenz steht als mengenloser Rest im Verrechnungskonto. Gebühr, Steuer und davon abhängige Kostenbasis oder Ergebnis bleiben unbekannt. Die synthetische Kontrolle startet mit 90 EUR. Nach dem Kauf über 19 EUR und dem Kontobeleg über −19,75 EUR verbleiben 70,25 EUR. Eine eigenständig belegte Depotgebühr über weitere 0,75 EUR führt zu 69,50 EUR und genau einem Gebührenposting. Das Entfernen des Kontobelegs löst die Zuordnung samt Differenz wieder auf. Bestehende Buchungen werden nicht nachträglich umgeschrieben.

Die folgenden Befunde beschreiben den Ausgangsstand von #553. Der private Nachweis für 357/357 Fälle, die Herkunft der Gutschriften und die Freigabe der Steuersperre bleiben offen.

## Reproduzierter Codebefund vor SW537

1. Der [Classic-Parser](../../src/flatex-native.js) bewahrt Buchtag, Valuta, Geldzeichen und getrennte Quellidentitäten. Der Fallback `order && kind === 'unclassified'` macht aus `Kauf <ISIN> <neunstellige Referenz>` auch bei positivem Kontobetrag `order-buy`. Die Depotfüllung, die negative Abrechnung und der separate positive Zahlungseingang tragen dadurch dieselbe Quellklassifikation. Im Repro entstehen daraus keine Doppelbuchungen im Journal, weil die folgende Sperre greift.
2. Der [Orderabgleich](../../src/flatex-settlements.js) prüft für Käufe negative Kontobeträge. Die [Nettoprüfung](../../src/flatex-net-settlement.js) erhält für die Dreiergruppe keinen Abrechnungspartner, obwohl der negative Originalbeleg vorhanden ist. `inspectFlatexFundingGroups` setzt ein gültiges 1:1-Paar voraus und liefert in diesem Fall ebenfalls keinen Vorschlag.
3. Der [reguläre Planer](../../src/shared-import.js) schickt die neunstellige Classic-Order an `previewFlatexJournalImport`. [`orderFacts`](../../src/flatex-journal-import.js) wirft bei der positiven Kontozeile wegen der Geldrichtung. `planBookingFileSelection` verwirft den flatex-Entwurf. Picker und Drop zeigen null neue Buchungen und einen offenen Paketbefund. Der Einzelkauf ohne diese Zeile und der Vergleich mit ausdrücklich als Einzahlung belegter Zeile zeigen, an welcher Klassifikation das Verhalten hängt.
4. Die Tagessperre für steuerliche Depotlots ist getrennt reproduzierbar. Mengen mit gleichem Depot, ISIN und Valuta, aber verschiedenem Buchtag fallen in verschiedene Töpfe und blockieren das Paket, selbst wenn der Orderabgleich ein 1:1-Paar findet. Der Test erwartet die Sperre. Der Classic-Einzelabgleich behandelt außerdem eine unspezifizierte Brutto-Netto-Differenz heute als Gebühr mit Steuer null und markiert die Kosten als geprüft. Die Tests dokumentieren diese Annahme als Ist-Verhalten. Die Aufteilung erfordert eigene Belege.

## Synthetische Gegenproben

| Kontrolle | Erwartung am geprüften Stand |
|---|---|
| Einzelorder mit Depotausführung, negativer Abrechnung und positivem Zugang im Kauftext | Zwei unabhängige Kontobelege teilen dieselbe Order und dasselbe Verrechnungskonto. Der Zugang hat einen eigenen Buchtag bei gleicher Valuta. Das Paket bleibt zurückgehalten, Depot, Cash und FIFO bleiben auf dem Ausgangsstand. |
| Zugang mit späterer Valuta | Der positive Betrag hat dieselbe Höhe wie die frühere Abrechnung. Der Planer hält das Paket zurück. Die späteren Daten bleiben am Zugang erhalten und liefern keinen Nachweis früherer Deckung. |
| Gleicher Betrag bei fremder Order oder fremder ISIN | Die fremde Order bleibt im Belegabgleich getrennt. Die fremde ISIN unter derselben Order erzeugt einen Konflikt. Ein Aggregat von null ergibt in keinem Fall eine Freigabe. |
| Vergleich mit explizit belegter Einzahlung | Eine neue Depotausführung von `2.375` Stücken und ein neues Lot mit Kostenbasis `19`. Abrechnung `−19` und Zugang `+19` erscheinen je einmal als getrennte Journal-Cashbeine. Der End-Cashbestand beträgt `90`. Die Testeinzahlung ist ausdrücklich als extern beschrieben. |
| Mehrfachfüllung | Ohne Zugang ergeben zwei belegte Fills `0.75` und `1.625` Stücke und eine Cashbelastung `−26.25`. Kosten der neuen Lots bleiben im Classic-Pfad offen. Mit dem positiv fehlklassifizierten Zugang bleibt das Paket zurückgehalten. |
| Storno mit Original, mit und ohne positiven Kauftext | Der Belegabgleich markiert das Storno. Der reguläre Planer veröffentlicht weder Original noch Gegenbuchung aus der Auswahl. Im kombinierten Fall kann der Vorzeichenfehler den Stornobefund im Picker verdecken. |
| Unabhängige Thesaurierung mit gesondertem Cash-Steuerabgang | Die betroffene ISIN und ihre Quellbelege sind von der Kauforder getrennt. Der isolierte Steuerabgang ergibt genau ein Cash- und ein Steuerposting. Der zusätzliche offene Depotlot-Rest hält das Paket zurück, obwohl das Kaufpaar erkennbar bleibt. Der Steuerabgang ist kein Beleg für Stückneutralität. |
| Ausschüttung, Steuer, Gebühr, Umbuchungen und Fondsverkauf | Gleichdatige neutrale Depotlots ändern keine Stücke. Der separate Steuerabgang `−0.125` und die Gebühr `−0.37500001` erscheinen je einmal. Ausschüttung sowie sonstige Zu- und Abgänge bleiben eigene Cashbeine. Der Verkauf verbraucht die ältesten `1.25` Stücke und `0.25` aus dem jüngeren Lot. Das verbleibende Lot hat `2.125` Stücke und Kostenbasis `17`, das realisierte Ergebnis ist `6`, der Cashbestand `92.24999999`. Restore erhält die Buchungsbeine und der identische Wiederimport erzeugt null Buchungen. |

### Vertragsnachtrag zur Thesaurierung

1. Enthält das Classic-CSV nur einen Teil der positiven Wiederbuchungen, bleibt die betroffene Auswahl am heutigen Paket-Gate zurückgehalten. Die Thesaurierungszeilen erzeugen null Käufe und Verkäufe.
2. Eine vollständige, separat bestätigte Eins-zu-eins-Paarung mit je exakt gegenläufigen Stückzahlen belegt die Stückneutralität des Ereignisses im betreffenden Depot und Wertpapier. Die Gegenprobe reicht dem bestehenden Planer dafür eine vollständige synthetische CSV-Projektion. Ein unabhängiger Nachher-Saldo und historische Anschaffungsdaten oder Einstandswerte je Lot benötigen eigene Belege.
3. Offene historische Bindung auf die betroffenen Depotlots des Ereignisses und davon abhängige FIFO- oder Basisberechnungen eingrenzen. Zwei gleich große Altlose mit unterschiedlicher Basis lassen sich anhand der Menge allein nicht zuordnen. Der separat belegte Steuerabgang zählt nach Quellidentität genau einmal auf der Cashseite. Der Test prüft die unveränderten vorhandenen Lots und die einmalige Steuerbuchung auch nach Restore und Wiederimport.

## Beleganforderung und enges Gate

Die lokal reproduzierten Codefehler sind die Rollenverwechslung im Parser, der daraus folgende Abbruch des ganzen flatex-Pakets und die ungesicherte Kostenaufteilung im Classic-Einzelabgleich. Private Primärbelege entscheiden, welche der 357 gemeldeten wirtschaftlichen Fälle tatsächlich eine Sparplanfinanzierung, eine eigene Umbuchung, ein Storno, eine andere Geldbewegung oder einen weiterhin ungeklärten Vorgang enthalten. Der synthetische Repro liefert dafür keinen privaten Abdeckungsnachweis.

1. Nach den vorgelagerten Schritten RD.3–RD.5 und mit gesonderter RD.6-Freigabe die 357 Fälle in einem privaten Referenzlauf einzeln nachweisen. Der Nenner zählt wirtschaftliche Ereignisse. Formatbefunde, Warnungen, wiederholte Exporte und einzelne Beine desselben Ereignisses bleiben separate Diagnosegrößen. Den Status je Fall als belegte Klassifikation, offen wegen fehlenden oder widersprüchlichen Primärbelegs oder Abweichung trotz vollständiger Belege erfassen. Die letzten beiden Zustände halten das Gate offen. Im Picker ist `offen` ein Befundzähler.
2. Pro Kontrollfall genau eine Depotausführung aus dem zugehörigen Ausführungsbeleg, null zusätzliche Käufe oder Stücke aus der Finanzierung und jede belegte Cashbewegung genau einmal nachweisen. Bei einer Mehrfachfüllung jeden belegten Fill einmal prüfen und die gemeinsame Abrechnung der Order genau einmal zählen. Für Kauf, Verkauf, Storno und Steuerlots zusätzlich die exakten Stücke, Cashbeine, Gebühren, Steuer, FIFO-Lots und gegebenenfalls Kostenbasis und Ergebnis mit unabhängigen Belegen abstimmen. Vorschau und Abbruch müssen schreibfrei bleiben.
3. Unverzichtbar sind die Ausführungsbestätigung je Fill (Depotbindung, Order-/Ausführungsreferenz, ISIN, Richtung, Stücke, Preis/Währung), die negative Abrechnung (eindeutige Bankreferenz, Konto, Betrag/Währung, Brutto-Netto-Aufteilung) und der eigenständige Zugang aus Kontoauszug oder Einzugsbeleg (Herkunft und Kontoeigentum). Buchtag und Valuta für jedes Bein getrennt erhalten. Frühere Deckung anhand eines unabhängigen Saldenpfads vor der Belastung prüfen. Ein später valutierter Zugang darf dafür nicht rückdatiert werden. Für eine eigene Umbuchung den Gegenbeleg und beide Kontobindungen prüfen. Gebühren und Steuern durch Originalabrechnung oder separate Buchungsbelege zuordnen. Für Storno und Depotlot-Umbuchung sind der explizite Original-/Gegenbezug und die Stückwirkung erforderlich. Zeitnähe, Text, Vorzeichen und gleicher Betrag liefern Kandidaten. Fehlende Belege lassen die Zuordnung offen.
4. Die kleinste spätere Änderung wäre eine beleggebundene Rollenentscheidung am bestehenden Classic-Einstieg vor den beiden Abrechnungsprüfern. Sie würde den belegten positiven Zugang aus den Kaufkandidaten herausnehmen und als eigenständiges Cashbein mit offenem oder bestätigtem Gegenkonto führen. Die negative Abrechnung bliebe der tatsächliche Cashbeleg der Depotausführung. Nur eine belegte Aufteilung dürfte den Kostenstatus auf geprüft setzen. Fondsverkaufs-, Restore- und Wiederimport-Schutz gelten weiterhin. Fremde Orders, ISINs oder Konten werden getrennt geführt.
5. Erst mit `357/357` privat belegten und bestandenen Kontrollfällen darf über eine selektive Begrenzung der Steuersperre auf ihren nachgewiesenen Abhängigkeitsbereich entschieden werden. Die synthetischen Tests erwarten den aktuellen Rückhalt bis zu dieser Entscheidung.
