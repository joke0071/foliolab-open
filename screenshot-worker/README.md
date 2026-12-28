# Screenshot-Worker v1 für FolioLab · deaktiviert

Separates Offline-Paket für [#707](https://github.com/joke0071/foliolab-open/issues/707).
Basis ist `899fa59526d3bf8386c34bc3231c1704ecc9da8b`. Aus Draft [#709](https://github.com/joke0071/foliolab-open/pull/709)
gelten [Vertrag](https://github.com/joke0071/foliolab-open/blob/1661d4523333c36d61b34983b0bb7b10735ccc44/docs/SCREENSHOT_API_V1.md)
und [synthetische Fixtures](https://github.com/joke0071/foliolab-open/blob/1661d4523333c36d61b34983b0bb7b10735ccc44/tests/fixtures/screenshot-v1.json)
am Commit `1661d4523333c36d61b34983b0bb7b10735ccc44`. Die lokale Kopie hat die Git-Blob-ID
`38b5b587d37194d52d911c9d5bbb3813b24d8ab2`.

Der Standardexport prüft die Testadresse `https://folio.example.invalid/api/v1/screenshots`
und sperrt die Verarbeitung. Er ignoriert sämtliche Bindings. Es gibt keinen Schalter zur Aktivierung,
keine eingerichtete Route, Vorschau, Migration, Zugangsdaten oder Verbindung zur App.

## Serverseitige Bindungen für denselben Handler

`bindServer` in `src/index.js` setzt ausschließlich `createWorker` zusammen. Ein späterer privater
Einstieg müsste im Request-Kontext nach Freigabe folgende Abhängigkeiten übergeben. Weder der
Standardexport noch Umgebungsvariablen allein verdrahten sie. Offline prüfbar mit
`node --test tests/bindings.test.mjs` im Paketverzeichnis.

- `host` als einzelner DNS-Name, `issuer` als HTTPS-Origin ohne abschließenden Schrägstrich,
  `audience` und `owner` als feste private Kennungen. Keine Ableitung aus der Anfrage.
- `verifyAccess(token, signal)` und `verifyDevice(token, signal)` müssen die unten genannten
  Prüfungen tatsächlich durchführen und die geprüften Werte gemäß `src/auth.js` liefern.
  Beide liefern dieselbe stabile `subject`-Kennung. Nur der Platzhalter `owner` gelangt ins Ledger.
- `gate` als gemeinsamer SQLite-Durable-Object-Namensraum dieser Instanz mit
  `getByName('instance')`. `Gate` in `src/gate.js` delegiert `reserve`, `finish` und `alarm` an `Ledger`.
  Nur lokale Tests binden die Klasse ein. Produktives Binding und Migration bleiben offen.
- `upperBound(signal)` muss ohne Bilddaten eine vorsichtige Kostenschätzung liefern, die **jede**
  zulässige Eingabe abdeckt. `checkPrice` lehnt Schätzungen über 5 US-Cent ab.
  `apiKey` stammt ausschließlich aus einem Worker-Secret. `transport` ist ein ausdrücklich injizierter
  Fetch ohne Wiederholung, Weiterleitung oder Inhaltsprotokollierung. Nur der feste Responses-Aufruf
  erhält den Schlüssel. Die Tests simulieren alle externen Abhängigkeiten.

## Vorbereiteter Web-Einstieg ohne Registrierung

`platform/pages.js` exportiert `onRequest` außerhalb des aktiven Functions-Verzeichnisses.
Der einzige vorgesehene Pfad bleibt `POST /api/v1/screenshots` auf der geschützten Web-Origin.
`SCREENSHOT_WEB` bezeichnet das private Service Binding auf `WebEntry.analyze` aus
`platform/worker.js`. Dieser Einstieg verwendet `analyzeWeb` und dasselbe `bindServer`.
Der direkte Standardexport bleibt gesperrt. Nur der interne Worker benötigt den gemeinsamen
SQLite-Namensraum `SCREENSHOT_GATE` und das Secret `OPENAI_API_KEY`. Die Bezeichnungen sind
Quellcode-Schnittstellen. Wrangler, Pages-Routen und Client sind unverändert.

`platform/approval.js` liefert immer `null`. Auch vollständige Umgebungsvariablen reichen
nicht zur Freigabe. Nur ein separat geprüfter privater Build dürfte beiden Diensten
jeweils lokal die folgenden freigegebenen Werte bereitstellen. Keine privaten Werte einchecken.

- `access` enthält `host`, `issuer`, `audience`, `owner` und den vertrauenswürdigen öffentlichen
  RSA-Schlüsselsatz `jwks`. Beide Seiten prüfen die signierte Access-Assertion selbst.
  Gerätezutritt bleibt in diesen Einstiegen gesperrt.
- `ceiling` ist der geprüfte vollständige Kostennachweis für `checkPrice`.
  `validUntil` begrenzt beide Nachweise in UTC-Millisekunden. Sie müssen bei Eintritt
  jeweils noch länger als die gesamte 30-Sekunden-Frist gelten.
- Reale Header und Identität, Schlüsselrotation, Preisaktualisierung, private Bindings,
  Migration, Abbruch über RPC und die unten genannten Betriebsvoraussetzungen bleiben offen.
  Die lokale Laufzeit verwendet zusätzlich `enable_abortsignal_rpc`.

`node --test tests/pages-binding.mjs` lädt die Einstiege in Miniflare mit synthetischen
Pages-Kontexten. Nur die Freigabedaten werden für den Positivfall im Speicher ersetzt.
Der simulierte Anbieter fängt den fest adressierten POST lokal ab. Weiterleitungen werden
mit dem workerd-Modus `manual` abgefangen und als Fehler behandelt.

## Privates Staging ohne Veröffentlichung

`node screenshot-worker/platform/build.mjs /privater/pfad/freigabe.json` benötigt für
`import.meta.main` Node >=24.2 und das lokal installierte `jose` 6.3.1.
Die Datei muss außerhalb des Checkouts liegen. Sie enthält
ausschließlich `worker` (Name des bestehenden Workers) und `approval` mit den oben beschriebenen
Pins. Nur öffentliche RSA-Schlüssel mit eindeutiger `kid` verwenden. Die Freigabe und der
Kostennachweis sind separat zu prüfen. Das Anbieter-Secret gehört ausschließlich in den Worker.

Der Befehl erzeugt neben der Datei ein neues privates Verzeichnis. Nur dessen `_site` enthält
statische Dateien. Die gleichrangigen `functions` und Servermodule enthalten die private
Zusammensetzung. Die öffentliche Vorlage und ihr Cache bleiben unverändert. Der private
Browserdienst enthält nur den gebundenen HTTPS-Origin und die Gültigkeitsfrist als Pins.
Das Staging stellt die Quellen, statischen Dateien und Konfigurationen zusammen.
Das Wrangler-Bundle und der Nachweis für das CPU-Budget auf Workers Free stehen noch aus.

- `pages-settings.json` ist ein [Einstellungsfragment](https://developers.cloudflare.com/api/pages/methods/edit/)
  für die bestehende Produktionskonfiguration. Bestehende Einstellungen bewahren, Vorschauen
  ausschließen und das Ziel `SCREENSHOT_WEB` einschließlich `entrypoint: WebEntry` kontrollieren.
  Eine reine Worker-Auswahl genügt nicht.
- `screenshot-worker/wrangler.jsonc` beschreibt den internen Worker mit gesperrtem HTTP-Einstieg.
  Die erste SQLite-Migration ist ausschließlich für eine bisher fehlende Klasse vorgesehen.
  Vorher Bestand und Migrationshistorie prüfen. Bestehende Reservierungen müssen erhalten bleiben.
- Vor Aktivierung bleiben insbesondere die Access-Prüfung für den exakten Host und Besitzer,
  die Schlüsselrotation und das Free-CPU-Budget der vollständigen Bildprüfung nachzuweisen.
  Rückweg über die zuvor freigegebene inaktive Version mit unverändertem Access-Schutz.
  Das Staging selbst führt keine Netzwerk- oder Deployment-Schritte aus.

## Offene Plattformentscheidung

**Welcher autorisierte Zugangsschutz kann auf dem einen HTTPS-Pfad der Web-Origin sowohl die
Access-Sitzung als auch die separat gekoppelte APK ohne Cookie und Origin zulassen?**
Vor einer Freigabe müssen beide Zugänge hinter diesem Schutz einschließlich Ablehnungen und gesperrter
Alternativhosts nachgewiesen sein. Keine Zugriffs-Ausnahme, kein APK-Service-Secret, kein zweiter Host und kein CORS.

- Laut [README](../README.md) liegt `foliolab.pages.dev` hinter Access. [Pages](../_site/_routes.json) bedient
  derzeit nur den Markt über Functions. Eine [Worker Route](https://developers.cloudflare.com/workers/configuration/routing/routes/)
  setzt eine aktive Zone und einen proxied DNS-Eintrag voraus. Diese Kontrolle über die Pages-Adresse ist nicht belegt.
- Eine [Pages Function mit Service Binding](https://developers.cloudflare.com/pages/functions/bindings/#service-bindings)
  könnte den separaten Worker intern erreichen. Die vorgeschaltete [Access-Policy](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/)
  muss den Client bereits zulassen. Eine solche Berechtigung für das Gerätetoken ist nicht nachgewiesen.
  [Service-Tokens](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/)
  benötigen ein Geheimnis. Weder ein Alias noch eine zusätzliche Domain allein löst diese Frage.

## Grenzen und Voraussetzungen

- Web erfordert eine verifizierte [Access-Assertion](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/),
  die exakte Origin und den CSRF-Header. APK erfordert einen getrennt verifizierten Bearer mit Kopplung,
  Widerrufsprüfung, Instanz, Scope und maximal 900 Sekunden Laufzeit. Beide müssen denselben freigegebenen
  Nutzer ergeben. Nur synthetische Verifikationsantworten sind vorhanden. Vor Betrieb sind etablierte
  Signaturprüfung mit Schlüsselrotation, festem Aussteller und Audience sowie ein autorisierter Geräteprüfdienst erforderlich.
  Keine selbst implementierte Kryptografie und kein Vertrauen in vom Client gelieferte Claims.
- Im gebundenen Web-Import wählt der Nutzer vor dem Versand den Bereich. Die Vorschau
  begrenzt das lokale PNG auf 360.000 Pixel, eine Kantenlänge von 960 px und 96 KiB.
  Bei zu vielen Bytes skaliert der Browser erneut aus dem gewählten Originalbereich.
  Nur das endgültige PNG wird zur Sichtprüfung angezeigt. Ein Zuschnitt gilt in der
  Bestandsprüfung immer als Teilbild. Die Sammelbestätigung bleibt separat.
  Diese Richtwerte garantieren keine bestimmte CPU-Zeit auf Workers Free.
- Ein UTF-8-JSON pro POST, höchstens 2 800 000 Bytes, genau ein kanonisches PNG bis 2 MiB,
  2048 px je Seite und 4 MP. Der gemeinsame Webkern setzt Transparenz nach Orientierung und
  Skalierung auf Weiß und kodiert verlustfrei mit `CompressionStream('deflate')`. Fehlt diese
  Funktion, bleibt das Bild lokal gesperrt. Nur RGB8 ohne Alpha oder Interlacing, jede Zeile mit
  Sub-Filter, genau IHDR, IDAT und IEND. Die ursprünglichen Ein-Pixel-Fixtures aus #709 verwenden
  Filter 0. Die Worker-Tests stellen sie bei gleichen RGB-Werten auf Sub um.
  Der Server prüft CRC, exaktes Zlib-Ende, begrenzte Entpackung und jede Zeile. Er komprimiert die
  geprüften Zeilen verlustfrei neu. Ab 256 KiB prüft eine Stichprobe von höchstens 4096 Bytes,
  ob viele Nullwerte vorliegen. Dann versucht der Worker zunächst Z_RLE. Diese Variante kann
  größere Dateien erzeugen. Falls sie das Limit überschreitet oder das Bild ungeeignet ist,
  folgen wie bisher Stufe 1 und bei Bedarf die Standardstufe. Die Grenze bleibt bei 2 MiB.
  Die Stichprobe entscheidet ausschließlich über die Kompression. Alle Bildzeilen werden geprüft.
  CPU- und Speicherbudget bei parallelen Anfragen vor Betrieb prüfen.
- Pro Instanz muss **ein** gemeinsames [SQLite-Durable-Object](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/)
  die Operationen aus `src/ledger.js` einschließlich Löschalarm ausführen. Die Transaktion prüft Duplikate
  vor den Limits und reserviert intern immer 50 000 Mikro-USD (5 US-Cent) je Bild.
  Erst ein synchronisierter Beleg für Nutzer, Versuch, Zeitpunkt, aktiven Platz und vollen Betrag
  erlaubt den simulierten Aufruf. Höchstens ein laufender Versuch und 16 Starts je gleitenden 60 Sekunden.
  Das interne Reservierungslimit beträgt 1 USD pro UTC-Tag. Weder die Reserve je Bild noch das
  Tageslimit garantieren eine Obergrenze für die Anbieterrechnung.
  Solange der Platz belegt ist, kann kein weiterer Aufruf starten. Die Minutenfrist zählt konservativ
  ab Abschluss, auch wenn die Bestätigung der Reservierung verzögert eintrifft. Dadurch kann die
  Begrenzung länger greifen und auch vor Versand abgebrochene Versuche mitzählen.
  Nur bei bestätigter Reservierung und nachweislichem Stopp vor Aufruf des Transports wird der Betrag
  freigegeben. Ab dem Aufruf und bei ungewissem Ausgang bleibt er voll angerechnet, auch bei einem
  synchronen Fehler oder Abbruch. Eine spätere Freigabe ist ausgeschlossen. Die 24-Stunden-Sperre bleibt erhalten.
  Ein unbestätigter Abschluss kann den Platz bis zum Ablauf blockieren. Bereinigung per
  [Alarm](https://developers.cloudflare.com/durable-objects/api/alarms/) und beim nächsten Versuch.
  Neue IDs können erneut Kosten auslösen. Keine Wiederholung oder Ergebnisablage.
- Nur die Tests liefern **fiktive** Preise in Nano-USD je Token. Die simulierte Anfrage fordert den
  Standardtarif (`service_tier: 'default'`) an. Der tatsächliche Tarif und die Kosten können abweichen.
  Fehlt das Betreiber-Secret oder eine belastbare aktuelle Kostenschätzung, bleibt der Dienst gesperrt.
  Die Schätzung muss Bild, Auftrag, Schema und sämtliche Ausgabeanteile bis 4096 Tokens zu aktuellen
  Tarifen abdecken. [Modellversion](https://developers.openai.com/api/docs/models/gpt-5.4-mini)
  und Detailstufe sind feste Parameter der Simulation. Der Zeitrahmen von 30 Sekunden umfasst den gesamten POST.
  Abbruch signalisiert den Stopp und verwirft verspätete Ergebnisse. Eine bereits gestartete Verarbeitung kann Kosten verursachen.
- Das simulierte [Responses-Format](https://developers.openai.com/api/docs/guides/images-vision)
  enthält nur bereinigte Pixel als Data-URL, feste Instruktion und [striktes Schema](https://developers.openai.com/api/docs/guides/structured-outputs).
  Keine Tools, Dateien oder Weiterleitungen. Die Prüfung verwirft fehlerhafte Ausgaben vollständig.
  Ungenutzte Antwortstreams werden bei frühen Fehlern abgebrochen.
  Für Konten sind nur die sichtbaren Kurzbezeichnungen Depot, Wallet, Konto, Flex, Festgeld oder Vertrag
  mit optionalem Einzelbuchstaben zugelassen. Andere Kontonamen sowie sensible oder unklare Bezeichnungen
  soll der Anbieter als `null` liefern. Unsichere Freitexte und ISIN mit eingetragenem Wert führen zur Ablehnung.
  Muster für Kontaktangaben, längere Nummern und vertrauliche Kennungen können legitime Texte ausschließen
  und sensible Inhalte übersehen. Der Worker kann weder die Herkunft aus dem Bild noch die Vertraulichkeit
  der übrigen Texte verifizieren. Sensible Angaben vorab ausschneiden und Vorschläge lokal prüfen und bestätigen.
  Die Ein-Pixel-Fixtures belegen ausschließlich Transport und Verarbeitung.
- Nur Sperrdaten und Zähler im Ledger. Kein Bild, Text, Inhaltsabdruck, Ergebnis oder Zugangsdaten im Speicher
  des Durable Objects. Keine Protokollierung, alle Antworten mit `Cache-Control: no-store`.
  [Anbieteraufbewahrung](https://developers.openai.com/api/docs/guides/your-data) ist auch bei `store: false` möglich.
  Vor Betrieb sind Logs und Traces entlang des gesamten Pfads, CSP, Service Worker, Datenschutzhinweise,
  Kostenfreigabe und Abschalten am Zugang separat zu prüfen. Dieses Paket ändert keine dieser Ebenen.

## Lokal prüfen

Im Verzeichnis `screenshot-worker` mit Node ab 22.13 das Paket über seinen Export testen.
Die Tests verwenden flüchtiges SQLite und ausschließlich synthetische Daten.

```sh
npm test
git hash-object tests/screenshot-v1.json
```

Der zusätzliche Laufzeittest lädt die echten ES-Module in workerd und ruft sie intern mit
synthetischen Requests auf. Er prüft die Standardsperre, einen falschen Host und konkurrierende
Anfragen am selben SQLite-Durable-Object. Externe Requests sind im Test gesperrt.
Nur die optionale Installation des lokalen Testwerkzeugs benötigt die Paketregistry.

```sh
npm install --no-save --ignore-scripts --no-audit --no-fund miniflare@4.20260730.0
node tests/workerd.mjs
```
