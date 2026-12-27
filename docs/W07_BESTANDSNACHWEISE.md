# W07 · Bestände nach der Einrichtung

## Bestätigen und anzeigen

Der vorhandene Wizard übernimmt eine geprüfte Bildauswahl über `mountPreview`.
Für eine schreibbare Aktualisierung liefert der Adapter neben dem unveränderten
Vergleich `issued.confirmedSources[item.id]` mit lokal bestätigten
`providerId`, `accountId`, `positionId` und bei ETF `isin`. Eine explizite
`positionId: null` ist nur bei einer eindeutig neuen Position in einem bereits
zugeordneten Konto zulässig. Die Zuordnung darf nicht aus der Bildantwort
stammen. Im Wizard erzeugt `src/screenshot-preview/adapter.js` die Zuordnung
aus dem aktuellen Modell. Bei fehlendem Kontonamen muss ein passendes
lokales Konto ausdrücklich gewählt werden. Gleichnamige Depots haben
getrennte Optionen. Die Auswahl bleibt an die ursprüngliche Revision gebunden.
Die Freigabebedingungen von #686 und #687 bleiben unverändert.

## Lokale Integration ohne Dienst

Der Wizard lädt die optionalen Module beim Öffnen. `service.js` liefert
standardmäßig `null`. Ohne Transport gibt es weder Dateiauswahl noch Versand.
Manuell, CSV und Wiederherstellung bleiben unabhängig verfügbar. Nur der
Offline-Test stellt für dieses Modul einen synthetischen Transport bereit.
Der Test gibt keine Zuordnungen oder lokalen IDs vor.

Der Auswahl- und Transportcode basiert auf #724–#727 (`b501f296`), die
Bildnormalisierung auf #723 (`8fa77135`) und die Prüfung auf #711
(`242ce920`) mit den Testfällen zum Vertrag #709 (`1661d452`). Pro Aktion
sind bis zu 16 Bilder möglich, je Bild bis zu 32 Vorschläge. Der erste
Bestand verwendet `prepareHoldings`, spätere Nachweise verwenden W07.
Ein Staking-Bestand ist nur als belegte Tokenmenge mit eigenem Netzwerk
und eindeutigem Konto darstellbar. Es entstehen keine Staking-Ereignisse,
Erträge oder automatischen Wallet-Verbindungen.

Der Worker aus #710 bleibt unverändert und gesperrt. Vor Betrieb fehlen
die gemeinsame geschützte Route, Web-Sitzung und CSRF-Prüfung, die
Gerätekopplung mit Widerruf, ein verbindliches Kostenlimit mit atomarer
Reservierung sowie die getrennte Betriebsfreigabe. Der Testtransport
akzeptiert ausschließlich eine synthetische Response ohne Netzwerk-URL.
Die optionalen Webmodule gehören zum Offline-Cache. Natives Teilen bleibt offen.

Der Test `SETUP_BINARY=/usr/bin/chromium node tests/browser-screenshot-web.mjs`
öffnet die App zunächst mit der Standardsperre. Danach ersetzt nur der Test
`service.js` durch eine Simulation. Der Offline-Vertrag prüft die geplante
Anfrage und die simulierte Antwortadresse. Die Antwortdaten erzeugt
`screenshot-worker/src/http.js`. Die App validiert die Bytes und zeigt
die belegten Bildwerte je Anbieter vor der Auswahl zum Speichern.
Ein gemeinsamer Stichtag ergänzt fehlende Angaben. Abweichende Datumswerte
bleiben zur Klärung sichtbar. Die frühere separate Testdatenbank aus #719
und der Dialog aus #725 werden nicht benötigt.

`SETUP_BINARY=/usr/bin/chromium node tests/browser-fin-wizard.mjs` prüft
zusätzlich den späteren CSV-Import, die verschlüsselte Wiederherstellung
in einem leeren Browserprofil, erneutes Laden und die Rücknahme.

