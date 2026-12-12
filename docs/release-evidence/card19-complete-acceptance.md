# Karte 19 · Vollständige Abnahme und Abschluss

Geprüfter Produktstand ist [469201d88e53b22107e22ccf71d587bdd7e6721f](https://github.com/joke0071/foliolab-open/commit/469201d88e53b22107e22ccf71d587bdd7e6721f), SW536. Die Prüfung verwendet synthetische Portfolios und die regulären UI- und Speicherpfade.

Der [historische Vertrag](https://github.com/joke0071/foliolab-open/blob/2cbcf14196d7830a4aa4dc15ae4a27526505edb4/docs/KONSOLIDIERTE_ROADMAP.md#L454-L463) verlangt gemeinsame Behandlung von Eröffnung, eigenen Gegenpostings und Zugehörigkeit bei direkter Positions- oder Kontoaktion, selektive Umkehr, verlinkte Konflikte, Tastaturbedienung sowie zugängliches und dauerhaftes Undo. Geteilte DeFi- und Kontoreferenzen bleiben geschützt. Die aktuelle kanonische Karte konkretisiert diese Abnahme mit Gegenkonto, FIFO, sieben Sekunden, Fokus/Hover, Altbackup, Wiederimport und Quota/CAS.

Mit dem Merge von [#602](https://github.com/joke0071/foliolab-open/pull/602) ist Karte 19 / AP42 U03/U04/U05 für den dokumentierten Web-Produktstand abgeschlossen. Die gesamte historische und kanonische Abnahme wurde anhand der Implementierung, synthetischen Regressionen und primären Browserprotokolle unabhängig bestätigt. Die Produktfunktionen sind bereits durch die unten aufgeführten PRs ausgeliefert. #602 hält die vollständige Abnahme in dieser Evidenzmatrix und der kanonischen Roadmap fest.

## Implementierungsnachweise

- [#530](https://github.com/joke0071/foliolab-open/pull/530) integriert die eigentliche Objektumkehr. [7251ea4e](https://github.com/joke0071/foliolab-open/commit/7251ea4e709a6c199ed434beca2c7f6c49c54d3f) umfasst geprüfte Positionen/Konten, inverse Undo-Belege und die Browserabnahme. [1faf33f3](https://github.com/joke0071/foliolab-open/commit/1faf33f3c8f12c9b782d8229e7d569b7196c2a18) erhält Quellbezüge. [e05c3c35](https://github.com/joke0071/foliolab-open/commit/e05c3c35d434586ba29b4224a2d8ec811f3b02c2) stellt die Schnellaktion neben das vorhandene Positionsdetail.
- [#575](https://github.com/joke0071/foliolab-open/pull/575), übernommen mit [b2a59de4](https://github.com/joke0071/foliolab-open/commit/b2a59de458f87601fc63219f0e1fa19a3aa4b416), ergänzt beidseitige Positionsverweise einschließlich archivierter und gefilterter Ziele.
- [#577](https://github.com/joke0071/foliolab-open/pull/577), [0f43ad80](https://github.com/joke0071/foliolab-open/commit/0f43ad804f1618c7b7a61f6ad91b7290429be8ad), zeigt journalbestätigte Buchungen und Beleg-IDs an Positionen und Konten.
- [#582](https://github.com/joke0071/foliolab-open/pull/582), [fa461150](https://github.com/joke0071/foliolab-open/commit/fa4611509963e60921d0a76769cf734b64194a54), verlinkt ausschließlich vollständige bestätigte Transfergegenbuchungen.
- [#586](https://github.com/joke0071/foliolab-open/pull/586), [2c52ef94](https://github.com/joke0071/foliolab-open/commit/2c52ef944ee9661c6b4e6c504e560b70651ed217), und [#592](https://github.com/joke0071/foliolab-open/pull/592), [ab9cada1](https://github.com/joke0071/foliolab-open/commit/ab9cada1b5ee8c184671fdf30ffebdd6de4235cb), verbinden gespeicherte Bittr-Belege und ihre validierten Journalbuchungen.
- [#601](https://github.com/joke0071/foliolab-open/pull/601), [001dc643](https://github.com/joke0071/foliolab-open/commit/001dc64394e6f509cedff3c88e9c707c11ccb17c), öffnet das Journal direkt aus den bestätigten Objektzuordnungen. Zwischen diesem Commit und dem geprüften Produktstand änderte sich ausschließlich die Roadmap.

## Abnahmematrix

Alle folgenden Pfade und Tests beziehen sich auf den oben genannten Produktstand.

| Vertragspunkt | Implementierung | Ausführbarer Nachweis und erwartetes Ergebnis |
|---|---|---|
| Leeres Objekt | `portfolio-removal.js`, `portfolio-edit-actions.js` | `portfolio-edit-actions.test.mjs` und `browser-linked-removal.mjs` entfernen eine leere Position und ein leeres Konto. Abbrechen schreibt nichts. Bestätigen erhöht die Revision einmal. |
| Umkehrbare Position und Konto | `prepareLinkedPortfolioRemoval`, regulärer Löschdialog | `portfolio-edit-actions.test.mjs` prüft die Position mit eigener Eröffnung sowie das Konto mit eigenen importierten Buchungen. Konto- und Positionsmitgliedschaft werden gezielt entfernt. Fremde Datensätze bleiben erhalten. |
| Eigene Eröffnung und Gegenpostings | `portfolio-removal.js` und Journal-Replay | Die Fixture in `linked-removal-fixture.mjs` enthält Eröffnung, Kauf, Verkauf, Gebühren, Steuer und unabhängige Lots. Die Vorschau weist exakt 212 → 196 EUR aus. Undo stellt 212 EUR und die vorherigen Rohdaten wieder her. |
| FIFO und fremde Buchungen | `replayJournalQuantities`, inverse Löschbelege in `atomic-storage.js` | Fachtest und Browser vergleichen die unveränderten fremden Journal-/Buchungszeilen und FIFO-Lots. Nach Undo werden sämtliche vorherigen FIFO-Ergebnisse und Portfolio-Rohdaten verglichen. |
| Gesperrtes Objekt und gemeinsamer Bezug | `previewLinkedPortfolioRemoval`, Konfliktlinks im Dialog | DeFi-Repräsentation, fremde Buchung am Verrechnungskonto und nicht mehr belegtes Gegenkonto sperren. `portfolio-edit-actions.test.mjs` prüft genaue Konflikt-IDs. `browser-linked-removal.mjs` vergleicht sämtliche gespeicherten Records und öffnet den Konflikt mit Fokus am Ziel. |
| Liste, Detail, Konto und Tastatur | `app.js`, vorhandener Dialog und Detailrouten | `browser-linked-removal.mjs` benutzt die direkte Listenaktion, das bestehende Dashboard-Positionsdetail und die Kontoaktion. Abbrechen, Fokus-Rückkehr, 320 CSS-Pixel und horizontales Layout werden geprüft. |
| Sieben Sekunden, Fokus und Hover | `notify` und dauerhafte Undo-Bedienelemente | Derselbe Browsertest weist Sichtbarkeit bei 6,5 Sekunden und Ablauf nach weiteren 650 ms nach. Je 7,1 Sekunden Hover und Tastaturfokus halten die Rücknahme zugänglich. |
| Dauerhafte und jüngste Rücknahme | `atomic-storage.js`, `browser-portfolio-storage.js`, Undo-Zugänge | `browser-linked-removal.mjs` lädt nach Löschung neu, öffnet die dauerhafte Rücknahme und nimmt zwei aufeinanderfolgende Objektlöschungen in umgekehrter Reihenfolge exakt zurück. `browser-booking-durable-undo.mjs` prüft ergänzend konkurrierende spätere Antworten. |
| Quota und konkurrierende Revision | Transaktionaler Recordspeicher und erneute Vorschauprüfung beim Commit | `browser-linked-removal.mjs` injiziert Quota beim inversen Beleg und vergleicht alle Records einschließlich Revision. Ein regulärer Zweittab gewinnt eine neue Revision. Die veraltete Bestätigung verändert diesen Stand nicht. `browser-atomic-storage.mjs` prüft zusätzlich atomare Fehlerrücknahme. |
| Altbackup und Wiederimport | `safeImport`, Quellidentitäten, Löschmarker und Importstapel | `portfolio-edit-actions.test.mjs` prüft Wiederherstellung ohne ältere Stapelmetadaten, erhaltene IDs und Wiederimportsperre. `import-cash-removal.test.mjs` und `import-batch-undo.test.mjs` prüfen geänderte Quellen, Umbenennung, Abhängigkeiten, Restore und FIFO-Schutz. |
| Browser-Restore und Rücknahme | Regulärer Backup-Dateieinstieg und bestehende Buchungsverwaltung | `browser-position-removal.mjs`, `browser-import-cash-removal.mjs` und `browser-import-batch-undo.mjs` prüfen UI-Restore, Quota/Abort, Offline/Reload, Import-Rücknahme und exakte erhaltene Buchungs-/Journalzustände. |
| Lesende Beziehungen | Bestehende Positions-, Buchungs- und Kontorouten | `position-bookings.test.mjs`, `booking-transfer-integration.test.mjs`, `unified-bitcoin.test.mjs` sowie die integrierten Browserverträge prüfen eindeutige gespeicherte IDs, fehlende/mehrdeutige Ziele, Archiv, Filter, Fokus und unveränderte Persistenz. |

## Prüfläufe und Grenzen

Die lokalen Befehle werden mit dem verfügbaren System-Chromium ausgeführt. Die Playwright-Browserprüfung verwendet synthetische Daten und eine lokale HTTP-Origin auf Port 4173.

```sh
npm test
npm run check
node tests/browser-linked-removal.mjs
node tests/browser-atomic-storage.mjs
node tests/browser-import-cash-removal.mjs
node tests/browser-position-removal.mjs
node tests/browser-booking-quick-import.mjs
node tests/browser-transfer-states.mjs
node tests/browser-purchase-evidence.mjs
BATCH_UNDO_ENGINES=chromium node tests/browser-import-batch-undo.mjs
```

Der abgeschlossene GitHub-Job [150625582552](https://github.com/joke0071/foliolab-open/actions/runs/48972258393/job/150625582552) auf `001dc64394e6f509cedff3c88e9c707c11ccb17c` protokolliert den vollständigen `browser-linked-removal`-Vertrag mit Firefox und WebKit. Firefox bestand am 12. Dezember 2026 um 12:22:10 UTC, WebKit um 12:24:08 UTC. Die Ausgabe umfasst Positionszuordnungen, Liste/Konto/Detail, Konfliktlink, sieben Sekunden, Hover/Fokus, dauerhafte Rücknahme, exakte Postings/FIFO, Restore, Quota und CAS einschließlich des Journal-Sprungs aus #601. Der geprüfte Produktstand 469201d hat identischen Produkt- und Testcode.

Im [Main-Lauf von #601](https://github.com/joke0071/foliolab-open/actions/runs/48972258393) sind Unit-/Chromium-Prüfungen, Qualität sowie alle drei Firefox-/WebKit-Gruppen erfolgreich abgeschlossen. Nachgelagerte Releasepaket-Prüfungen gehören zum weiterlaufenden Main-Workflow. Die Fachabnahme von Karte 19 beruht auf den dokumentierten Fach-, Speicher- und Browsernachweisen. Der Ergebnisstand nachgelagerter Releasepaket-Prüfungen wird separat geführt.

Die aktuelle lokale Prüfung umfasst 1.864 bestandene Unit-Tests und `npm run check`. Chromium-Läufe für Objektumkehr, atomaren Speicher, importierte Buchungen, Positionsmengenverwaltung, bestätigte Transfers, gespeicherte Bittr-Belege und Importstapel sind bestanden. Die Importstapelprobe prüft 87 → 7 → 87 EUR bei unveränderten fremden Buchungen, Zweittab-CAS, Offline, Abbruch, Restore, Altbackup, Konto-/Quellkonflikten und FIFO.

Auch `browser-booking-quick-import.mjs` ist bestanden. Sein integrierter `browser-booking-durable-undo.mjs`-Vertrag bestätigt Import-, Änderungs- und Lösch-Undo nach Reload, Offline-Neustart und beim Import nach Browser-Crash. Cash- und ETF-Eröffnungen lassen sich direkt bearbeiten/löschen und nach echtem Offline-Neustart exakt zurücknehmen. Später eintreffende Kurs- und Walletantworten lassen die bereits zurückgenommene Revision unverändert.

Die vollständige, unabhängig bestätigte Vertragsabnahme ist damit belegt. Mit dem Merge von #602 wird der Abschluss von Karte 19 für den oben genannten Web-Produktstand in der Roadmap wirksam. Der Abnahmeumfang umfasst die dokumentierten synthetischen Fach-, Speicher- und Browserfälle.
