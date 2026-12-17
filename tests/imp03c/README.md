# IMP03c · Regressionen der Importlogik

**Prüfstand** `2b9f921af8cbfab5a2a2eec21a5d7ccdb0fa502e` auf `imp03/crypto-resolver`, Git-Baum `88c2198e6a808359a9ffd2b0908e44a314eefdb6`. Der Ausgangsstand des Vergleichs ist `ec43fbe4bea38d8baf932ecf5c7055d8c08decc5`. Der Importer bleibt gesperrt. Dieses Paket enthält ausschließlich Tests und Prüfdokumentation.

- [Einzelfälle und Zuständigkeiten](MATRIX.md) enthält den genauen Namen, die Herkunft der Daten und den Status jedes Tests.
- [Mutationsnachweis](MUTATIONS.md) enthält die Ergebnisse für alle 36 Änderungen. Die Eingriffe sind in [mutations.json](mutations.json) als ID, Datei, Zeile, Originalausdruck, Ersetzung und frühere Erkennung erfasst.
- Die IDs der ursprünglichen Prüfungen stammen aus dem Verifikations-Audit vom 17.12.2026. SHA-256 des verwendeten Audit-ZIP ist `213cfd47512d707be1030ff96bd9addbfdbe5f822b298af8e042cd98f99380a4`. Es ist zur Ausführung nicht erforderlich.

## Ausführung

Im Stamm der Arbeitskopie mit Node 24, npm, Git, Python 3.10+ und tar ausführen. Für den Browserlauf sind das Node-Modul Playwright und Chromium nötig. Die lokale Git-Historie muss den Basiscommit für das Cache-Gate und den Browserlauf enthalten. Vorab lässt sich das mit `git cat-file -e ec43fbe^{commit}` prüfen. Ein fehlender Commit ist ein Infrastrukturfehler.

```bash
npm run check
npm test
node --test tests/imp03c.test.mjs
node tests/imp03c/run.mjs guards
node tests/imp03c/run.mjs open
node tests/imp03c/run.mjs all
CHROMIUM=/usr/bin/chromium node tests/imp03c/browser.mjs
python3 tests/imp03c/mutations.py ../imp03c-mutationen
```

Die Befehle mit bekannten Fehlschlägen einzeln starten. Für den Browser kann `CHROMIUM` auf eine andere lokale Installation zeigen oder bei einer Playwright-Installation mit eigenem Chromium entfallen. Der Server lauscht nur auf einer freien Loopback-Adresse. Für die Mutationsergebnisse ein neues Verzeichnis wählen. Die vollständige Serie kann mehrere Minuten dauern.

| Lauf | Erwartete Beobachtung auf dem Prüfstand | Exit |
|---|---|---|
| Bestehende Suite vor Hinzufügen der Tests | 2.232 bestanden | 0 |
| Reguläre Suite nach Hinzufügen | 2.339 bestanden, davon 107 neue | 0 |
| guards | 11 übernommene und 3 weitere Kontrollen bestanden | 0 |
| open | 87 offene Fehler, jeder mit eigener Assertion | 1 |
| all | 194 Prüfungen, davon 107 bestanden und 87 offen | 1 |
| browser.mjs | 2 offene Chromium-Fälle | 1 |

Das ursprüngliche Audit stellt 48 der 194 Node-Fälle. Davon sind 14 grün und 34 rot. Von den 135 weiteren Fällen zusätzlich zu den 48 und den elf Kontrollen sind 82 grün und 53 rot. Mehrere Varianten können dieselbe Fehlerursache haben. Die Browserläufe werden getrennt gezählt.

## Grün und offen trennen

`catalog.mjs` lädt die Fälle. `register.mjs` verbietet doppelte Namen. Die reguläre Node-Suite registriert alle Prüfungen außerhalb von `open.json`. Der Diagnosebefehl ohne Argument führt alle registrierten Prüfungen aus. Er schreibt eine JSON-Zeile pro Fall und eine Summenzeile. Die Tests rufen dieselben öffentlichen Anwendungsfunktionen auf, unabhängig vom Lauf.

Die Liste offener Fehler enthält nur die Signatur der beobachteten Assertion. Die Signatur umfasst Stelle, Operator und einen Kurz-Hash der beiden verglichenen Werte. Sie dient der Diagnose und kann keine rote Assertion grün machen. Ein anderer Fehler an derselben Stelle mit denselben Vergleichswerten ist über die Signatur allein unter Umständen nicht unterscheidbar. Deshalb enthalten die Protokolle auch Fehlermeldungen und Stacktraces. Änderungen an Testzeilen können einen neuen Abgleich erfordern.

