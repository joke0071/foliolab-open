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
