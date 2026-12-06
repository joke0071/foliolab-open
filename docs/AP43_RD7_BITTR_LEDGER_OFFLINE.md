# AP43.RD.7 · Offline-Abgleich für Bittr und Ledger Live

**Labor zur Review auf Main `34987763443bb19096b83eb5e92e52635fbafa3f` (SW478).**
Die Freigabereihenfolge bleibt RD.4 → RD.5 → RD.6 → RD.7. Der reguläre
Picker, der Wallet-Scan und die Speicherpfade verwenden den Laborcode nicht.
[Plan, RD.7 in #537](https://github.com/joke0071/foliolab-open/blob/f7c0e83649a7c04b574478e8a6cc9dbd776dc293/docs/AP43_CSV_IMPORT_RELIABILITY.md#sequenzieller-arbeitsplan)

## Öffentliche Gegenprobe

```sh
node --test tests/bittr-ledger-offline.test.mjs
```

Der Test führt neue synthetische CSV-Bytes über `inspectCSVBytes` und den
regulären Picker-/Drop-Planer `planBookingFileSelection` mit
`{accounts: {}, transfers: {}}`. Ein vollständiges Bittr-/Ledger-Paar ergibt
vier Buchungsentwürfe und eine Transferzuordnung. Eine unabhängige bestätigte
Ledger-Auszahlung mit leerem Gebührenfeld setzt denselben Picker-Entwurf auf
null. Der Laboraufruf ordnet dieselbe belegte Kaufkorrespondenz zu und weist
die fehlende Gebühr getrennt aus.

Die Tests prüfen den CLI-Aufruf, die Wiederholung und unveränderte
Quellidentitäten sowie den bestehenden Backup-/Restore- und Undo-Vertrag des
Pickers. Der Laboraufruf erhält ausschließlich CSV-Bytes. Ein leerer Bestand,
eine ungebundene Wallet, eine nachweisgebundene Wallet und eine veraltete
Bindung liefern deshalb für dieselben Dateien denselben Bericht.

## Lokaler Validator

Aus dem Repository-Stamm mit Node ≥ 20 in einer netzisolierten Umgebung:

```sh
node tools/bittr-ledger-offline.mjs "$RD7_PRIVATE_DIR/Bittr.csv" "$RD7_PRIVATE_DIR/Ledger.csv" > "$RD7_PRIVATE_DIR/rd7-report.json"
```

Der CLI liest 1 bis 20 native CSV-Dateien bis je 2 MB und liefert JSON über
stdout. Die einzige Ausgabedatei im Beispiel entsteht durch die
Shell-Umleitung. Der Exitcode 0 bedeutet, dass die Dateien lesbar waren.
Offene Fälle stehen im Bericht. Exitcode 2 meldet einen Lesefehler oder
mindestens eine Datei unter `fileFindings`. Bei einer teilweise lesbaren
Auswahl enthält der JSON-Bericht weiterhin die Befunde der lesbaren Dateien.
`inputIndex` ist nullbasiert und bezieht sich auf die Eingabereihenfolge.

Ein Validator kann direkt `reviewBittrLedgerOffline(inputs)` aus
[`tools/bittr-ledger-offline.mjs`](../tools/bittr-ledger-offline.mjs)
aufrufen. Die Eingaben sind `Uint8Array` oder `ArrayBuffer`. Die Funktion
liefert ein JSON-kompatibles Objekt mit `version: 1` und
`writeEnabled: false`. Bericht, Quelldateien und Abgleich mit dem zuvor
fixierten Referenzmanifest bleiben lokal. Der Bericht enthält abgeleitete
Quellidentitäten und finanzielle Werte für den privaten Vergleich.

| Berichtsfeld | Vergleichseinheit |
| --- | --- |
| `purchases` | Ein Bittr-Kauf je nativer Beleg-ID. Fiat-Gesamtaufwand und EUR-Servicegebühr stehen getrennt neben Brutto, Bittr-Mininggebühr und Netto in Satoshi. |
| `ledger` | Native Beobachtungs-ID und quellgebundener Scope aus der Ledger-Exportidentität. `incomingSats` verlangt einen bestätigten, sauberen Bitcoin-Eingang. Die angegebene Gebühr bleibt eine separate Beobachtung. |
| `correspondences` | Eine Beziehung je Bittr-Beleg-ID zum Ledger-Eingang mit dessen unveränderter Beobachtungs-ID und Scope. Mehrere Bittr-Käufe einer gemeinsamen Auszahlung erhalten je eine Beziehung zum selben Eingang. |
| `openPurchases` | Zurückgehaltene Bittr-IDs mit Ursache. Der Vergleich nutzt die vollständige TXID und die exakte Netto-Summe. Bei konkurrierenden BTC-Eingängen bleibt die Beziehung offen, auch wenn nur einer dieselbe Menge hat. |
| `fees`, `feeFindings` | Eigenständige Gebührenbeobachtungen mit Ledger-Quellbeleg und offene Gebührenrollen. Eine positive Angabe an einem fehlgeschlagenen Vorgang braucht einen separaten bestätigten Gebührenbeleg. Ein bestätigter Abgang und eine bestätigte Gebührenzeile mit gleicher TXID, Scope und Gebühr werden gemeinsam als eine Beobachtung ausgewiesen. |
| `outsideWindow` | Ältere Quell-IDs mit Wiener Kalendertag. Der Abgleich beginnt am 1. Januar 2021 00:00 Europe/Vienna, entsprechend 31. Dezember 2020 23:00 UTC. |

Satoshi werden als exakte Ganzzahlstrings ausgegeben. Schon ein Satoshi
Differenz hält die Zuordnung offen. Ein positiver Eingang von einem Satoshi
kann bei sonst vollständigem Beleg zugeordnet werden. Ein gleicher Betrag
bei abweichender TXID und ein nicht bestätigter Eingang reichen nicht.
Wiederholte unveränderte Exporte ergeben dieselben Beziehungen. Identische
Ledger-Zeilen innerhalb desselben Exports bleiben mangels Ausgabe-Locator
mehrdeutig.

Kaufzeitpunkt, Versand und Wallet-Bestätigung sind getrennte Evidenzstadien.
Der Bericht gibt die Kalendertage der jeweiligen CSV-Quellen an. Der
Versandzeitpunkt bleibt ohne eigenen Beleg offen. Die Auszahlung verbindet
die Kaufzeilen über die native TXID mit dem Ledger-Quellbeleg. Jede Kaufzeile
behält ihren eigenen Mining-Abzug. Die Gesamtgebühr einer Sammelauszahlung
oder eine spätere CPFP-Gebühr liefert keinen individuellen Kaufabzug.

Für die private Abnahme die ausgegebenen Beziehungen mit den vorab einzeln
belegten Zuordnungen aus dem eingefrorenen Exportfenster vergleichen und
offene Fälle prüfen. Spätere Anbieterbelege bleiben außerhalb des Nenners.
Die native Bittr-Formatprüfung arbeitet auf Dateiebene. Der Abgleich kann nur
die ausgewählten Quellen beurteilen. CSV enthält keine verifizierbare
Chain-Historie, keinen nativen Ausgabe-Locator und keinen Eigentums- oder
Signaturnachweis. Der Report erzeugt keine Buchungen, Transfers, Cashflows,
Lots oder Gebührenbuchungen. Die Live-Abstimmung in beiden Reihenfolgen und
die fachliche Freigabe sind separate Abnahmeschritte.
