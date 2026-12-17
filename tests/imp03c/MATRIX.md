# IMP03c · Zuordnung der Prüfungen

Stand `2b9f921`. Alle Pfade sind relativ zu `tests/imp03c/`. Die Kombination aus Audit-ID und Testname ist eindeutig. Nummern in der Spalte Befund entsprechen dem Bericht. Für positive Kontrollen ohne eigene Befundnummer stehen Kontroll-ID und fachlich zuständiges Paket. Prioritäten für solche Kontrollen und N1 sind eine Einordnung für IMP03c.

„Defekt“ steht für einen gezielt beschädigten synthetischen Bestand. „Alt-ID“ simuliert eine leere historische Kennung. „Manuell“ bezeichnet synthetische manuelle Positionen. BP1 verwendet die vorhandene Import-API ohne Manipulation des Backups. Bei CSV-Fällen stammt der Bestand aus eingelesenen Testbelegen. PASS und OPEN beschreiben den Messstand, das fachliche Soll steht in den Assertions.

## Ursprüngliche Gegenbeispiele (48)

| Audit-ID | Datei | Testname | Daten | Befund | Prio | Paket | Stand |
|---|---|---|---|---|---|---|---|
| BP1 | bitpanda-audit.mjs | BP1 \| new ETH reward must not rely on an incompatible retained ETH → bitcoin binding | Import-API | 9 · Manuell gebundene falsche ETH-ID | P2 | IMP03f | OPEN |
| BP1 | bitpanda-audit.mjs | BP1 \| new ETH stake must not rely on an incompatible retained ETH → bitcoin binding | Import-API | 9 · Manuell gebundene falsche ETH-ID | P2 | IMP03f | OPEN |
| BP2 | bitpanda-audit.mjs | BP2 \| separate manual Bitpanda choices for two registered assets must identify the asset | UI | 6 · ETH und SOL im selben Spotkonto unterscheiden | P2 | IMP03g | OPEN |
| BP3 | bitpanda-audit.mjs | BP3 \| a manual Earn position named Ethereum has the same recognized identity as a manual Spot named Ethereum | Manuell | 14 · Earn mit vollem Namen und leerer ID | P3 | IMP03g | OPEN |
| BP4 | bitpanda-identity.mjs | BP4 \| the Bitpanda source review must not map ETH and SOL to the same position if one product code is repeated | CSV | 15 · Eine Produkt-ID für ETH und SOL in der Quellenprüfung | P3 | IMP03g | OPEN |
| BP5 | bitpanda-identity.mjs | BP5 \| mixed case registered Bitpanda ticker stETH must reach the same destination as uppercase | CSV | 13 · Gemischte Schreibweise bis zur Buchung | P2 | IMP03g | OPEN |
| BP5 | bitpanda-identity.mjs | BP5 \| mixed case registered Bitpanda ticker sAVAX must reach the same destination as uppercase | CSV | 13 · Gemischte Schreibweise bis zur Buchung | P2 | IMP03g | OPEN |
| PWA | cache-gate.mjs | PWA – cache revision gate from .github/workflows/import.yml for the full diff | PWA | 2 · Aktualisierung der ausgelieferten Anwendung | P1 | IMP03h | OPEN |
| E1 | earn-audit.mjs | E1 – first Earn after stored Spot, canonical identity | CSV | E1 · Getrennte Earn-Lots und Identität bei stake/unstake | P2 | IMP03f | PASS |
| E1 | earn-audit.mjs | E1 – first Earn after stored Spot, manual legacy identity | Alt-ID | E1 · Getrennte Earn-Lots und Identität bei stake/unstake | P2 | IMP03f | PASS |
| I1 | import-audit.mjs | I1 \| One asset, three providers, hash transfer, independent FIFO and reward | CSV | I1 · ETH getrennt bei drei Anbietern, Hash und FIFO | P2 | IMP03f | PASS |
| I2 | import-audit.mjs | I2 \| Bitpanda Spot and Earn plus Kraken and Ledger Live | CSV | I2 · Vier ETH-Positionen und getrenntes EUR-Cash | P2 | IMP03f | PASS |
| I3 | import-audit.mjs | I3 \| Bittr cash stays fiat, BTC stays separately booked | CSV | I3 · Bittr-Kaufgruppe und Ledger-BTC getrennt | P2 | IMP03f | PASS |
| I4 | import-audit.mjs | I4 \| Token principal and gas in two files, no replay of a single leg | CSV | I4 · LINK-Hauptbetrag und ETH-Gas | P2 | IMP03f | PASS |
| I5 | import-audit.mjs | I5 \| Legacy XRP without coin ID keeps original identity on restore and can replay prior receipts | Alt-ID | I5 · Alte XRP-Identität unverändert | P2 | IMP03f | PASS |
| I6 | import-audit.mjs | I6 \| Ambiguous transfer can be selected in preview, unknown choice cannot link | CSV | I6 · Kontrollierte manuelle Transferwahl | P2 | IMP03f | PASS |
| I7 | import-audit.mjs | I7 \| Explicitly incompatible XRP identity cannot fund a debit and its fee | Defekt | 11 · XRP mit falscher ID und Gebühr | P2 | IMP03f | PASS |
| K3 | kraken-bindings.mjs | K3 – stale Kraken LINK binding with conflicting CoinGecko ID cannot fund withdrawal and fee | Defekt | 10 · Auszahlung und Gebühr bei abweichender ID | P2 | IMP03f | OPEN |
| K3 | kraken-bindings.mjs | K3 – stale Kraken ETH binding with conflicting CoinGecko ID cannot fund withdrawal and fee | Defekt | 10 · Auszahlung und Gebühr bei abweichender ID | P2 | IMP03f | OPEN |
| K4 | kraken-subclass.mjs | K4 – internal cannot establish fungibility with Ledger LINK | CSV | 4 · Keine Gleichsetzung unbekannter Unterklassen | P2 | IMP03e | OPEN |
| K4 | kraken-subclass.mjs | K4 – tokenized_equity cannot establish fungibility with Ledger LINK | CSV | 4 · Keine Gleichsetzung unbekannter Unterklassen | P2 | IMP03e | OPEN |
| L1 | ledger-audit.mjs | L1 \| Confirmed ETH and AVAX networks stay separate at the same EVM address, LINK stays with ETH | CSV | 8 · ETH/LINK und AVAX bei gleicher EVM-Adresse | P2 | IMP03h | PASS |
| L2 | ledger-audit.mjs | L2 \| Conflicting restored ADA coin ID cannot be used for IN | Defekt | 11 · ADA-Bewegung bei abweichender ID | P2 | IMP03f | OPEN |
| L2 | ledger-audit.mjs | L2 \| Conflicting restored ADA coin ID cannot be used for REWARD | Defekt | 11 · ADA-Bewegung bei abweichender ID | P2 | IMP03f | OPEN |
| L2 | ledger-audit.mjs | L2 \| Conflicting restored ADA coin ID cannot be used for OUT | Defekt | 11 · ADA-Bewegung bei abweichender ID | P2 | IMP03f | PASS |
| L3 | ledger-audit.mjs | L3 \| Bittr follow-up purchase cannot use BTC position identified as Stellar | Defekt | 11 · Bittr-Kaufgruppe bei abweichender BTC-ID | P2 | IMP03f | OPEN |
| L4 | ledger-audit.mjs | L4 \| A single stETH credit shown as stETH and STETH across two CSVs cannot be credited twice | CSV | 1 · Überlappende stETH-Eingänge | P1 | IMP03d | OPEN |
| L5 | ledger-binding.mjs | L5 \| A conflicting restored Ledger binding must not spend account A for an unfunded B debit of MATIC | Defekt | 5 · Fremdes Konto als Deckungsquelle | P2 | IMP03d | OPEN |
| L5 | ledger-binding.mjs | L5 \| A conflicting restored Ledger binding must not spend account A for an unfunded B debit of ADA | Defekt | 5 · Fremdes Konto als Deckungsquelle | P2 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| Overlap changing only ticker case cannot fund MATIC OUT 4 from one IN 3 | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| Overlap changing only hash case cannot fund MATIC OUT 4 from one IN 3 | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| Overlap changing only ticker case cannot fund ADA OUT 4 from one IN 3 | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| Overlap changing only hash case cannot fund ADA OUT 4 from one IN 3 | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | OPEN |
| U1 | opaque-symbol.mjs | U1 – Ledger must not assign USDC to a different raw token code | CSV | 3 · Unicode-Rohsymbol vor Preis-ID prüfen | P2 | IMP03d | OPEN |
| U1 | opaque-symbol.mjs | U1 – Kraken must not assign USDC to a different raw token code | CSV | 3 · Unicode-Rohsymbol vor Preis-ID prüfen | P2 | IMP03d | OPEN |
| U2 | opaque-symbol.mjs | U2 – a zero-fee U+017F debit cannot spend the genuine USDC balance | CSV | 3 · Unicode-Abgang darf USDC nicht belasten | P2 | IMP03d | OPEN |
| K1 | scope-audit.mjs | K1 – separate Kraken Spot and Earn on successive imports: LINK | CSV | 7 · Spot und Earn nach Folgeimport getrennt | P1 | IMP03e | PASS |
| K2 | scope-audit.mjs | K2 – one Spot unit cannot stand in for an unknown Earn opening: LINK | CSV | 7 · Spot finanziert keinen Earn-Anfang | P1 | IMP03e | PASS |
| K1 | scope-audit.mjs | K1 – separate Kraken Spot and Earn on successive imports: XRP | CSV | 7 · Spot und Earn nach Folgeimport getrennt | P1 | IMP03e | PASS |
| K2 | scope-audit.mjs | K2 – one Spot unit cannot stand in for an unknown Earn opening: XRP | CSV | 7 · Spot finanziert keinen Earn-Anfang | P1 | IMP03e | PASS |
| K1 | scope-audit.mjs | K1 – separate Kraken Spot and Earn on successive imports: ETH | CSV | 7 · Spot und Earn nach Folgeimport getrennt | P1 | IMP03e | PASS |
| K2 | scope-audit.mjs | K2 – one Spot unit cannot stand in for an unknown Earn opening: ETH | CSV | 7 · Spot finanziert keinen Earn-Anfang | P1 | IMP03e | PASS |
| T0 | transfer-audit.mjs | T0 – ETH hash match, separate accounts and FIFO, replay is idempotent | CSV | 12 · Automatische Verknüpfung und FIFO | P2 | IMP03f | PASS |
| T1 | transfer-audit.mjs | T1 – both newly imported ETH positions must have one canonical identity after restore | CSV | 12 · Kanonisches ETH nach Restore | P2 | IMP03f | PASS |
| T2 | transfer-audit.mjs | T2 – conflicting saved ETH identity on kraken, exact hash | Defekt | 12 · Kein Transfer von Kosten über ID-Konflikt | P2 | IMP03f | OPEN |
| T2 | transfer-audit.mjs | T2 – conflicting saved ETH identity on kraken, time-only choice | Defekt | 12 · Kein Transfer von Kosten über ID-Konflikt | P2 | IMP03f | OPEN |
| T2 | transfer-audit.mjs | T2 – conflicting saved ETH identity on wallet, exact hash | Defekt | 12 · Kein Transfer von Kosten über ID-Konflikt | P2 | IMP03f | OPEN |
| T2 | transfer-audit.mjs | T2 – conflicting saved ETH identity on wallet, time-only choice | Defekt | 12 · Kein Transfer von Kosten über ID-Konflikt | P2 | IMP03f | OPEN |

