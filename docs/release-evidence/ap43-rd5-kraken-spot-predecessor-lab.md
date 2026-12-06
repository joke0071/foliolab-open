# AP43.RD.5 · Spot-Gutschriften als Quellvorgänger

Isolierte, schreibfreie Gegenprobe auf dem Labor-Head `fa093d529c44f3f5397a4048c25d1c3e663610d4` von #555. Das vorhandene Krypto-Fenster beginnt am 1. Januar 2021 um 00:00 Uhr in `Europe/Vienna`. Der Adapter verlangt explizite, zonierte Grenzen und verwendet die UTC-Sekunde des Kraken-Ledgers. [Transferlabor #555](https://github.com/joke0071/foliolab-open/pull/555)

## Geprüfter Umfang

- Eine native `deposit`-Zeile im exakten Spot-Pool ist eine Mengengutschrift mit offenem Gegenkonto. Die Probe hält Netto und Gebühr in ihrem Quellenasset fest. Daraus entstehen weder Kapitalfluss noch Kauf, steuerliches Lot oder Funding-Vertrag.
- Vollständige Spot/Earn-Paare aus dem Transfervertrag können im lokalen Quellenpfad anschließen. `localLinks` zeigt direkt benachbarte Anschlüsse aus der Quelle. Erst separat belegte Anfangsmengen zum Stichtag erlauben `quantity-proved` je Wallet, Rohasset und Unterklasse. Gleichzeitige Gruppen brauchen einen eindeutigen Pfad. Fehlende Deckung, Identitätskonflikte, unbewiesene Gebühren und fehlende Gegenbeine haben eigene Befunde. Unabhängige Pools behalten ihre Mengenwirkung.
- Ein Spot-Handel kann strukturell vollständig sein und im Mengenlauf dennoch offen bleiben. Die Rollenprüfung weist Hauptbeine, eine tatsächlich ausgewiesene Gebühr und interne `FEE`-Credit-Mitglieder getrennt aus. Bei einer ausdrücklich in `FEE` deklarierten Belastung verlangt sie genau ein eigenes FEE-Abgangsbein mit derselben nativen Referenz, Sekunde und exakten FEE-Menge. Ein fehlendes, konkurrierendes oder zeitlich abweichendes Bein hält die Struktur offen. Die Zuordnung verändert keine Cashmenge. Handelsgruppen erscheinen im Mengenlauf als `trade-outside-quantity-pass`.
- Andere Fiat-Wallets bleiben getrennte Quellbereiche. Der Adapter hat keine Hold-Produktregel und leitet keine Hold/Spot-Brücke aus Währung, Menge oder zeitlicher Nähe ab.
- Ein unabhängig belegter späterer Spot-Kontrollpunkt kann die beobachtete Mengenfolge rückwärts prüfen. Ein Endpunkt ohne beobachtete Bewegung im Bereich erscheint als `snapshot-only`. `impliedBeforeFirstExact` bleibt eine rechnerische Quellenbeobachtung. Der Kontrollpunkt liefert dem vorwärts laufenden Pfad weder Eröffnung noch Earn-Bestand oder Einstand. Kurs und FIFO-Basis bleiben offen.

## Lokale Reproduktion

```sh
node --test tests/ap43-rd5-kraken-predecessor.test.mjs
```

Die Tests verwenden erfundene Quellen und prüfen Cutoff, eine Spot-Gutschrift mit offener Gegenpartei, den exakten Anschluss zum Transfer, fehlende Deckung, separate Pools, mehrdeutige Zeitpfade, Handelsrollen und einen unabhängigen späteren Spot-Kontrollpunkt. Der reine Node-Adapter `auditKrakenPredecessors` akzeptiert Ledger-Texte sowie ein Fenster mit `start` und `through`. Optional nimmt er separat belegte `openings` und `checkpoints` mit `asset`, `wallet`, `subclass`, `at` und `quantityExact` entgegen. Er gibt nur Befunde und simulierte Mengen zurück. [Synthetische Proben](../../tests/ap43-rd5-kraken-predecessor.test.mjs)
