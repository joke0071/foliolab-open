# AP43.RD.6 · Classic-flatex-Stornobelege lokal prüfen

Der Prüfer vergleicht die Quellenwirkung einer einzeln belegten Stornierung in Classic-Depot12 und Classic-Konto10. Der Standardpicker hält diese Auswahl weiterhin zur gesonderten Prüfung zurück. Der vorhandene explizite AP04-Stornomodus setzt eine bereits gebuchte 1:1-EUR-Order voraus und erwartet für beide Stornobeine denselben Buchtag und dieselbe Valuta. Der Labortest vergleicht Original und Storno gemeinsam aus mehreren CSVs, mit getrennten Tagen je Bein und vor jeder Journalentscheidung.

Die Reviewbasis ist Main `34987763443bb19096b83eb5e92e52635fbafa3f`. Verglichen wurden der Stornorückhalt und die getrennte Thesaurierung aus [#553](https://github.com/joke0071/foliolab-open/commit/30b7b097d986717b554e694fe24bd036d6f8c2cf), das Rollenlabor für Kauf, Abrechnung und Einzug aus [#554](https://github.com/joke0071/foliolab-open/commit/a2443bad4c7cbd81c77b20cb7b40b40b80513922) und der [Abnahmeplan aus #537](https://github.com/joke0071/foliolab-open/blob/f7c0e83649a7c04b574478e8a6cc9dbd776dc293/docs/AP43_CSV_IMPORT_RELIABILITY.md).

## Unabhängiger Originalabgleich

1. Vor dem Lauf eine private Referenz je wirtschaftlichem Fall fixieren. Ausführungs-, Abrechnungs- und Stornobelege müssen den direkten Bezug der vier gebuchten Beine belegen. Die Referenz muss Depot, Verrechnungskonto, Instrument, betroffene Ausführung, Gegenbezug und die Belege für jede getrennte Wirkung nennen. Ein gemeinsamer Ordertext, eine gleiche Summe, ein Kalenderfenster oder ein bereits vom Produkt angebotener Link reichen dafür nicht. Nur Fälle mit unabhängig bestätigtem Bezug in die Prüfliste aufnehmen. Kandidaten und offene Teilfälle im privaten Referenzbestand behalten.
2. Je verknüpftem Fall eine neutrale `caseId` und vier CSV-Lokatoren eintragen. Jeder Lokator enthält den SHA-256 der **unveränderten Dateibytes** aus `sha256sum` und die physische Startzeile des Records, einsbasiert einschließlich Vorspann und Kopfzeile. Bei einem zitierten Mehrzeilenfeld zählt nur seine Startzeile. Die Dateireihenfolge spielt keine Rolle. Eine Änderung der Dateibytes erfordert eine erneute Zuordnung des betroffenen Lokators.
3. Ergebnis gegen die unabhängige Referenz sowie die Mengen- und Cash-Evidenz vergleichen. `verified-opposite-effects` prüft die vorgelegte Zuordnung gegen die Originalfelder und bestätigt die zwei exakten Gegenwirkungen. `held` enthält den ersten Sperrgrund. Ungeklärte oder falsch adressierte Fälle behalten ihren Platz in der Referenz. Die Zähler `cancellationSourceRecords` und `cancellationRecordsOutsideVerifiedCases` zählen Quellrecords. Sie liefern keine Automatikquote. Die Fälle nach RD.6 und RD.11 separat abnehmen.

Das Manifest enthält `version: 1` und ein Array `links`. Jeder Eintrag hat genau das folgende Schema. Die Platzhalter durch die Werte aus dem privaten Belegvergleich ersetzen.

```json
{
  "version": 1,
  "links": [
    {
      "caseId": "review-01",
      "depotOriginal": { "sha256": "<depot-sha256>", "line": 2 },
      "cashOriginal": { "sha256": "<konto-sha256>", "line": 2 },
      "depotReversal": { "sha256": "<depot-sha256>", "line": 3 },
      "cashReversal": { "sha256": "<konto-sha256>", "line": 3 }
    }
  ]
}
```

```sh
node tools/flatex-rd6-cancellation-probe.mjs --links "$LINKS" -- "$CLASSIC_DEPOT" "$CLASSIC_KONTO"
```

Der Aufruf liest die Dateien und gibt den JSON-Bericht lokal auf stdout aus. Manifest und Bericht bleiben im privaten Validierungskontext. Der Bericht enthält Fallkennungen und bei bestätigter Wirkung die vier Datenpaare und exakten Deltas. Es gelten 2 MB je Eingabedatei, höchstens 20 CSVs und insgesamt 5.000 native Zeilen nach Zusammenfassung byteidentischer Dateien.

## Beleggrenze

- Der Prüfer verlangt eindeutige native Buchungsidentitäten und einen klaren Kauf-/Verkaufs- bzw. Stornotext mit derselben Order und ISIN. Original und Storno müssen sich je auf dasselbe Depot bzw. auf dasselbe Verrechnungskonto beziehen. Stücke und EUR werden getrennt auf Richtung und exakte Gegenwirkung geprüft. Ein fehlender Kurs bleibt unbekannt. Ein ausgeglichenes Aggregat ersetzt keinen Einzelbeleg.
- Byteidentische Dateiwiederholungen und identische bankseitige Quellrecords aus überlappenden Exporten teilen sich eine Prüfung. Widersprüchliche Nutzlast, wiederholte Quellidentität in derselben Datei, konkurrierende Stornos, mehrfach beanspruchte Beine und zusätzliche Fills oder Abrechnungen halten den Fall offen. Eine weitere Ausführung unter derselben Order zur Zeit oder nach der Stornierung bleibt als mögliche Korrektur offen. Eine spätere neue Order desselben Instruments bleibt eigenständig und kann eine weitere Prüfung auslösen.
- Buchtag und Valuta bleiben je Bein sichtbar. Rückdatierung vor dem jeweiligen Original bleibt offen. Gleichdatigkeit bleibt ein Prüfsignal. Spätere potenzielle Verkäufe, Ausführungen und andere Depotbewegungen sind Hinweise aus der vorgelegten Auswahl. Die Historie benötigt separat belegte Bestände, eine Preisreihe und den Abgleich betroffener Lots. FIFO, Kostenbasis und Bewertung bleiben `null`.
- Erkannte Gebühren- und Steuerstornos bleiben eigenständige Belege. Ein gleicher Betrag oder die Brutto-Netto-Differenz beweist keine Kostenrolle. Der Prüfer weist Gebühren- und Steuerwirkung als `null` aus. Das Ergebnis enthält keine Journalbuchung, keinen Ersatzkauf und keinen externen Kapitalfluss.

## Synthetische Gegenproben

```sh
node --test tests/ap43-rd6-cancellation.test.mjs
npm start
# In a separate terminal, with the project's pinned Playwright browsers installed:
node tests/browser-ap43-rd6-cancellations.mjs
```

Der Node-Lauf prüft exakte Beträge und Stücke, die Original- und Stornovaluta, Gegenbeispiele sowie identische Berichte beim Wiederholen und Umkehren der Dateiauswahl. Der Browsertest verwendet den tatsächlichen Mehrfachpicker und vergleicht den IndexedDB-Record, seine Revision und den Undo-Zustand nach Vorschau und Abbruch. Ein unabhängiger Lauf mit Originalen und die Freigabe nach RD.6/RD.11 stehen aus.