## Elf Zusatzkontrollen (11)

| Audit-ID | Datei | Testname | Daten | Befund | Prio | Paket | Stand |
|---|---|---|---|---|---|---|---|
| M01 | guards.mjs | M01 \| the generic identity preview must preserve a custom cash symbol | CSV | 16 · Symbol der generischen Quellenvorschau | P3 | IMP03c | PASS |
| M03 | guards.mjs | M03 \| omitted name on the exported EUR cash factory | Factory | 16 · EUR-Standardname bei fehlendem Namen | P3 | IMP03c | PASS |
| M17 | guards.mjs | M17 \| matching generated position ID with manual coin ID but no booking must not silently claim another credit | Manuell | 18 · Generierte ID bei manueller Coin-ID | P2 | IMP03c | PASS |
| M23 | guards.mjs | M23 \| conflicting manual Earn name cannot silently qualify as a plain ETH counterpart | Manuell | 18 · Abweichender Earn-Name | P2 | IMP03c | PASS |
| M31 | guards.mjs | M31 \| a conflicting manual Spot selection is not an Earn fallback | Manuell | M31 · Spot ist keine Earn-Gegenposition | P3 | IMP03c | PASS |
| M34 | guards.mjs | M34 \| a wrong symbol on a restored XRP position must block a subsequent debit even with matching price ID | Defekt | 19 · Ledger-Symbol trotz gleicher ID prüfen | P2 | IMP03c | PASS |
| M35 | guards.mjs | M35 \| Avalanche staking receipt and principal must retain distinct asset IDs on the same network | CSV | M35 · AVAX und sAVAX bleiben eigenständig | P2 | IMP03c | PASS |
| M36 | guards.mjs | M36 \| a failed Bitpanda document must not abort source review of valid files | Dokument | 20 · Fehlgeschlagene Datei neben gültigem Beleg | P3 | IMP03c | PASS |
| M30 | guards.mjs | M30 \| retired Bitpanda evidence is retained for replay but cannot reserve a live product binding | Import-API | 18 · Zurückgenommene Quelle reserviert kein Produkt | P2 | IMP03c | PASS |
| C1 | csv-chain.mjs | C1 – Kraken cannot silently adopt a manual LINK position by price ID alone | Manuell | 17 · Manuelles LINK ohne eindeutige CSV-Kette | P2 | IMP03c | PASS |
| C2 | csv-chain.mjs | C2 – original Ledger ETH CSV chain key is evm:1, independent of the transfer network name | Manuell | 17 · ETH-Quellenbindung evm:1 über Restore | P2 | IMP03c | PASS |