| Status | Bedeutung |
|---|---|
| PASS | Fachliche Assertion bestanden |
| OPEN | Bekannte Assertion weiterhin rot, Exit 1 |
| XPASS | Bisher offener Test besteht, Exit 2 |
| NEW | Bisher grüner Test schlägt fehl, Exit 2 |
| CHANGED | Andere Fehlerursache oder andere Signatur im offenen Fall, Exit 2 |

Unerwartete Zustände haben Vorrang. Defekte Importe, doppelte Testnamen und fehlende Definitionen brechen sichtbar ab. Es gibt keine Skip- oder TODO-Markierung. Die beiden Chromium-Prüfungen laufen unabhängig und melden ebenfalls OPEN, XPASS oder CHANGED. Bei einem Fehler in der Testumgebung sind die Meldungen zu prüfen, der Exitcode allein genügt nicht.

Nach einer Korrektur den XPASS einzeln fachlich bestätigen, den Eintrag aus `open.json` entfernen und die Matrix nachführen. Damit wird derselbe unveränderte Test in `npm test` aufgenommen. Bei den Browserfällen nach einer Korrektur die entsprechende Erwartung im separaten Browser-Runner auf einen regulären erfolgreichen Lauf umstellen. Derzeit gibt es keine Änderung am CI-Workflow.

## Prüftiefe und Grenzen

**L6.** Für BTC, ETH, ADA und MATIC laufen je 31 Prüfungen. Die vier Schreibvarianten identisch, Ticker, Hex-Hash und beides durchlaufen je sieben Abläufe. Diese prüfen gemeinsame Auswahl, vertauschte Reihenfolge einschließlich Dateinamen, Folgeimporte mit und ohne Wiederherstellung, erneuten Import eines gespeicherten Eingangs, FIFO vor einem Abgang sowie einen separaten Abgang nach Restore. Hinzu kommen zwei Mengenkonflikte und ein Positivfall mit verschiedenen Transaktionen je Asset. Ein gültiger Eingang über 3 kann einen Abgang über 4 ohne weitere Deckung nie finanzieren. Eine Kollision darf offenbleiben oder genau einen belegten Eingang liefern. Zwei verifizierte Eingänge über je 3 dürfen nach dem Abgang den Saldo 2 ergeben. Der Test prüft dafür unabhängige Herkunft, FIFO und Duplikaterkennung. Zwei weitere Prüfungen unterscheiden Base58-Kennungen. Insgesamt bestehen 73 von 126 L6-Fällen.

**Zusätzliche Beobachtungen gegenüber den 48 Fällen.** 48 weitere rote L6-Varianten betreffen den bereits bekannten Kollisionsfehler. Dazu gehören die bestätigten BTC- und ETH-Fälle, gemeinsame Abweichungen, vertauschte Dateien, zusätzliche FIFO-Lots vor dem Abgang, eine Überdeckung nach Backup und ein abweichender Betrag bei gleichwertiger Hex-Schreibweise. Identische Zeilen und die getesteten sukzessiven Einzelimporte ohne vorherige Doppelbuchung bleiben geschützt. K1 und K2 liefern vier zusätzliche rote Fälle ohne Restore. Sie bestätigen, dass der Fehler in der Kraken-Zuordnung bereits im laufenden Modell vorliegt. Die Wiederherstellung ist keine notwendige Bedingung.

**Vergleich L6 über die Git-Stände.** Der Zusatzlauf im Prüfarchiv (`python3 protokolle/ledger-compare.py`, aus dem Repo-Stamm) nutzt beide Git-Archive getrennt und prüft je 126 Fälle mit demselben Testcode. Die folgende Tabelle gilt nur für den gemeinsamen Import mit geänderter Ticker- oder Hex-Schreibweise. „Grün“ ist kein Beleg dafür, dass der Eingang in anderen Abläufen eindeutig ist.

| Asset | ec43fbe | 2b9f921 |
|---|---|---|
| BTC | rot | rot |
| ETH | rot | rot |
| ADA | grün | rot |
| MATIC | grün | rot |

Über alle L6-Varianten verteilen sich die Ergebnisse auf 83 grün und 43 rot in der Basis sowie 73 grün und 53 rot im Ziel. Je sechs Varianten für ADA und MATIC kippen von grün auf rot. Umgekehrt gelingen im Ziel zwei vorher blockierte Abgänge bei wirklich unabhängigen Eingängen. Besonders relevant für die Fehlersuche ist die Trennung von Eingang und Abgang. Schon die Basis bucht bei ADA und MATIC in den betroffenen Überlappungen zwei Eingänge und erhält nach Restore 6 statt 3. Der später separat eingereichte Ausgang wird dort blockiert. Im Ziel wird er akzeptiert und lässt 2 stehen. Bei der Kombination 3 und 5 mit gleichwertigen Hex-Kennungen führt der Ausgang im Ziel sogar zum falschen Restbestand 4.

