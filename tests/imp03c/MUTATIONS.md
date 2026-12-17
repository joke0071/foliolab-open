# IMP03c · Mutationsnachweis

Vorher wurden 22 von 36 Mutationen erkannt. Jetzt sind es 34 von 36. Alle zehn vorgegebenen Lücken sind geschlossen. Von den vier offenen Fragen liefern zwei weitere Tests beobachtbare Unterschiede.

Jede Zeile verwendet einen frischen Klon von 2b9f921. Alle 36 Ersetzungen stimmen mit der Auditliste überein. Pro Mutation wurde der bezeichnete Ausdruck genau einmal verändert und die geänderte Datei mit Node syntaktisch geprüft. Der Kontrolllauf prüft 14 Fälle vor dem Eingriff und nach bytegenauer Wiederherstellung. **14 → 14** bezeichnet die bestandenen Kontrollen auf diesen beiden unveränderten Zuständen.

Die Spalte „Heute“ nennt die erste wirksame Testgruppe. Für jede Mutation liefen alle 194 Node-Fälle aus IMP03c und die 30 bisherigen IMP-Tests. Für jeden Überlebenden dieser Stufen lief zusätzlich die gesamte reguläre Suite. Der frühere Audit ist in „Vorher“ wiedergegeben. IMP steht für die bestehenden IMP-Tests, Projekt für die übrige Suite. „Neu rot“ zählt nur Fehlschläge der 107 grünen IMP03c-Tests. Weder weiterhin rote Tests noch abweichende oder überraschend grüne offene Fälle zählen als Erkennung. Die separate Browserprüfung gehört nicht zur Node-Mutationsserie.

| ID | Ort unter src/ | Vorher | Heute | Neu rot | Kontrolle | Aussage |
|---|---|---|---|---:|---|---|
| M01 | shared-import.js:378 | überlebt | IMP03c | 1 | 14 → 14 | M01 · generisches RESERVE würde EUR |
| M02 | shared-import.js:378 | Projekt | Projekt | 0 | 14 → 14 | EUR/USD-Gebühr der Gruppe verliert den Fremdwährungsbeleg |
| M03 | model.js:153 | überlebt | IMP03c | 1 | 14 → 14 | M03 · fehlender Name führt zur Ablehnung in createImportedEURCash |
| M04 | model.js:154 | IMP | IMP03c | 2 | 14 → 14 | M03 · EUR-Symbol fehlt |
| M05 | native-wallet-import.js:34 | IMP | IMP03c | 1 | 14 → 14 | I3 · Bittr erhält keine einheitliche Cash-Position |
| M06 | shared-import.js:1249 | überlebt | überlebt | 0 | 14 → 14 | Bitpanda-EUR-Aufruf fachlich äquivalent |
| M07 | shared-import.js:370 | überlebt | IMP03c | 5 | 14 → 14 | C1 · Kraken greift auf manuelle LINK-Position zu |
| M08 | asset-registry.js:15 | überlebt | IMP03c | 1 | 14 → 14 | C2 · CSV-Kette ethereum statt evm:1 |
| M09 | shared-import.js:139 | überlebt | IMP03c | 1 | 14 → 14 | C2 · provisorischer Ledger-Schlüssel statt nativer Kette |
| M10 | import-identity.js:488 | IMP | IMP03c | 17 | 14 → 14 | L6 · MATIC-Eingang, fehlende Kette als undefined |
| M11 | import-identity.js:488 | IMP | IMP03c | 1 | 14 → 14 | L6 · MATIC mit separaten Eingängen kann nicht auszahlen |
| M12 | native-wallet-import.js:23 | IMP | IMP03c | 1 | 14 → 14 | L6 · MATIC-Abgang trotz leerer Identität blockiert |
| M13 | native-wallet-import.js:23 | IMP | IMP | 0 | 14 → 14 | IMP03b · legitimer XRP-Abgang ohne Coin-ID blockiert |
| M14 | native-wallet-import.js:23 | IMP | IMP | 0 | 14 → 14 | IMP03b · ADA/DOT ohne ID zum Abgang zugelassen |
| M15 | shared-import.js:310 | IMP | IMP | 0 | 14 → 14 | IMP03b · Folgedatei mit anderem Produkt verliert Schutz |
| M16 | shared-import.js:310 | Projekt | Projekt | 0 | 14 → 14 | AP03 · gebundenes Bitpanda-Produkt bei Wiederholung blockiert |
| M17 | shared-import.js:1201 | überlebt | IMP03c | 1 | 14 → 14 | M17 · HBAR trotz manueller ID ohne Bestätigung gebucht |
| M18 | shared-import.js:1196 | IMP | IMP | 0 | 14 → 14 | IMP03b · registrierte Fremd-ID akzeptiert |
| M19 | shared-import.js:1196 | IMP | IMP | 0 | 14 → 14 | IMP03b · registrierter Ticker trotz fremder ID akzeptiert |
| M20 | shared-import.js:1213 | IMP | IMP03c | 1 | 14 → 14 | M17 · Entscheidungszwang bei unbekannter Position fehlt |
| M21 | shared-import.js:1248 | IMP | IMP03c | 1 | 14 → 14 | E1 · manuelle Spot-ID geht bei Earn verloren |
| M22 | shared-import.js:1248 | IMP | IMP | 0 | 14 → 14 | IMP03b · manuelle Earn-Identität geht verloren |
| M23 | shared-import.js:1229 | überlebt | IMP03c | 1 | 14 → 14 | M23 · fremder manueller Earn-Name zur Auswahl angeboten |
| M24 | shared-import.js:1208 | IMP | IMP03c | 2 | 14 → 14 | E1 · bestehendes Spot bei neuer Earn-Bewegung gesperrt |
| M25 | shared-import.js:1208 | IMP | IMP | 0 | 14 → 14 | IMP03b · gleichlautende Produktkürzel nicht abgefangen |
| M26 | shared-import.js:1209 | IMP | IMP03c | 1 | 14 → 14 | M32 · gesetzte Zielbindung schützt zweites Produkt nicht mehr |
| M27 | shared-import.js:1233 | IMP | IMP | 0 | 14 → 14 | IMP03b · falsche Earn-Kontowahl akzeptiert |
| M28 | shared-import.js:384 | IMP | IMP03c | 3 | 14 → 14 | T1 · fehlende kanonische ID nach Restore |
| M29 | shared-import.js:1192 | überlebt | IMP03c | 1 | 14 → 14 | M29 · unzulässige Spot-Auswahl für Stock-Stake |
| M30 | shared-import.js:270 | überlebt | IMP03c | 1 | 14 → 14 | M30 · zurückgenommene Bindung ergibt position-open statt new |
| M31 | shared-import.js:1229 | überlebt | IMP03c | 1 | 14 → 14 | M31 · reserviertes Spotkonto zur Earn-Wahl angeboten |
| M32 | shared-import.js:1230 | überlebt | überlebt | 0 | 14 → 14 | Vorgelagerte Bindungsprüfung macht zweite Sperre redundant |
| M33 | shared-import.js:378 | IMP | IMP | 0 | 14 → 14 | IMP01 · Flatex-EUR-Felder weichen ab |
| M34 | native-wallet-import.js:23 | überlebt | IMP03c | 1 | 14 → 14 | M34 · XRP-Abgang trotz Symbol OTHER gebucht |
| M35 | asset-registry.js:20 | Projekt | IMP03c | 1 | 14 → 14 | M35 · sAVAX und AVAX mit derselben Preis-ID |
| M36 | shared-import.js:126 | überlebt | IMP03c | 1 | 14 → 14 | M36 · Zugriff auf rows des fehlgeschlagenen Dokuments |

