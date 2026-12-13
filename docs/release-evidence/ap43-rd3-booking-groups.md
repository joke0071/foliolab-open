# AP43.RD.3 · Kraken-Buchungsgruppen und Quellsalden

Die reguläre CSV-Vorschau ordnet Ledger-Beine je Referenz und nennt Datei, Zeile, Rolle, Wallet, Asset und Unterklasse. Wiederholungen behalten ihre Fundstellen. Die [Messregeln](../AP43_CSV_IMPORT_RELIABILITY.md) gelten weiterhin. Alle folgenden Proben verwenden synthetische Daten.

## Grenzen der Zuordnung

Zeitgleiche neue Referenzen bilden über gemeinsame Quellbereiche einen Verbund. Ein Handel verbindet seine Beine auch über weitere Geschäfte hinweg. Eine positive Drittgebühr verbindet mögliche Bereiche desselben Wallets und Gebührenassets. Diese Verbindung allein beweist weder den Abgang noch die Reihenfolge. Eine eindeutige Saldenkette und die bisherigen Journal-, Herkunfts- und Bestandsprüfungen bleiben erforderlich.

Die Vorschau übernimmt den zeitgleichen Verbund erst nach der letzten erfolgreichen Prüfung. Frühere gebuchte Ereignisse bleiben erhalten. Bei einer Lücke zeigt sie belegte Saldoanschlüsse und trennt Primärursachen von Folgebefunden. Ein dokumentierter Mengenanker erzeugt weder einen Anfangsbestand noch Lots, Kostenbasis oder EUR-Bewertung. Diese Vorschauangaben bleiben außerhalb des gespeicherten Modells.

## Reproduzierbare Proben

| Probe | Erwartung |
| --- | --- |
| Acht EUR-Ereignisse | Vollständig 57 EUR. Bei unbekannter dritter Rolle 14,25 EUR, eine Ursache und fünf Folgen. |
| Nachlieferung | Die fehlende Zeile ergänzt 42,75 EUR. Der ETH-Zugang bleibt mit seiner einmaligen Gebühr bei 0,31223 ETH. Zwei ungeklärte SOL-Ereignisse bleiben offen. |
| Gleiches Asset in verschiedenen Wallets | Der fehlerhafte Spot-Pfad lässt den unabhängigen Earn-Zugang von netto 0,71307 ETH zu. |
| Transitive Handels- und Gebührenbeine | Bei offener EUR-Quelle bleiben nur 0,0903 BTC aus dem Vorlauf und 1,27 ADA aus dem unabhängigen Bereich. Eine mehrdeutige Reihenfolge erhält keinen Mengenanker. |
| Bereits gebundene Ledger-ID nach Restore | Beim späten Konflikt bleiben 1 EUR erhalten. Auch der zunächst mögliche Zugang von 2 EUR entfällt. Der unabhängige Zugang von 0,25 ETH bleibt möglich. |
| Belegter EUR/USD-Umtausch | Der separate FEE-Abgang von 0,025 bleibt genau einmal am Journal gebunden. Ein interner Gebührencredit und ausgefilterte Autoallocation-Beine bleiben dokumentarisch. |

[Node-Proben](../../tests/ap43-rd3-booking-groups.test.mjs) mit `node --test tests/ap43-rd3-booking-groups.test.mjs`. Der [Browsertest](../../tests/browser-p0-multi-csv.mjs) mit `--rd3-groups` prüft Picker und Drop, Vorschau und Abbruch ohne IndexedDB-Schreibvorgang, Teilübernahme, Nachlieferung und Wiederwahl.

Die bestehenden Prüfungen für [Quellidentität](../../tests/ap43-rd2-intake-identity.test.mjs), [Bitpanda-Dateisperren und Reward-Belege](../../tests/ap43-rd2-bitpanda.test.mjs), [Spot/Earn](../../tests/kraken-mixed-allocation.test.mjs), [Rücknahme](../../tests/kraken-withdrawal.test.mjs) und [FIFO beim Undo](../../tests/import-batch-undo.test.mjs) bleiben eigenständig. Originalabgleich und Anbieterquoten sind offen.
