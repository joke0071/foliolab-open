# AP43.RD.4 · Bitpanda-Konten und Beleggrenzen

Die [Messregeln](../AP43_CSV_IMPORT_RELIABILITY.md) gelten je wirtschaftlichem Vorgang. Der Dialog zählt automatische Zuordnungen, bekannte Vorgänge, belegte Eröffnungsanteile, neutrale und offene Vorgänge getrennt von den daraus entstandenen Buchungen. Die Proben verwenden ausschließlich synthetische Quellen.

## Grenzen gegenüber #549

- Die Dateisperren aus #612 bleiben wirksam. Bei fehlender Marktpreiswährung oder einer positiven Gebühr ohne Asset bleibt die betroffene Datei gesperrt. Der Teilübernahmetest verwendet deshalb eine Gebühr mit benanntem Asset und ungeklärter Abrechnung. Ein unlesbarer numerischer Referenzwert bleibt als Formatbefund sichtbar. Bei einem wirksamen Betrag sperrt derselbe Fehler die Buchung.
- Ein Swap benötigt dieselbe Transaktions-ID und Zeit, beide Richtungen und unterschiedliche Assets. Die beiden Beine werden gemeinsam geprüft. Nur das unveränderte Paar bleibt in der Kapitalflussrechnung intern. Ein EUR-Kurs oder eine Kostenbasis lässt sich daraus nicht ableiten.
- Eine belegte Spot-/Earn-Umbuchung bewegt vorhandene Lots. Bei konkurrierenden Zielen bleiben generische Rewards und Krypto-Eingänge offen. Eine Kontowahl für Käufe entscheidet nicht über die Herkunft oder das Ziel eines anderen Vorgangs.
- Belegte eigenständige Zuflüsse können im selben Prüflauf trotz einer früheren Lücke übernommen werden. Ein abhängiger Verbrauch bleibt offen. Gebührenpflichtige EUR-Gutschriften benötigen weiterhin den gesonderten Beleg und ein bestehendes eindeutiges EUR-Wallet. Die Regeln für Auszahlung, Rücknahme, BCI25 und Kleinstbeträge bleiben bestehen.

## Nachweise

| Synthetische Probe | Erwarteter Befund |
| --- | --- |
| Vollständiger Export | 9 Vorgänge und 12 Buchungen. 150 EUR, 1,6875 ETH in Spot und 1 ETH in Earn. Datum und Ursprung der übertragenen Lots bleiben erhalten. |
| Ungeklärte Gebühr und zwei verschiedene Swap-IDs | 13 Buchungen und 4 offene Vorgänge. Die belegten 0,5 BNB bleiben ohne den abhängigen Verkauf erhalten. |
| Offene Fiat-Gebühr | Der spätere Zufluss über 95 EUR und 0,5 BNB bleiben belegbar. Der Kauf bleibt offen. |
| Auswahl und Wiederwahl | Ein ungeeignetes USD-Ziel bleibt unverändert. Zwei geeignete EUR-Ziele erfordern eine Wahl. Eine bestätigte Earn-Zuordnung übersteht Umbenennung und Restore. |
| Ältere Nachlieferung | Bei bereits gebuchtem Verkauf bleibt der Nachtrag offen. Der Vergleichslauf ab leerem Modell zeigt eine andere FIFO-Wirkung. Gespeicherte Buchungen werden nicht umsortiert. |

[Gruppen und Swap-Belege](../../tests/ap43-rd4-bitpanda.test.mjs) · [Konten, Eröffnung und FIFO](../../tests/ap43-rd4-audit.test.mjs) · [Picker und Drop](../../tests/browser-p0-multi-csv.mjs) · [Dateisperren und Rewards](../../tests/ap43-rd2-bitpanda.test.mjs) · [EUR-Beleg](../../tests/bitpanda-fiat-credit.test.mjs)

Die Vorschau prüft Abhängigkeiten innerhalb der Auswahl. Es gibt kein neues dauerhaftes Modell für Lücken zwischen getrennten Exporten. Die Originalprüfung, die Anbieterquote und der unabhängige Stichtagsabgleich je Konto bleiben offen.

## Einzelbestätigung einer EUR-Gutschrift

Der [bestehende Belegabgleich](https://github.com/joke0071/foliolab-open/commit/30212dc9610982ebf52f45469a0266bcb77343eb) prüft Referenz, externe Herkunft, Quellinhalt, EUR-Wallet und Beträge. Die eingegebene Referenz bleibt im Dialog. Für die Übernahme ist weiterhin ein bereits vorhandenes eindeutiges Ziel nötig. Eine neue Kontowahl kann die Bestätigung für ein anderes Wallet nicht übernehmen.

Die Vorschau zählt eine per Beleg bestätigte Gutschrift getrennt von automatischen Zuordnungen und zeigt Datei, Zeile, Konto und Beträge. „Belegbestätigung entfernen“ berechnet die Auswahl vor dem Speichern neu. Die übrigen Bestätigungen bleiben erhalten. Eine bereits gespeicherte Gutschrift zählt bei Wiederwahl als vorhanden.

In der [synthetischen Probe](../../tests/bitpanda-fiat-credit.test.mjs) ergeben 100,75 EUR externer Zufluss und 0,25 EUR Gebühr zusammen 100,50 EUR netto. Beide Buchungen gehören zu einem Vorgang. Eine Gebührenoption allein reicht im nativen Import nicht. Fehlende Steuer bleibt unbekannt, ausgewiesene Steuer erfordert einen eigenen Abgleich. Eine frühere oder zeitgleiche Nachlieferung zu bereits gebuchten Wallet-Bewegungen bleibt gesperrt.

Ein unabhängiger bestätigter Zufluss verbraucht keine vorhandene Deckung. Er belegt keine spätere oder zeitgleiche Kaufabrechnung. Nach Restore bleibt der Nettobetrag für diese Prüfung reserviert. Bei fehlender oder geänderter Gebührenbuchung bleibt der gesamte Bruttobetrag reserviert. Bereits unabhängig verfügbares Guthaben und die FIFO-Berechnung bleiben separat prüfbar. Die Originalabnahme bleibt offen.
