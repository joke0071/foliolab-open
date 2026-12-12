# AP43.RD.5 · Kraken-Transferlabor

Dieses lokale Prüflabor übernimmt den eigenständigen Umfang von [#555](https://github.com/joke0071/foliolab-open/pull/555) auf [#609](https://github.com/joke0071/foliolab-open/commit/3f3e588060b5779fe6e20f6570e11641a9531b72). Es gehört zum [CSV-Messvertrag](../AP43_CSV_IMPORT_RELIABILITY.md). Die Freigabe von RD.4 bleibt Voraussetzung für den produktiven Einsatz von RD.5. Das Labor ändert weder die Importklassen noch gespeicherte Buchungen. Die Abnahme mit Originaldaten bleibt offen.

Die [Quellplanung](../../src/kraken-source-plan.js) liefert die Ledger-Identität jeder Zeile. Das Labor liest auch die dokumentarischen Beine aus dem nativen Parser. Es prüft AP03-Links je Anbieter, Journalbelege je Konto, bereits gebundene Spot/Earn- und FEE-IDs und zurückgenommene Referenzen. Ohne gespeicherte Identität lässt sich eine historische Umbenennung nicht belegen. Für die Reihenfolge gilt [krakenReferenceOrder](../../src/kraken-import.js), für die Kostenbasis [replayJournalQuantities](../../src/transactions.js). Die bestehenden [Chronologieproben](../../tests/kraken-chronology.test.mjs) und [Undo-Tests](../../tests/kraken-allocation.test.mjs) prüfen den Produktpfad.

## Quellenbeleg und strenges Replay

Der Quellencheck prüft pro nativer Referenz und UTC-Sekunde bis zu zwölf exakte Spot-/Earn-Paare derselben Richtung. Pro Rohasset und Unterklasse braucht jedes Paar einen eindeutigen Abgang und Zugang über `spot / main` und `earn / liquid`, gleiche positive Nennmenge und jeweils eine ausgewiesene Nullgebühr. Er erkennt die Ledger-Subtypen `allocation`, `deallocation`, `autoallocate` und `autoallocation` bei jeweils einheitlichem Subtyp innerhalb einer Gruppe. Die vollständigen Ledger-Felder und Zeilenvorkommen bleiben im Detailbericht. Identische Ledger-IDs mit identischem Inhalt in überlappenden Dateien zählen einmal. Widersprüchliche Varianten bleiben offen.

Das Replay startet je gebundenem Bereich mit dem separat belegten Bestand zum gemeinsamen UTC-Schnitt. Der bestehende Kraken-Saldenpfad bestimmt die Reihenfolge auch bei identischer Sekunde. Jede zugelassene Gruppe bewegt pro Paar die Quelle und das Ziel genau einmal. Alle Paarwirkungen werden erst nach vollständiger Prüfung der Gruppe in die Vorschau übernommen. Die Vorschau erzeugt null Käufe und null externe Cashflows. Für Krypto verwendet sie das bestehende FIFO-Replay mit belegten Anschaffungsdaten, Lotidentitäten, Restmengen und bekannter EUR-Basis. Unbekannte Basis bleibt `null`. Fiat läuft als native Mengenvorschau im eigenen Quellbereich. Wechselkurse und EUR-Bewertung bleiben offen.

Interne `FEE`-Credits ohne eigene Gebührenlast sind als Quellenmitglieder sichtbar. Ihre laufenden Salden bleiben Quellenbeobachtungen. Handelsbeine können separat auf ihre Rollen geprüft werden und liegen außerhalb der Transferprojektion. Weder die Handelsrolle noch der erste errechnete Ledger-Saldo belegt eine fehlende Spot-Eröffnung oder eine lückenhafte Credit-Historie. Echte, unbekannte oder widersprüchliche Gebühren bleiben offen. Die Vorschau verrechnet Credits weder mit Handelsgebühren noch als Cashabgang. Für MATIC→POL und FTM→S gilt der gesonderte Vertrag aus dem Arbeitsplan. Eine Tokenpaarung allein aus Ticker, Menge oder Zeitpunkt ist ausgeschlossen.

## Erstursache und abhängige Gruppen

- `groups` enthält den strukturellen Quellenstatus und den Replaystatus getrennt. `source-proved` belegt Paar und Referenz. `projected` setzt zusätzlich gesicherte Anfangs-, Zwischen- und Endsalden für alle Beine voraus.
- `blockingStreams` zeigt pro Wallet, Rohasset und Unterklasse den ersten offenen Vorgang im Fenster. Bei unbewiesener Reihenfolge erscheinen die betroffenen zeitgleichen Referenzen gemeinsam. `primaryCauses` zeigt den Ursprung, etwa einen offenen Quellvorgänger oder `start-evidence` für einen fehlenden oder widersprüchlichen Startbeleg.
- Ein Handelsvorgänger wird als `outside-transfer-scope` zurückgehalten. `feeEvidence` weist beobachtete Gebühren separat aus. Eine ausgewiesene Gebühr im eigenen Asset ist `declared`, eine unbekannte oder nicht aus der Zeile abgleichbare Gebühr `unresolved`. Beide schließen eine Gebührenprojektion aus. `creditCoverage: observations-only` kennzeichnet eine rein beobachtete Credit-Historie.
- `startEvidence` zeigt einen fehlenden Positionsbezug oder unabhängig unbestätigten Start auch dann separat, wenn ein Vorgänger bereits außerhalb des Laborumfangs liegt. Die erste rechnerische Vorbestandsbeobachtung dient dem Vergleich mit dem unabhängigen Beleg.
- `dependentGroups` verweist separat auf diese Ursachen. Ein später lokal passender Saldo hebt einen offenen Vorgänger nicht auf. Der letzte gesicherte Stand bleibt für den betroffenen Bereich erhalten. Eigenständig belegte Bereiche laufen weiter.
- `streams` weist die Mengenabdeckung getrennt von FIFO und Bewertung aus. `no-observed-gap-in-window` beschreibt das geprüfte Eingabefenster. Ein unabhängig ausgewiesener absoluter Endsaldo, vollständige Exportabdeckung und historische Einstandswerte brauchen eigene Belege.

## Lokaler Originalabgleich

Die CLI liest lokale Dateien und gibt JSON auf der Standardausgabe aus. Standardmäßig erscheinen nur Zähler und Ursachencodes. Mit `--details` bleiben auch die Quellenmitglieder mit Referenz und Zeilenvorkommen nachvollziehbar. Die Detailausgabe kann private Daten enthalten und gehört in die lokale Arbeitsumgebung des Validators. Eingabedateien und Portfolio bleiben schreibgeschützt.

```sh
node tools/lab/kraken-transfer-audit.mjs --start '2021-01-01T00:00:00+01:00' /lokal/kraken-ledger.csv
node tools/lab/kraken-transfer-audit.mjs --start '2021-01-01T00:00:00+01:00' --details \
  --portfolio /lokal/belegter-foliolab-stand.json --window /lokal/prueffenster.json \
  /lokal/kraken-ledger.csv
```

Der eingeschlossene Stichtag `start` in CLI oder Fenstermanifest enthält eine explizite Zeitzone. Für den Krypto-Start am 1. Januar 2021 um 00:00 Uhr in `Europe/Vienna` ist die erste eingeschlossene Kraken-Sekunde `2020-12-31 23:00:00` UTC. Ältere Zeilen zählen weder zu Buchungsvorschlägen noch zu offenen Restfällen. Eine offene Referenz mit einem aktuellen Bein über der Grenze bleibt ein aktueller Grenzfall. Das Krypto-Fenster gilt auch für die zugehörigen Fiat-Startbestände. Der allgemeine Flatex-Import hat einen eigenen Vertrag.

Das Fenstermanifest benennt `through` inklusiv in nativer UTC-Notation. Für bestehende Labortests lässt sich alternativ ein exklusiver UTC-Start `after` angeben. `bindings` enthält pro Quellenbereich die exakten Ledger-Felder `asset`, `wallet` und `subclass`, die `positionId` des belegten FolioLab-Stands und den unabhängig bestätigten `startExact` als Dezimalstring. Für eine Eröffnung am Starttag kann der Validator ihren separat belegten Zeitpunkt als `openingAt` mit Zeitzone angeben. Das Backup benötigt eine datierte Eröffnung und zur Grenze abgeschlossene eigene Vorgeschichte. Ein undatierter Ereignistag reicht an einem untertägigen Schnitt nicht aus. Ein fehlender oder widersprüchlicher Start bleibt offen. Restmenge und bekannte oder unbekannte Basis bleiben getrennt. Spätere Salden allein begründen keinen neuen Schnitt.

Den Detailbericht lokal je echter Referenz, Ledger-ID und Quellenbereich gegen den unabhängig aus Originalen berechneten Sollsatz vergleichen. Je Bein gilt `Vorbestand + signierter Betrag − Gebühr = Folgesaldo`. Dabei native Menge, FIFO-Einstand und Bewertung getrennt vergleichen. Der Quellencheck kann vollständige Gruppen aus dem Originalexport ausweisen, auch wenn der Replay für die betreffenden Streams keine belegte Vorgeschichte hat. Die Zahl strukturell vollständiger Gruppen oder ihrer Folgebefunde ist keine Zusage zusätzlicher Journalbuchungen.

## Reproduzierbare synthetische Prüfungen

```sh
node --test tests/ap43-rd5-kraken-transfer-lab.test.mjs
```

Die Tests verwenden die vorhandene UH05-Oracle und künstliche Gegenproben. Sie prüfen Mehrfachbeine, beide Richtungen, identische Zeiten mit eindeutigem oder mehrdeutigem Pfad, fehlendes Gegenbein, wiederholte und widersprüchliche Ledger-IDs, den ersten offenen Vorgänger, später lokal passende Salden, unabhängige Bereiche, Fiat in Stückwährung und einen FIFO-Teiltransfer mit exaktem Rest. Die Stichtagsprobe verwendet Zeilen auf beiden Seiten des Jahreswechsels und eine Eröffnung ohne bekannte Basis. Die CLI-Tests vergleichen die Eingaben vor und nach dem Lauf bytegenau. [Laborproben](../../tests/ap43-rd5-kraken-transfer-lab.test.mjs)
Die zusätzlichen Tests prüfen nach kompaktem und vollständigem Restore die FIFO-Rückrichtung in derselben Sekunde, eine geänderte Referenz nach regulärem Kraken-Import und den Schutz einer bereits zurückgenommenen Gruppe. Auch ein älteres Backup ohne AP03-Links wird mit erhaltenen Journalbelegen geprüft.
