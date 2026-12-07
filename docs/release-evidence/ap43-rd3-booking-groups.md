# AP43.RD.3 · Buchungsgruppen und Salden

Der [Arbeitsplan aus #537](https://github.com/joke0071/foliolab-open/blob/f7c0e83649a7c04b574478e8a6cc9dbd776dc293/docs/AP43_CSV_IMPORT_RELIABILITY.md) und der [Head von #547](https://github.com/joke0071/foliolab-open/commit/1bccec1defff2fba568d04495b77d089387f3318) bilden die Entwicklungsbasis. Die Prüfdateien entstehen ausschließlich aus synthetischen Werten.

## Quellenregister und Buchungsplan

Der Kraken-Quellplan führt alle Ledger-Beine je Referenz mit ihren Quellrollen und Zeilenvorkommen, darunter Wiederholungen, interne Gebührencredits und ausgefilterte Spot-/Earn-Beine. Der reguläre Buchungsplan zeigt Mitglieder, exakte Saldenanschlüsse im selben Wallet-/Asset-/Unterklassenbereich, Primärursachen und abhängige Befunde. Der exakte Pfadtest bestimmt die Reihenfolge je Zusammenhangskomponente zum jeweiligen Zeitpunkt. Ohne eindeutigen Pfad bleibt die Reihenfolge im betroffenen Bereich offen.

Ein Kandidat wird auf einer Kopie des gemeinsamen Entwurfs gebucht. Vollständige Buchungsbeine, exakte Vorgänger- und Folgesalden, Journalabgleich und Belegidentität sichern die Übernahme in den Entwurf. Der bisherige Buchungsvertrag für einen internen Gebührencredit führt dessen eigene Quellbewegung weiterhin rein dokumentarisch. Ein vermischtes Referenzereignis mit ausgefilterten Spot-/Earn-Beinen wird für die Neubuchung zurückgehalten. Eine im Betragsbein deklarierte Drittgebühr ohne eigenes abgleichbares Saldobein bleibt offen. Die etablierte separate Gebührenzeile wirkt exakt in ihrem Asset.

Ein über einen exakten Anschluss gestützter späterer Quellsaldo erscheint nur im Vorschauentwurf als Mengenanker. Lotursprung, Kostenbasis und EUR-Bewertung haben eigene Abdeckungsangaben. Der Import speichert aktuell kein Ankermodell im Portfolio. Der bestehende Backup-, Dreiwertigkeits- und Übernahmevertrag bleibt maßgeblich.

## Synthetische Nachweise

| Probe | Vergleich |
| --- | --- |
| Acht EUR-Ereignisse | Vollständige Reihe 57 EUR. Bei unbekannter Rolle am dritten Ereignis 14,25 EUR, eine Primärursache und fünf zugehörige Folgebefunde. |
| Unabhängiger Stream und Nachlieferung | Nach Teilübernahme 14,25 EUR und 0,31223 ETH. Nachlieferung ergibt 57 EUR und dieselben ETH-Identitäten und Gebühren. Die beiden SOL-Befunde zum unbelegten Anfang bleiben erhalten. Wiederwahl mit umbenannter Datei ändert den Zustand um null. |
| Mehrbeiner | Vollständiger Ledger-Trade ergibt 47,86 EUR, 0,36683 ETH und 0,06236977 BTC. Die Gebühr von 0,00000023 BTC und der interne Credit bleiben getrennt. Fehlendes Hauptbein, falscher Gebührensaldo und Drittgebühr ohne eigenes Saldobein halten die ganze Gruppe zurück. Vollständige und unvollständige Autoallocation bleiben dokumentarisch. |
| Zeitgleiche Alternativen | Zwei vollständig mögliche Reihenfolgen im selben EUR-Stream ergeben keinen eindeutigen Pfad, keinen Mengenanker und keine EUR-Wirkung. Eine frühere unabhängige BTC-Buchung bleibt erhalten. |
| Browserdialog | Regulärer Picker und Drop zeigen die Ursache, die Mitglieder und den Mengenanker. Vorschau und Abbruch lassen IndexedDB-Datensätze, Revision und Undo unverändert. Teilübernahme, Nachlieferung und Wiederwahl prüfen zusätzlich exakt gespeicherte Mengen, Gebühr, Belegidentität und verbleibende Befunde. |

[Node-Vertragsproben](../../tests/ap43-rd3-booking-groups.test.mjs) · [Browserprüfung](../../tests/browser-p0-multi-csv.mjs)

## Zeitgleiche Quellbereiche in #548

Am [vorigen Review-Head](https://github.com/joke0071/foliolab-open/commit/9a79a3596084d5be86e26db9f6dde1e7018382d6) ließ ein fehlerhafter Saldenpfad alle frischen Referenzen derselben Sekunde scheitern. Die synthetische Browser-Gegenprobe meldete null Buchungen und vier offene Fälle.

Der reguläre Review-Plan verbindet jede zeitgleiche Referenz über ihre exakten Ledger-Bereiche aus Quellasset, Wallet und Unterklasse. Mehrbeinige Referenzen verbinden diese Bereiche transitiv. Ein eigenes Gebührenbein nimmt mit seinem Quellenbereich teil. Eine im Hauptbein deklarierte Drittgebühr verbindet in der Prüfung die passenden Quellbereiche des angegebenen Gebührenassets im selben Wallet. Ohne belegtes Gebührenbein bleibt die Gruppe zurückgehalten. Die Verbindung allein belegt keine zeitliche Reihenfolge oder Zuordnung. Die bestehenden Bestätigungs- und Dateisperren gelten weiter.

| Synthetische Gegenprobe | Geprüfter Umfang |
| --- | --- |
| Gleiches Symbol, getrennte Wallets | ETH im Earn-Wallet ergibt 0,71307 ETH aus 0,71324 ETH Zugang und 0,00017 ETH Gebühr. Die fehlerhafte Spot-Gruppe, die separate EUR-Primärursache und ihr Folgebefund bleiben offen. Wiederwahl nach Teilübernahme erzeugt keine zweite Buchung. |
| Transitive Handelsbeine und BTC-Gebühr | Die EUR-Primärursache hält beide Handelsgruppen und die anschließende BTC-Gruppe zurück. 0,0903 BTC aus dem Vorlauf und 1,27 ADA aus dem unabhängigen Bereich bleiben buchbar. Nach Korrektur der synthetischen Primärursache ergeben sich exakt 22,25 EUR, 0,41 ETH, 2,4 SOL, 0,0934973 BTC und 1,27 ADA. Die BTC-Gebühr beträgt genau 0,0000027 BTC. |
| Mehrere vollständige Reihenfolgen und unbelegte Drittgebühr | Die zeitgleichen EUR-Alternativen bleiben ohne EUR-Wirkung, während 0,425 SOL verfügbar sind. Eine separat deklarierte, unbelegte BTC-Gebühr hält den verknüpften Spot-BTC-Bereich zurück. Das unabhängige Earn-Wallet erhält 0,06 BTC. |
| Regulärer Picker und Drop | Beide Eingänge zeigen dieselben exakten Deltas und offenen Fälle. Vorschau und Abbruch lassen IndexedDB und Schreibvorgänge unverändert. Wiederwahl mit umbenannter und umsortierter Auswahl erzeugt null zusätzliche Buchungen. |

Offen bleiben die private Originalprüfung auf demselben Commit, die fachliche Qualifikation der Anbieterquoten sowie die dauerhafte Darstellung der Mengenabdeckung im historischen Replay. Produktive Freigabe erfordert die technische Integrationsprüfung und das private fachliche Release-Gate aus dem Arbeitsplan.