Eine Auswahl hat einen gemeinsamen Kalendertag. Pro Konto darf der Stand
nicht zurückgehen, pro Position muss er fortschreiten. Ein am selben Tag
fehlender Titel kann separat bestätigt werden. Widersprüche, Überschneidungen,
unsichere Zuordnungen und ungenaue Mengen bleiben offen. Fehlende Zeilen
ändern nichts. Gleiche Mengen und reine Kursänderungen brauchen eine aktive
Auswahl und bestätigen dann nur den Stand. Vorhandene Kurse bleiben erhalten.
Erst die abschließende Bestätigung übernimmt alle ausgewählten Zeilen zusammen.

Die aktuelle Ansicht verwendet die letzte bestätigte Menge und addiert
Mengenbewegungen nach dem Stichtag. Bis einschließlich dieses Tages
nachgereichte CSV-Buchungen erklären den Stand, ohne ihn doppelt zu erhöhen.
Bei 10 Anteilen im Journal und 12 bestätigten Anteilen zeigt die App 12.
Einstand und Buchgewinn bleiben bei einer Abweichung offen. Spätere
Strukturänderungen oder ein rechnerisch negativer Bestand mit Abweichung
führen zum gekennzeichneten Journalbestand und erfordern Klärung. Neue
Positionen beginnen mit einer Journalmenge von null. Die Anzeige erzeugt
keine Käufe, Einlagen, Zahlungsflüsse, FIFO-Lose oder historischen Kurswerte.
Realisierungen und Steuern beruhen weiterhin auf den Buchungen.

## Belegter Zeitraum und erneuter Abgleich

Ein neuer Bestandsnachweis ohne datierte Eröffnung und ohne Journalbewegung
belegt keine historische Stückzahl. Die Gesamtbewertung bleibt offen. Vor
dem ersten solchen Nachweis können die bis dahin belegten Positionen einen
eigenen Verlauf bilden. Dazu müssen alle übrigen Positionen bewertet sein.
Schon eine weitere ungeklärte Position oder Verrechnung verhindert diesen
Schlusswert. Die Ansicht kennzeichnet den Teilbestand und die Datumsgrenze
in der Übersicht, im Verlauf und bei der Rendite. Ab der Grenze bleibt der
Verlauf für das Gesamtportfolio ohne weitere Belege offen. Die bisherige
Berechnung von TWR und IZF verwendet nur belegte Schlusswerte desselben
Umfangs. Eine zweite Bestätigung verschiebt die Grenze nicht.

Der Vergleich aus #727 kennt bei Token nur das Netzwerk aus
der Einrichtung. W07 prüft vor dem Mengenvergleich die gespeicherten
Nachweise, Konto, Anbieter, Position, Kürzel und Netzwerk. Haben mehrere
Token dasselbe Kürzel, müssen alle betreffenden Netzwerke eindeutig belegt
sein. Eine abweichende Kette, eine unbekannte Zuordnung oder ein
mehrdeutiges Konto bleibt offen. Es werden keine Netzwerk-Aliase ergänzt.

Fehlt #727 bei einem ETF das Anfangsdatum, prüft W07 den früheren Bestand
am letzten Buchungstag durch erneutes Auswerten des Journals. Falls nur
deshalb die Kontrollsumme offen ist, müssen alle zugehörigen Bildzeilen
eindeutig zugeordnet und vollständig prüfbar sein. W07 berechnet die Summe
aus Menge und Kurs erneut in exakter Dezimalrechnung. Eine abweichende
Summe, ein Teilbild oder eine weitere Warnung sperrt diese Freigabe.

## Speicherung und ältere Leser

- Ohne W07 bleiben die bisherigen Datenversionen einschließlich Version 7 für
  die Einrichtung erhalten. Das Öffnen einer alten Sicherung erzeugt keine
  Nachweise und schreibt die Sicherungsdatei nicht um.
- Ab dem ersten bestätigten Nachweis gilt für die gespeicherten Portfoliodaten
  `version: 8`. `observationBaseVersion` hält die interne Datenversion 3, 4,
  5 oder 6 fest. Bisherige `setupObservation`-Einträge bleiben im Eröffnungsbestand
  erhalten. Version 8 enthält kein zusätzliches `setupBaseVersion`.