## Weitere Prüfungen (135)

| Audit-ID | Datei | Testname | Daten | Befund | Prio | Paket | Stand |
|---|---|---|---|---|---|---|---|
| L7 | ledger-audit.mjs | L7 \| Confirmed SOL FEES require matching identity and debit once | CSV + Defekt | 11 · SOL-Gebühr, gültiger und beschädigter Bestand | P2 | IMP03f | PASS |
| L7 | ledger-audit.mjs | L7 \| Failed SOL FEES require matching identity and debit once | CSV + Defekt | 11 · SOL-Gebühr, gültiger und beschädigter Bestand | P2 | IMP03f | PASS |
| L6 | ledger-overlap.mjs | L6 \| BTC / identical / joint | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| BTC / identical / reversed input and lexical ordering | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| BTC / identical / successive without restore | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| BTC / identical / successive with restore | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| BTC / identical / restore before repeated receipt and OUT | CSV | 1 · Wiederimport mit wiederhergestelltem Beleg | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| BTC / identical / overlap before OUT / FIFO | CSV | 1 · Keine zusätzlichen FIFO-Lots vor dem Abgang | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| BTC / identical / overlap then restore and separate OUT | CSV | 1 · Keine fiktive Deckung nach Restore | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| Overlap changing only ticker case cannot fund BTC OUT 4 from one IN 3 | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| BTC / ticker case / reversed input and lexical ordering | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| BTC / ticker case / successive without restore | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| BTC / ticker case / successive with restore | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| BTC / ticker case / restore before repeated receipt and OUT | CSV | 1 · Wiederimport mit wiederhergestelltem Beleg | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| BTC / ticker case / overlap before OUT / FIFO | CSV | 1 · Keine zusätzlichen FIFO-Lots vor dem Abgang | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| BTC / ticker case / overlap then restore and separate OUT | CSV | 1 · Keine fiktive Deckung nach Restore | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| Overlap changing only hash case cannot fund BTC OUT 4 from one IN 3 | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| BTC / hash case / reversed input and lexical ordering | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| BTC / hash case / successive without restore | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| BTC / hash case / successive with restore | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| BTC / hash case / restore before repeated receipt and OUT | CSV | 1 · Wiederimport mit wiederhergestelltem Beleg | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| BTC / hash case / overlap before OUT / FIFO | CSV | 1 · Keine zusätzlichen FIFO-Lots vor dem Abgang | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| BTC / hash case / overlap then restore and separate OUT | CSV | 1 · Keine fiktive Deckung nach Restore | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| BTC / both / joint | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| BTC / both / reversed input and lexical ordering | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| BTC / both / successive without restore | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| BTC / both / successive with restore | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| BTC / both / restore before repeated receipt and OUT | CSV | 1 · Wiederimport mit wiederhergestelltem Beleg | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| BTC / both / overlap before OUT / FIFO | CSV | 1 · Keine zusätzlichen FIFO-Lots vor dem Abgang | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| BTC / both / overlap then restore and separate OUT | CSV | 1 · Keine fiktive Deckung nach Restore | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| BTC / contradictory amounts / same hash | CSV | 1 · Widersprüchliche Mengen erzeugen keine Deckung | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| BTC / contradictory amounts / hex case | CSV | 1 · Widersprüchliche Mengen erzeugen keine Deckung | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| BTC / independent hashes fund a legitimate debit | CSV | 1 · Verschiedene Transaktionen behalten zwei Lots | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ETH / identical / joint | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ETH / identical / reversed input and lexical ordering | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ETH / identical / successive without restore | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ETH / identical / successive with restore | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ETH / identical / restore before repeated receipt and OUT | CSV | 1 · Wiederimport mit wiederhergestelltem Beleg | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ETH / identical / overlap before OUT / FIFO | CSV | 1 · Keine zusätzlichen FIFO-Lots vor dem Abgang | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ETH / identical / overlap then restore and separate OUT | CSV | 1 · Keine fiktive Deckung nach Restore | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| Overlap changing only ticker case cannot fund ETH OUT 4 from one IN 3 | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| ETH / ticker case / reversed input and lexical ordering | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| ETH / ticker case / successive without restore | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ETH / ticker case / successive with restore | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ETH / ticker case / restore before repeated receipt and OUT | CSV | 1 · Wiederimport mit wiederhergestelltem Beleg | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ETH / ticker case / overlap before OUT / FIFO | CSV | 1 · Keine zusätzlichen FIFO-Lots vor dem Abgang | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| ETH / ticker case / overlap then restore and separate OUT | CSV | 1 · Keine fiktive Deckung nach Restore | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| Overlap changing only hash case cannot fund ETH OUT 4 from one IN 3 | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| ETH / hash case / reversed input and lexical ordering | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| ETH / hash case / successive without restore | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ETH / hash case / successive with restore | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ETH / hash case / restore before repeated receipt and OUT | CSV | 1 · Wiederimport mit wiederhergestelltem Beleg | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ETH / hash case / overlap before OUT / FIFO | CSV | 1 · Keine zusätzlichen FIFO-Lots vor dem Abgang | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| ETH / hash case / overlap then restore and separate OUT | CSV | 1 · Keine fiktive Deckung nach Restore | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| ETH / both / joint | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| ETH / both / reversed input and lexical ordering | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| ETH / both / successive without restore | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ETH / both / successive with restore | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ETH / both / restore before repeated receipt and OUT | CSV | 1 · Wiederimport mit wiederhergestelltem Beleg | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ETH / both / overlap before OUT / FIFO | CSV | 1 · Keine zusätzlichen FIFO-Lots vor dem Abgang | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| ETH / both / overlap then restore and separate OUT | CSV | 1 · Keine fiktive Deckung nach Restore | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| ETH / contradictory amounts / same hash | CSV | 1 · Widersprüchliche Mengen erzeugen keine Deckung | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ETH / contradictory amounts / hex case | CSV | 1 · Widersprüchliche Mengen erzeugen keine Deckung | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| ETH / independent hashes fund a legitimate debit | CSV | 1 · Verschiedene Transaktionen behalten zwei Lots | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ADA / identical / joint | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ADA / identical / reversed input and lexical ordering | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ADA / identical / successive without restore | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ADA / identical / successive with restore | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ADA / identical / restore before repeated receipt and OUT | CSV | 1 · Wiederimport mit wiederhergestelltem Beleg | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ADA / identical / overlap before OUT / FIFO | CSV | 1 · Keine zusätzlichen FIFO-Lots vor dem Abgang | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ADA / identical / overlap then restore and separate OUT | CSV | 1 · Keine fiktive Deckung nach Restore | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ADA / ticker case / reversed input and lexical ordering | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| ADA / ticker case / successive without restore | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ADA / ticker case / successive with restore | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ADA / ticker case / restore before repeated receipt and OUT | CSV | 1 · Wiederimport mit wiederhergestelltem Beleg | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ADA / ticker case / overlap before OUT / FIFO | CSV | 1 · Keine zusätzlichen FIFO-Lots vor dem Abgang | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| ADA / ticker case / overlap then restore and separate OUT | CSV | 1 · Keine fiktive Deckung nach Restore | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| ADA / hash case / reversed input and lexical ordering | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| ADA / hash case / successive without restore | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ADA / hash case / successive with restore | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ADA / hash case / restore before repeated receipt and OUT | CSV | 1 · Wiederimport mit wiederhergestelltem Beleg | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ADA / hash case / overlap before OUT / FIFO | CSV | 1 · Keine zusätzlichen FIFO-Lots vor dem Abgang | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| ADA / hash case / overlap then restore and separate OUT | CSV | 1 · Keine fiktive Deckung nach Restore | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| ADA / both / joint | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| ADA / both / reversed input and lexical ordering | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| ADA / both / successive without restore | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ADA / both / successive with restore | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ADA / both / restore before repeated receipt and OUT | CSV | 1 · Wiederimport mit wiederhergestelltem Beleg | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ADA / both / overlap before OUT / FIFO | CSV | 1 · Keine zusätzlichen FIFO-Lots vor dem Abgang | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| ADA / both / overlap then restore and separate OUT | CSV | 1 · Keine fiktive Deckung nach Restore | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| ADA / contradictory amounts / same hash | CSV | 1 · Widersprüchliche Mengen erzeugen keine Deckung | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| ADA / contradictory amounts / hex case | CSV | 1 · Widersprüchliche Mengen erzeugen keine Deckung | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| ADA / independent hashes fund a legitimate debit | CSV | 1 · Verschiedene Transaktionen behalten zwei Lots | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| MATIC / identical / joint | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| MATIC / identical / reversed input and lexical ordering | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| MATIC / identical / successive without restore | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| MATIC / identical / successive with restore | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| MATIC / identical / restore before repeated receipt and OUT | CSV | 1 · Wiederimport mit wiederhergestelltem Beleg | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| MATIC / identical / overlap before OUT / FIFO | CSV | 1 · Keine zusätzlichen FIFO-Lots vor dem Abgang | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| MATIC / identical / overlap then restore and separate OUT | CSV | 1 · Keine fiktive Deckung nach Restore | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| MATIC / ticker case / reversed input and lexical ordering | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| MATIC / ticker case / successive without restore | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| MATIC / ticker case / successive with restore | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| MATIC / ticker case / restore before repeated receipt and OUT | CSV | 1 · Wiederimport mit wiederhergestelltem Beleg | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| MATIC / ticker case / overlap before OUT / FIFO | CSV | 1 · Keine zusätzlichen FIFO-Lots vor dem Abgang | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| MATIC / ticker case / overlap then restore and separate OUT | CSV | 1 · Keine fiktive Deckung nach Restore | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| MATIC / hash case / reversed input and lexical ordering | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| MATIC / hash case / successive without restore | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| MATIC / hash case / successive with restore | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| MATIC / hash case / restore before repeated receipt and OUT | CSV | 1 · Wiederimport mit wiederhergestelltem Beleg | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| MATIC / hash case / overlap before OUT / FIFO | CSV | 1 · Keine zusätzlichen FIFO-Lots vor dem Abgang | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| MATIC / hash case / overlap then restore and separate OUT | CSV | 1 · Keine fiktive Deckung nach Restore | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| MATIC / both / joint | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| MATIC / both / reversed input and lexical ordering | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| MATIC / both / successive without restore | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| MATIC / both / successive with restore | CSV | 1 · Doppeldeckung, Journal und FIFO | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| MATIC / both / restore before repeated receipt and OUT | CSV | 1 · Wiederimport mit wiederhergestelltem Beleg | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| MATIC / both / overlap before OUT / FIFO | CSV | 1 · Keine zusätzlichen FIFO-Lots vor dem Abgang | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| MATIC / both / overlap then restore and separate OUT | CSV | 1 · Keine fiktive Deckung nach Restore | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| MATIC / contradictory amounts / same hash | CSV | 1 · Widersprüchliche Mengen erzeugen keine Deckung | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| MATIC / contradictory amounts / hex case | CSV | 1 · Widersprüchliche Mengen erzeugen keine Deckung | P1 | IMP03d | OPEN |
| L6 | ledger-overlap.mjs | L6 \| MATIC / independent hashes fund a legitimate debit | CSV | 1 · Verschiedene Transaktionen behalten zwei Lots | P1 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| Solana Base58 case stays distinct G vs g | CSV | N1 · Großschreibung bei Base58-Signaturen | P2 | IMP03d | PASS |
| L6 | ledger-overlap.mjs | L6 \| Solana Base58 case stays distinct A vs a | CSV | N1 · Großschreibung bei Base58-Signaturen | P2 | IMP03d | OPEN |
| K1 | scope-audit.mjs | K1 – separate Kraken Spot and Earn on successive imports: LINK (no restore) | CSV | 7 · Spot und Earn nach Folgeimport getrennt | P1 | IMP03e | PASS |
| K2 | scope-audit.mjs | K2 – one Spot unit cannot stand in for an unknown Earn opening: LINK (no restore) | CSV | 7 · Spot finanziert keinen Earn-Anfang | P1 | IMP03e | PASS |
| K1 | scope-audit.mjs | K1 – separate Kraken Spot and Earn on successive imports: XRP (no restore) | CSV | 7 · Spot und Earn nach Folgeimport getrennt | P1 | IMP03e | PASS |
| K2 | scope-audit.mjs | K2 – one Spot unit cannot stand in for an unknown Earn opening: XRP (no restore) | CSV | 7 · Spot finanziert keinen Earn-Anfang | P1 | IMP03e | PASS |
| K1 | scope-audit.mjs | K1 – separate Kraken Spot and Earn on successive imports: ETH (no restore) | CSV | 7 · Spot und Earn nach Folgeimport getrennt | P1 | IMP03e | PASS |
| K2 | scope-audit.mjs | K2 – one Spot unit cannot stand in for an unknown Earn opening: ETH (no restore) | CSV | 7 · Spot finanziert keinen Earn-Anfang | P1 | IMP03e | PASS |
| T3 | transfer-audit.mjs | T3 – restored automatic link retains its exact FIFO lots and evidence | CSV | 12 · FIFO-Lots und Journal nach erneuter Zuordnung | P2 | IMP03f | PASS |
| T3 | transfer-audit.mjs | T3 – restored confirmed link retains its exact FIFO lots and evidence | CSV | 12 · FIFO-Lots und Journal nach erneuter Zuordnung | P2 | IMP03f | PASS |
| M29 | guards.mjs | M29 \| an unsupported asset class must not solicit an ETH staking assignment | Manuell | M29 · Keine Stakingauswahl für fremde Assetklasse | P2 | IMP03c | PASS |
| M06 | guards.mjs | M06 \| Bitpanda native EUR account round-trips with a canonical listing | CSV | M06 · Bitpanda EUR-Cash und Listing | P3 | IMP03c | PASS |
| M32 | guards.mjs | M32 \| a retained Earn position cannot serve as the counterpart of another product | CSV | M32 · Gebundenes Earn bei zweitem Produkt | P3 | IMP03c | PASS |

## Chromium (2)

| Audit-ID | Datei | Testname | Daten | Befund | Prio | Paket | Stand |
|---|---|---|---|---|---|---|---|
| PWA | browser.mjs | PWA – update | PWA | 2 · Aktualisierung der ausgelieferten Anwendung | P1 | IMP03h | OPEN |
| BP2 | browser.mjs | BP2 – choices | UI | 6 · ETH und SOL im selben Spotkonto unterscheiden | P2 | IMP03g | OPEN |
