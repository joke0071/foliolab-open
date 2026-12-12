# Karte 16 / AP43 I07 · Kraken-Swap mit einbehaltener Empfangsgebühr

## Geprüfte Klasse und Stand

Referenz ist Main `b2f1a1f3047306008c0066baa2a1db5170c7079f`. Dieser Nachweis qualifiziert genau eine vorhandene Klasse. Zwei gleichzeitige Spot-Ledgerzeilen mit gemeinsamer Referenz belegen einen Krypto/Krypto-Swap. Die negative `spend`-Zeile hat eine explizite Nullgebühr. Die positive `receive`-Zeile weist eine positive Gebühr im Empfangsasset aus. `amount` ist der Bruttozugang, `amount - fee` der Nettozugang. Der vorhandene native Import verwendet diesen Nettozugang einmal als Swap-Zielmenge.

Der historische [Kartenvertrag](https://github.com/joke0071/foliolab-open/blob/2cbcf14196d7830a4aa4dc15ae4a27526505edb4/docs/KONSOLIDIERTE_ROADMAP.md#L421) verlangt Herkunft, Präzision, Gebührenrolle, unabhängige Salden, Wiederimport, Undo, offene Vorschau und Regressionen. X05 verlangt für tatsächlich unbelegte Dialekte unabhängige Original- und Endsaldenbelege. Der kanonische P0-Umfang unterscheidet Kraken-Ledgerrollen und Gebührenwährungen und führt fehlende EUR-Bewertungen als offen.

## Originalbeleg und synthetischer Produktnachweis

Der Betreiber bestätigt einen privaten Abgleich des Original-Hauptbuchs mit unabhängigen Saldenberichten für diese Struktur. Dieser Nachweis ergänzt die zuvor fehlende Quellen- und Endsaldenprüfung. Die Originaldateien und sämtliche privaten Kennungen, Mengen, Vermögenspaare und Stichtage verbleiben außerhalb dieses Repositorys. Der private Saldenabgleich wurde außerhalb der App durchgeführt. Ein tatsächlicher Originalimport in die App wird hier nicht als ausgeführt ausgewiesen.

Alle nachstehenden App-Prüfungen verwenden frei erfundene Daten. BTC/SOL, Zeitpunkte, Referenzen und Mengen sind ausschließlich Testdaten. Die getrennt festgelegten synthetischen Anfangs-/Endsalden stehen in [der Fixture](../../tests/card16-kraken-swap-fixture.mjs).

| Synthetisches Asset | Anfang | Bruttobewegung | Gebühr | Ende |
|---|---:|---:|---:|---:|
| BTC, 8 Dezimalstellen | 1.23456789 | -0.12345678 | 0 | 1.11111111 |
| SOL, 9 Dezimalstellen | 5.987654321 | +2.765432109 | 0.000012345 SOL | 8.753074085 |

Der SOL-Nettozugang beträgt exakt 2.765419764. Die Abnahme vergleicht die Quellrollen und beide Salden mit diesen festen Sollwerten. Ein zusätzlicher Gebührenabgang würde den SOL-Endsaldo verletzen. Der Swap erzeugt einen Journalvorgang mit zwei Mengenposten und zwei quellkonto- und Ledger-ID-gebundenen Belegreferenzen. Die Speicherung verwendet den bestehenden Importpfad. Die EUR-Kostenbasis der unbekannt bewerteten Lots bleibt unbekannt. Es entstehen keine zusätzlichen externen Flüsse oder Cash-Positionen. Die Nullwerte in den nichtmonetären Journalposten belegen keine historische EUR-Bewertung der Gebühr.

## Reproduzierbare Prüfung

```sh
node --test tests/card16-kraken-swap.test.mjs
npm test
npm run check
```

Die Unit-Prüfung verwendet `inspectCSVBytes` und `planBookingFileSelection`. Sie prüft die explizite Brutto-/Gebühren-/Nettorolle, stabile Quellen- und Kontobindung, exakte Journalmengen, unbekannte FIFO-Lots, Backup/Restore, Wiederimport bei umgekehrter Zeilenreihenfolge, überlappende Dateien und die vollständige Rücknahme.

Die neue Gegenprobe im bestehenden [Mehrdatei-Browsertest](../../tests/browser-p0-multi-csv.mjs) bedient den regulären Picker. Sie prüft die gültige Vorschau und deren Abbruch ohne IndexedDB-Schreibwirkung, den Commit von Portfolio und Undo in einer Transaktion, exakt eine Revision, beide Endsalden, Reload/Wiederimport ohne Write und Undo auf den Vorzustand. Fehlendes Gegenbein, unbekannte Gebühr, falscher Endsaldo und widersprüchliche Richtung bleiben mit sichtbarem Prüfgrund offen. Unit-Gegenproben ergänzen falsche Gebührenwährung, unzulässige Präzision, abweichende Zeitpunkte und widersprüchliche Ledger-IDs.

Bei laufendem lokalen Server ist der bestehende Chromium-Einstieg:

```sh
P0_CSV_CHROMIUM=/usr/bin/chromium P0_CSV_ENGINES=chromium node tests/browser-p0-multi-csv.mjs
```

Der fokussierte Chromium-Abschnitt einschließlich der vorausgehenden Bittr-/Ledger- und Kraken-Richtungsregressionen wurde lokal ausgeführt. Die vollständigen Pflichtprüfungen des PR-Heads bleiben Voraussetzung für Ready und Merge.

Diese Klassenabnahme erweitert die vorhandene Swap-Unterstützung um einen expliziten Nachweis. Weitere Ereignisklassen der Karte 16 und separate Auszahlungsgebühren behalten ihren jeweiligen offenen Nachweisstand.