**N1 · P2 · IMP03d.** Ein zusätzlicher L6-Fall betrifft die Netzwerksemantik. Zwei synthetische, Base58-kodierte 64-Byte-Werte aus 63 führenden `1` und dem letzten Zeichen `A` bzw. `a` landen in `journalEntries[].importTransfer.hash` mit identischer Kleinschreibung. Beide Eingänge werden gebucht. Der positive Vergleich `G` und `g` bleibt unterscheidbar. Die Hex-Erkennung in `src/import-identity.js` bei `importTransactionHash` erhält keinen Netzwerkkontext. Das Beispiel prüft die Darstellungsgrenze. Es belegt weder gültige signierte Netzwerktransaktionen noch einen doppelten realen Transfer.

**Identität und Buchung.** Die Prüfkette verwendet synthetische CSV-Dokumente, Vorschau, Buchungsplan, Journal, FIFO-Replay, Backup und Restore, soweit der Pfad dies zulässt. Quellenprüfungen, die vor einer Buchung enden, sind separat benannt. Bei T2 wird die tatsächliche Wahl im Vorschlag ausgeführt, falls sie angeboten wird. T3 vergleicht intakte gespeicherte Zuordnungen, Kosten und Lots nach erneutem Import. L7 nutzt die SOL-Gebühr jeweils bestätigt und fehlgeschlagen. K1/K2 vergleichen gemeinsame und sukzessive Eingaben. Eingriffe in synthetische Altbestände sind in der Matrix kenntlich gemacht. Es werden keine privaten Dateien, aktuellen Kurse oder externen Markt-APIs benötigt.

**Browser.** Der PWA-Test installiert die Basis mit aktivem Service Worker, wechselt unter derselben Origin auf den Zielstand und prüft nach Update und Reload den tatsächlich geladenen ADA-Resolver. Ein eigener frischer Kontext vergleicht den uncachierten und den frisch installierten Zustand. Der Bitpanda-Test wählt in zwei getrennten Kontexten nacheinander ETH beziehungsweise SOL über die vom Importer gelieferten Stream-Schlüssel. Die Auswahl wird nach Speichern und Reload gegen IndexedDB geprüft. Erst danach wird die eindeutige sichtbare Beschriftung verlangt. So bleibt der Nachweis über die tatsächliche Wirkung bei gleichen Beschriftungen erhalten.

## Roadmap und Hauptverantwortung

| Paket | Umfang und primär zugeordnete Auditbefunde | Abhängigkeiten |
|---|---|---|
| IMP03c | Tests und Mutationen. 16 generische Quelle und EUR-Name, 17 LINK und CSV-Kette, 18 Bitpanda-Bindungen, 19 Ledger-Symbol, 20 fehlerhaftes Dokument | Ausgangsstand IMP03b |
| IMP03d | 1 Ledger-Überlappungen, 3 Rohsymbole, 5 beschädigte Ledger-Bindungen, zusätzlich N1 | L6 und U1/U2 vor der Identitäts- und Deckungsprüfung, historische Schlüssel schützen |
| IMP03e | 4 Kraken-Unterklassen, 7 Kraken Spot/Earn | Rohsymbole aus d, interne Gebührenbelege getrennt prüfen |
| IMP03f | 9 Bitpanda-Altbindung, 10 Kraken-Abgang, 11 Ledger und Bittr, 12 Transfer/FIFO | d und e. Reine Wiederholung von neuen Bewegungen trennen, XRP-Ausnahme bewahren |
| IMP03g | 6 sichtbare Entscheidungen, 13 Tickerschreibung, 14 Earn-Namen, 15 Produktidentität | d und f, Entscheidungsschlüssel und Rohbelege erhalten |
| IMP03h | 2 Cache und Update, 8 Ledger-Netze, Gesamtprüfung | d bis g. Update unter derselben Origin und Workflow-Gate erneut ausführen |
| IMP04 | Preisstatus | Nach gesonderter Freigabe |
| IMP05 | Wertpapierklassifizierung | Nach IMP04 |

Die gemeinsame Krypto-ID, getrennte Konten und FIFO-Lots sowie die bestehende generische Symbolsuche bleiben vorausgesetzt. Es gibt keine automatische Bestandsmigration, keine Rebrand-Aliase und keine neue Entscheidung zu den bereits festgelegten Produktgrenzen.