## Vier Untersuchungen

- **M06 · fachlich äquivalent im untersuchten Aufruf.** Bei neuem Bitpanda-Eurogeld sind Art, Name, Symbol, Währung, Preis 1 und Verwaltung durch Buchungen bereits durch den Aufrufer festgelegt. Die abweichende Verzweigung in shared-import.js:1249 übergibt dieselben wirksamen Felder an createPosition wie die Factory in model.js:153. Eine undefinierte Coin-ID ändert das EUR-Ergebnis nicht. Vorschau, Buchung, Restore, kanonisches Listing und Wiederimport sind gleich. Das ist keine Aussage über beliebige künftige Factory-Änderungen.
- **M29 · nachgewiesene Testlücke.** Bei manuell vorhandenem Ethereum und einer als Stock deklarierten Stake-Zeile verbietet die gültige Logik die Spot-Auswahl. Ohne die Klassenprüfung erscheint die Option spot. Beide Varianten buchen null. Nur die Prüfung der Entscheidung erkennt den Unterschied.
- **M31 · nachgewiesene Testlücke.** Der ursprüngliche Test mit Spot-Auswahl alleine erkennt die Mutation nicht. In der ergänzten Sequenz trifft ein als Stock deklarierter ETH-Reward vor einem ETH-Stake auf eine manuelle ETH-Position im Spotkonto ohne Coin-ID. Der Mutant bietet dieses Konto als Earn-Ziel an. Das Original weist die Inkompatibilität aus. Auch hier reicht die Buchungsanzahl als Nachweis nicht aus.
- **M32 · redundante Schutzbedingung auf dem vorliegenden Pfad.** Für eine Earn-Gegenposition müssen der Spot-Parameter fehlen und die einzige verwandte Position als Earn infrage kommen. Ohne gespeicherte Zuordnung beendet eine bereits gebundene verwandte Position den Pfad zuvor in shared-import.js:1208–1210. Mit gespeicherter Zuordnung ist die Ziel-ID gesetzt oder der Aufruf bereits abgewiesen. Die zweite Sperre in Zeile 1230 kann deshalb für gültige Bindungen keinen weiteren Unterschied bewirken. M26 entfernt die frühere Sperre und wird durch die M32-Kontrolle erkannt.

## Nachweise lesen

Die Ersetzungen stehen in [mutations.json](mutations.json). Das ZIP enthält unter `protokolle/mutations/Mxx/` je einen Diff, Syntaxprotokoll, Testausgaben und result.json mit den SHA-256-Werten vor, während und nach dem Eingriff. Leere Syntax- und Restore-Protokolle entstehen bei erfolgreicher Prüfung ohne Konsolenausgabe. Für die zwölf neu erkannten Mutationen prüft der Runner die erwartete abweichende Beobachtung ausdrücklich. Bei M03 und M36 gehört die konkrete Ausnahme im geprüften Anwendungsaufruf zur Assertion. Ein Fehler beim Laden des Moduls oder ein Timeout bricht die Serie ab. Bei M07 ist die Verletzung die Gleichheit von Ziel und ausgeschlossener manueller ID beim Ungleichheitstest.
