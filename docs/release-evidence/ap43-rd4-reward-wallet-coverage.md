# AP43.RD.4 · Bitpanda-Rewards zwischen Spot und Earn

Der vorhandene Standardpicker hält eingehende Krypto-Rewards bei konkurrierenden Spot- und Earn-Zielen mit `reward-destination-open` zurück. Diese Gruppe lässt sich mit einem separaten, konto- und walletspezifischen Anbieterbeleg prüfen. Der Zielbeleg muss die konkrete Reward-Gutschrift über eine stabile Vorgangsreferenz einem tatsächlichen Wallet zuordnen und die Rolle dieses Wallets belegen. Eine Produkt-ID bezeichnet im CSV-Plan einen Produktstrom. Sie belegt weder eine Wallet-ID noch die Rolle Spot oder Earn. Die [RD.4-Referenz](ap43-rd4-bitpanda.md) beschreibt die bestehende Zurückhaltung seit [#614](https://github.com/joke0071/foliolab-open/pull/614).

Die Offline-Diagnose aus [#558](https://github.com/joke0071/foliolab-open/pull/558) verwendet den [Stand nach #617](https://github.com/joke0071/foliolab-open/commit/aa3639f927d4013ab6b441843606c1b358431a58). Sie ermittelt zuerst die Belegdeckung und vergleicht sie danach mit dem regulären Importplan. Nur die Standarddateien und der vorhandene Modellstand gehen an den Planer. Das Manifest bleibt außerhalb der Anwendung. Die Prüfung ändert weder Buchungen noch Speicher.

Die [EUR-Gutschrift aus #616](https://github.com/joke0071/foliolab-open/pull/616) belegt keine Kaufdeckung. Die [chronologische Nachholung aus #615](ap43-rd10-chronological-replay.md) bleibt eine synthetische Probe. Beide Prüfungen setzen eigene Belege voraus.

## Lokale Prüfung

1. Die unabhängige Prüferin oder der unabhängige Prüfer verifiziert außerhalb des Repositorys, dass der unveränderte CSV-Export und die separaten Originalbelege zu demselben Bitpanda-Konto gehören. Für die Rewards eines Assets möglichst ein gemeinsames, abgeschlossenes Fenster mit zwei gemeinsamen historischen Zeitgrenzen verwenden. Transaktionen auf der Grenze benötigen andere Grenzen. Wallet-Inventar samt tatsächlichen Wallet-Kennungen und Rollen, datierte Salden und vollständige signierte **Nettomengen** der Wallet-Bewegungen unabhängig vom Standard-CSV ermitteln. Eine Abschrift, eine erneut exportierte Kopie desselben Records und aus dem Standard-CSV errechnete Kontrollwerte erfüllen diese Anforderung nicht.
2. Das Manifest aus den separaten Belegen vor Sichtung des Picker-Ergebnisses lokal festschreiben. Das Manifest enthält lokale Belegverweise und überprüfte Tatsachen. Das Programm prüft deren Konsistenz. Ob die Quellen tatsächlich unabhängig sind, ob die Wallet-Liste und die Nettobewegungen vollständig sind und ob eine Referenz wirklich den konkreten Reward bezeichnet, muss am Original geprüft werden. Fehlende Dokumentation bleibt als Lücke stehen. Je Asset darf sich das gesamte Kontrollfenster mit keinem weiteren Fenster überschneiden, auch außerhalb des Reward-Zeitpunkts. Benachbarte Fenster dürfen einen Stichtag teilen. `"windows":[]` liefert die Ausgangszählung ohne angebliche Zusatzbelege.
3. Node in einer lokalen, netzisolierten Umgebung starten. Für einen Vergleich nach Teilübernahme dient ein kontrolliertes lokales Klartext-Backup als `--model`. Ohne diese Option startet der Picker-Planer mit leerem Modell und ohne Konto- oder Transferauswahl. Alle Pfade zeigen auf Dateien außerhalb des Checkout. Das Kommando liest lokale Dateien und schreibt ausschließlich seine Ausgabe. `--details` zeigt zusätzlich lokale Dateinummern, Quellzeilen und Mengen je Wallet-Rolle. Originale, Manifest und Detailausgabe bleiben privat.

```sh
node tools/bitpanda-reward-coverage.mjs /private/evidence.json /private/bitpanda.csv
node tools/bitpanda-reward-coverage.mjs --details --model /private/portfolio.json \
  /private/evidence.json /private/bitpanda.csv
```

Ein synthetisches Manifest für einen konkreten Earn-Reward. Das Beispiel belegt einen unveränderten Spot-Bestand für das Fenster und einen Earn-Zugang über die direkt zugeordnete Vorgangsreferenz.

```json
{
  "version": 1,
  "account": "labor-konto",
  "csvAccountVerified": true,
  "windows": [{
    "account": "labor-konto",
    "asset": "ETH",
    "from": "2031-08-19T13:00:00Z",
    "to": "2031-08-19T18:00:00Z",
    "source": {
      "kind": "account-wallet-records",
      "reference": "labor-wallet-journal",
      "independentOfCsv": true
    },
    "walletInventoryComplete": true,
    "movementsComplete": true,
    "wallets": [
      {
        "account": "labor-konto",
        "id": "labor-spot-wallet",
        "role": "spot",
        "identitySource": "labor-wallet-liste",
        "opening": {"at": "2031-08-19T13:00:00Z", "quantity": "2.5", "source": "labor-anfang"},
        "closing": {"at": "2031-08-19T18:00:00Z", "quantity": "2.5", "source": "labor-ende"}
      },
      {
        "account": "labor-konto",
        "id": "labor-earn-wallet",
        "role": "earn",
        "identitySource": "labor-wallet-liste",
        "opening": {"at": "2031-08-19T13:00:00Z", "quantity": "1.5", "source": "labor-anfang"},
        "closing": {"at": "2031-08-19T18:00:00Z", "quantity": "1.875000000000000001", "source": "labor-ende"}
      }
    ],
    "movements": [{
      "id": "labor-wallet-posting",
      "wallet": "labor-earn-wallet",
      "at": "2031-08-19T15:00:00Z",
      "delta": "0.375000000000000001",
      "balanceChanged": true,
      "reference": "LAB-ICE-REWARD",
      "kind": "reward",
      "fee": "0",
      "tax": "0"
    }]
  }]
}
```

Zeitangaben im Manifest in UTC mit Sekunden oder drei Millisekundenstellen erfassen. `opening` und `closing` stammen aus datierten walletbezogenen Belegen für `from` und `to`. Einen fehlenden Nullbestand nicht ergänzen und einen aktuellen Saldo nur zu seinem tatsächlichen Zeitpunkt einsetzen. Die signierte `delta` ist die tatsächliche Nettowirkung in diesem Wallet. Je eigenständiger Wallet-Bewegung einen eindeutigen `id`-Wert unter dem Fenster verwenden. Für weitere Bewegungen im Fenster genügen belegte Wallet-ID, Zeit, Nettomenge und der Nachweis der tatsächlichen Buchung als `balanceChanged: true`. `reference` bezeichnet eine ausdrücklich belegte Zuordnung zur nativen CSV-Transaktions-ID. Ein gleichzeitiger Zugang in gleicher Höhe genügt nicht. Die eigene Reward-Zeile braucht außerdem die belegte Rolle `kind: "reward"` und explizit null tatsächliche Gebühren und null Einbehalt über alle möglichen Belastungsbereiche hinweg. Nur einen im Original nachgewiesenen Wert als `"0"` eintragen. Das Fenster ordnet zeitgleiche Vorgänge nicht und betrachtet weder steuerliche Bewertung noch FIFO-Basis.

Ein Wallet-Hinweis kann die Wallet-Identität belegen, auch wenn kein datierter Saldo vorliegt. Ein Orderbeleg kann einen ausgeführten Kauf bestätigen. EUR-Belastung, Deckung und Saldo nach der Buchung sind separat zu belegen. Ein automatisch wieder gestakter Reward belegt keine Spot-Gutschrift. Falls ein bereits vorliegender unabhängiger Beleg das öffentlich dokumentierte Operationsschema verwendet, darf nur `BOOKED_BALANCE_CHANGED` als gebuchte Bewegung gelten. Fehlende Salden und der frühere Platzhalter `"-1"` bleiben offen. Die vor Version 1.0.21 auf mehreren Handelsbeinen unterschiedlich bezeichnete `trade.fee` ist Gebührenmetadatum und liefert keinen separaten Gebührenabgang. Das Prüfwerkzeug liest ausschließlich das lokale Manifest und hat keinen API-Zugang. [Bitpanda-Changelog 1.0.21 und 1.0.22](https://docs.public.bitpanda.com/changelog) · [Öffentliches Operationsschema](https://docs.public.bitpanda.com/list-operations-4375770e0)

## Auswertung

| Ergebnis | Aussage |
| --- | --- |
| `firm-booking` | Genau eine unabhängig zugeordnete Reward-Gutschrift für denselben Vorgang, mit exakter Nettomenge, explizitem Ziel und belegter Gebühren- und Einbehaltsfreiheit. Alle betroffenen Wallet-Salden im vollständigen Fenster stimmen exakt. EUR-Wert und Anschaffungsbasis bleiben offen. |
| `quantities-only` | Mindestens ein historisches Wallet-Saldenpaar ergibt eine Deltamenge oder ein ausdrücklich verknüpfter Wallet-Beleg bestätigt die einzelne Nettomenge. Die individuelle Reward-Rolle, Zuordnung, Gebührenfreiheit oder vollständige Fensterdeckung bleibt offen. Ein bloßer Saldenunterschied wird keinem Vorgang zugeschrieben. |
| `missing-evidence` | Fehlende unabhängige Wallet-Evidenz, weder nutzbare historische Saldenpaare noch ein bestätigter Nettovorgang oder ein Widerspruch. Der konkrete Code unterscheidet diese Fälle. |
| `softwareGap` | Teilmenge von `firm-booking`. Der normale Picker hält den fachlich belegten Reward weiterhin explizit wegen seines nicht angebotenen Zielbelegs zurück. Das ist noch keine Freigabe weiterer Buchungs- und Chronologieregeln. Vorhandene oder vorgeschlagene Buchungen bleiben als `existing-target-unverified` bzw. `proposed-target-unverified` sichtbar. Diese Prüfung bestätigt ihre Zielzuordnung nicht. |

Der Zähler umfasst eingehende Standard-CSV-Krypto-Rewards ab 1. Januar 2021, 00:00 Uhr Europe/Vienna. Vorherige und zeitlich unbestimmbare Gruppen werden separat ausgewiesen. Unbestimmbare Zeiten bleiben als fehlender Vorgangsbeleg im Diagnoseumfang. Identische Wiederholungen zählen einmal als wirtschaftlicher Vorgang und mehrfach als gelieferte Zeilen. Geänderte Wiederholungen und eine gemeinsam mit einem Swap verwendete Transaktions-ID bleiben Konflikte. Eine Dateisperre wegen fehlender Betragswährung gilt für die gesamte betroffene Datei. Ein deshalb ungeprüftes Ziel zählt nicht als Softwarelücke. Einträge außerhalb dieser Kohorte, insbesondere Käufe, externe Kryptozugänge und BCI25, erhalten dadurch keine Freigabe. Auch die `firmBooking`-Anzahl ist kein RD.4-/RD.11-Freigabenachweis. Absolute Stichtagswerte und die vollständige Partition der Originale erfordern weiterhin den [CSV-Messvertrag](../AP43_CSV_IMPORT_RELIABILITY.md).

`node --test tests/ap43-rd4-reward-coverage.test.mjs` prüft getrennte Spot- und Earn-Belege, exakte Dezimalstellen, Wiederholungen, Saldenwidersprüche, Identitätsfehler, ein fehlendes historisches Fenster und die lokale Befehlszeile. Der Vergleich verwendet den regulären Intake und Picker-Planer. Die synthetischen Prüfdaten sind keine Aussage zur Häufigkeit bei den privaten Originalen.
