# AP43.RD.7 · Bittr und Ledger Live offline prüfen

Der [lokale Prüfer](../tools/bittr-ledger-offline.mjs) ergänzt die [lesende Vorschau](../tests/bittr-ledger-reading.test.mjs) um einen reproduzierbaren Quellenvergleich für den [Messvertrag AP43.RD](AP43_CSV_IMPORT_RELIABILITY.md). Der Picker schützt widersprüchliche Eingänge seit [#590](https://github.com/joke0071/foliolab-open/pull/590) und zeigt seit [#591](https://github.com/joke0071/foliolab-open/pull/591) belegte Käufe auch bei einer unabhängigen offenen Auszahlung. Das Werkzeug aus [#557](https://github.com/joke0071/foliolab-open/pull/557) verwendet ausschließlich die ausgewählten CSV-Bytes. Es liest kein Portfolio, fragt keine Wallet ab und schreibt weder Buchungen noch Verknüpfungen.

## Gegenprobe mit erfundenen Daten

```sh
node --test tests/bittr-ledger-offline.test.mjs tests/bittr-ledger-reading.test.mjs
```

Ein einzelner Kauf mit passendem Eingang liefert im regulären Planer vier Buchungsentwürfe und eine Transferzuordnung. Eine zusätzliche Auszahlung ohne Gebührenangabe hält die Übernahme zurück. Der Prüfer und die Vorschau zeigen weiterhin dieselben Kauf- und Eingangs-IDs. Der Prüfer benennt daneben die offene Gebühr. Ein leerer Bestand, eine ungebundene Wallet, bestätigte Historie und veraltete Bindung ändern den CSV-Bericht nicht.

## Lokale Auswertung

Mit Node ab Version 20 in einer netzisolierten Umgebung aus dem Repository-Stamm aufrufen. Nur separat freigegebene Eingaben verwenden.

```sh
node tools/bittr-ledger-offline.mjs Bittr.csv Ledger-Live.csv
```

Der Aufruf liest 1 bis 20 native Dateien bis je 2 MB. Die Funktion `reviewBittrLedgerOffline(inputs)` akzeptiert je Datei ein Uint8Array oder einen ArrayBuffer. Der JSON-Bericht auf der Standardausgabe enthält abgeleitete Quell-IDs und Finanzwerte und bleibt privat. Version 1 hat immer `writeEnabled: false`. Exitcode 0 bestätigt nur die Lesbarkeit. Bei Dateifehlern gilt Exitcode 2. Eine unlesbare oder fremde CSV sperrt die Zuordnung für die gesamte Auswahl, da Gegenbelege fehlen könnten. Bei einem Dateisystemfehler endet der Aufruf ohne Bericht.

| Feld | Prüfaussage |
|---|---|
| `purchases` | Fiat-Gesamtaufwand, Servicegebühr, Brutto, Mining-Abzug und Netto je Kauf-ID. Die Gebühr einer Sammelauszahlung oder einer späteren Beschleunigung ersetzt keinen individuellen Abzug. |
| `ledger` | Beobachtungs-ID, Kontobereich und Wiener Quelltag. Gemeldete Mengen und Gebühren sind Beobachtungen. Ein fehlender Wert bleibt `null`. |
| `correspondences`, `openPurchases` | Je Kauf eine Beziehung oder ein Prüfgrund. Erforderlich sind dieselbe vollständige Bitcoin-TXID, genau ein bestätigter sauberer Mainnet-Eingang mit belegtem Gebührenfeld und die exakte Nettosumme in Satoshi. Kein Kauf darf später als der Eingang liegen. |
| `fees`, `feeFindings` | Positive Gebührenbelege und offene Rollen. Ein fehlgeschlagener Abgang belegt weder einen erfolgreichen Abfluss noch eine Gebühr. Eine separat bestätigte FEES-Zeile bleibt eigenständig. OUT und FEES mit gleicher TXID, gleichem Kontobereich und gleicher Gebühr zählen zusammen einmal. Widersprüche bleiben offen. |
| `outsideWindow` | Quellen vor dem 1. Januar 2021 um 00:00 Uhr in Wien (31. Dezember 2020 um 23:00 UTC). Schneidet die Grenze eine Kauf- oder Eingangsgruppe, bleibt die Zuordnung offen. |
| `fileFindings` | Dateibefunde mit nullbasiertem Eingabeindex und gegebenenfalls Zeile. |

Geld- und Mengenwerte werden als Dezimalzeichenketten ausgegeben, Satoshi als ganzzahlige Zeichenketten. Ein Satoshi Unterschied verhindert die Zuordnung. Wiederholte Exporte behalten ihre Identitäten. Identische Ledger-Zeilen innerhalb einer Datei bleiben ohne eindeutigen Ausgabe-Locator mehrdeutig.

Der Bericht unterscheidet Kauf und beobachteten Eingang. Versandzeit, Eigentum und Chain-Historie benötigen eigene Belege. Der unabhängige private Vergleich der 112 Korrespondenzen, die Live-Abstimmung beider Nachlieferungsrichtungen und die fachliche Freigabe bleiben offen.
