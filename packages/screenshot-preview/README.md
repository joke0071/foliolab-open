# Screenshot-Vorschau für #706 und #691

Separates Paket für #690 W02/W03 und W07 auf SW629. Grundlage sind der
[Vertrag](https://github.com/joke0071/foliolab-open/blob/1661d4523333c36d61b34983b0bb7b10735ccc44/docs/SCREENSHOT_API_V1.md)
und die [synthetischen Antworten](https://github.com/joke0071/foliolab-open/blob/1661d4523333c36d61b34983b0bb7b10735ccc44/tests/fixtures/screenshot-v1.json)
aus PR #709 am Commit `1661d4523333c36d61b34983b0bb7b10735ccc44`.
Die Fixture liegt bytegleich unter `tests/fixtures/screenshot-v1.json` (Git-Blob `38b5b587d37194d52d911c9d5bbb3813b24d8ab2`).

## Einstieg und Grenzen

- `createScreenshotPreview` aus `index.js` erhält den lokalen Modell- und Revisionsleser sowie eine Simulation.
  `select` und `share` nehmen frische v1-Testanfragen entgegen. Zugelassen sind ausschließlich die drei
  Ein-Pixel-PNGs der Fixture. Nach Auswahl oder Entfernen gilt ein neuer Hinweis mit Anzahl, Empfänger
  und Kostenobergrenze. Nur `read(view().notice)` startet einen Durchlauf. Jeder Versuch hat eine eigene UUID.
  `simulate(request, {attempt, signal})` liefert `{status, text}` mit serialisiertem JSON.
  Jeder Start verbraucht die Auswahl vor dem ersten Aufruf. Fehlgeschlagene oder noch ausstehende
  Bilder müssen per `toggleImage` für einen weiteren Versuch neu ausgewählt werden. Erst dann
  erscheint „Mit OpenAI auslesen“ mit aktualisiertem Kostenhinweis wieder. Bei Teilfehlern bleiben
  erfolgreiche Zeilen und bestätigte lokale Korrekturen im Entwurf.
  `close()` verwirft ihn. Eine neue Sitzung beginnt leer.
- `mountScreenshotPreview` aus `view.js` stellt den gemeinsamen Einstieg für das Testfenster bereit.
  `pick` liefert eine neue synthetische Auswahl. Der Rückgabewert bietet `share(requests)` und `close()`.
  Es gibt keine automatische Übernahme früherer Auswahlen. Die Oberfläche ist weder in die Übersicht
  noch in den Service Worker eingebunden.
- Die lokale Prüfung verwendet `setupTypes`, `setupNumber`, Festkommaarithmetik und im
  leeren Portfolio `prepareHoldings`. Die Modellkopie wird verworfen. Die in SW629 private ISIN-Prüfung
  wird im Abgleich separat ausgeführt und gegen den Erstimport getestet. `validated` zählt nur
  gemeinsam geprüfte Erstpositionen. Teilbilder und nicht bewertbare Positionen bilden keine Gesamtsumme.
  Bei Bestand oder Historie erfolgt ausschließlich ein Vergleich. Die bisherigen Stichtage stammen aus
  markierten Eröffnungsnachweisen bzw. Depotbelegen. Der Kurszeitpunkt ist kein Mengennachweis.
  Für SW629-Token ist die im Eröffnungsweg dokumentierte Netzwerkangabe ein Hinweis für die Vorschau.
  Unbelegte Wallet-Zuordnungen erfordern Klärung.
- Der Standardeinstieg speichert nichts und erzeugt keine Käufe oder Erträge. Erst nach #686, #687 und
  Absicherung über #694 darf die spätere Integration die vorhandene revisionsgebundene Übernahme verwenden.
  Der Test mit später eingelesener CSV prüft die bestehende Sperre für Überschneidungen. Der vollständige
  Historienabgleich W04 und die Quellen- und Abschlussansichten W05/W06 bleiben getrennte Arbeitspakete.
- Vor Aktivierung fehlen unter anderem echte Medienvorbereitung und -grenzen, Autorisierung, geschützter
  Dienst #707, separate Integration in beide Clients, Cachewechsel und Gesamtprüfung. Die simulierten
  Antworten erlauben keine Aussage zur Erkennungsqualität.

## W07 P1 im isolierten Testfenster

`mountSyntheticW07` aus `w07.js` verbindet die Vorschau aus #711 (`242ce920`) mit dem
Speicher- und Rücknahmekern von SW634 (`b2a6235`). Nur das Testfenster auf
`https://preview.invalid` kann die separate IndexedDB `w07-synthetic-v1` öffnen.
Der Test fängt sämtliche Anfragen ab. Es gibt keinen Einstieg in Web oder APK.

- Die Bestätigung nennt die ausgewählten Klarna-Guthaben in EUR samt Stichtag und Zielwert.
  Die erste Auswahl durchläuft `prepareHoldings`. Spätere Änderungen bestehender Guthaben
  verwenden absolute Bestandskorrekturen ohne Kauf oder externen Zahlungsfluss.
  Jede Auswahl bindet den geprüften Entwurf an eine Revision. Die Speicherung einschließlich
  Rücknahme erfolgt in einer Transaktion. Bei Fehler oder veraltetem Stand ist Neuladen nötig.
- Nicht abgebildete, unveränderte und unklare Positionen bleiben unangetastet. Flatex und
  Wallets bleiben in der Vorschau (#686, #687). Auch neue Konten im späteren Abgleich bleiben
  dort, weil der Kern einen gemeinsamen Eröffnungsstichtag verlangt. Die Testdatenbank enthält
  nur den bestätigten Bestand mit den üblichen Nachweisen und Rücknahmedaten, keine Bilder.
- `previewFollowingCSV` ruft die bestehende CSV-Vorschau lesend auf. Der Kern schützt den
  Eröffnungsstichtag, kennt aber keine Tagesgrenze für spätere Bestandskorrekturen. Der
  Testeinstieg sperrt deshalb Entwürfe mit neu gebuchten Bewegungen bis einschließlich des
  jeweiligen Korrekturtags. Vor Produktivbetrieb muss diese Grenze im gemeinsamen CSV-Abgleich
  abgesichert werden. Die produktive CSV-Verarbeitung bleibt unverändert.

## Offline testen

Vom Repository-Stamm aus mit Node und dem vorhandenen Playwright ausführen.
`SETUP_BINARY` kann bei einem von Playwright verwalteten Chromium entfallen.

```sh
node --test tests/screenshot-preview.test.mjs tests/setup-holdings.test.mjs tests/flatex-depot-preview.test.mjs
SETUP_BINARY=/usr/bin/chromium node tests/browser-screenshot-preview.mjs
SETUP_BINARY=/usr/bin/chromium node tests/browser-screenshot-w07.mjs
```

Der Browsertest lädt die Module direkt aus dem Checkout, sperrt fremde Requests und prüft Einrichtung
und Aktualisierung bei 320, 360, 390, 412, 768 und 1440 CSS-Pixeln. Er nutzt Touch, Tastatur, ein
fokussiertes Datumsfeld und 100 bzw. 200 Prozent Grundschrift. Er ersetzt keine Geräteabnahme.