- `holdingObservations` enthält 1 bis 25 000 Einträge in Bestätigungsreihenfolge.
  Jeder Eintrag enthält genau `providerId`, `accountId`, `positionId`,
  `instrument`, `asOf` und `quantityExact`. Die Instrumentkennung ist die ISIN,
  das als JSON kodierte Paar aus Symbol und Netzwerk oder die Kontoart
  `fixed` bzw. `flex`. Der Tag hat das Format JJJJ-MM-TT und liegt höchstens
  bei heute. Die positive Dezimalzeichenfolge hat bis zu 18 Nachkommastellen
  und beträgt höchstens 10¹⁸. Bilddaten werden nicht gespeichert.
- Lokaler Speicher, JSON, der Portfolioanteil der verschlüsselten Sicherung
  und die FolioLab-Buchungs-CSV verwenden diese Versionsgrenze. Das äußere
  Sicherungsformat bleibt unverändert. Der Leser aus #735 verweigert Version 8.
  Vor einem Rückwechsel die vollständige Sicherung aufbewahren und zum Öffnen
  eine kompatible App verwenden.
- W07 schreibt die neue Revision zusammen mit dem vorherigen Stand über die
  vorhandene IndexedDB-Transaktion. Im alten lokalen Speichermodus ist die
  Aktualisierung bis zur manuellen Aktivierung gesperrt. Normale Änderungen
  müssen bisherige Nachweise vollständig in derselben Reihenfolge erhalten.
  Ein älteres Backup kann sie nach ausdrücklicher Warnung ersetzen.
- Für „Rückgängig“ gilt die bisherige Revisionsbindung mit bis zu drei lokalen
  Änderungen und einer Frist von 24 Stunden. Sicherungen können die letzte
  noch gültige Import-Rücknahme enthalten. Bei einer Rücknahme des späteren
  CSV-Imports bleibt der zuvor bestätigte Stand erhalten.

## Gezielte Prüfung

`node --test tests/{w07-review,w07,restore-backup-timestamp,setup-backup,portfolio-storage,import-batch-undo}.test.mjs`
prüft Stichtage, Mischbilder, Auslassungen, Identitäten, Preise, spätere CSV,
Rücknahme und Sicherungen. `node tests/w07-previous-reader.mjs` vergleicht
die unveränderten Leser von `e29702d36f0b17ae857188e66f32f9b8dad41ddd` mit
Version 8 und unveränderten Exporten der Versionen 3 und 7.

`SETUP_BINARY=/usr/bin/chromium node tests/browser-screenshot-host.mjs`
benötigt Playwright und Chromium. Die synthetische Ersteinrichtung prüft
bei 320, 390 und 1280 Pixeln Mischbilder, Teilfehler und Wiederholung,
drei Stichtage, Quellenauswahl und Bild 16 mit Überhang.
Der Offline-Test nutzt synthetische Antworten und die Bedienelemente der
Übersicht, der Positionen und der Konten. Er prüft Abbruch, Doppeltipp,
konkurrierende Tabs, Speicherabbruch, ältere Sicherung, beide lokalen
Sicherungsarten, Neuladen und die Rücknahme. Drei Fälle prüfen zusätzlich
den früheren Teilbestand, die Netzwerkauswahl nach Wiederherstellung und
den Abgleich von 12 × 50 EUR mit 600 bzw. 601 EUR.


Weitere gezielte Prüfungen

```sh
node --test tests/{screenshot-adapter,screenshot-preview,setup-holdings}.test.mjs
export SETUP_BINARY=/usr/bin/chromium
node tests/browser-screenshot-normalize.mjs
node tests/browser-screenshot-transport.mjs
node tests/browser-positions-csv.mjs
# Mit lokalem Server auf 127.0.0.1:4173
node tests/browser-setup-images.mjs
```
