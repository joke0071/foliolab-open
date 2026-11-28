# Isolierte CMC-Vorbereitung

Stand 28.11.2026. Keine Verbindung zu FolioLab-App, Worker, Build oder Deployment. Keine Abnahme von #405. Kein CNN-Feed, keine Lizenz und keine Provider-Originalantwort werden simuliert. Die Testdaten und Berechtigungsscheine sind ausschließlich synthetisch. Auslieferung bleibt standardmäßig `disabled`, ohne Netzwerk-, Schlüssel- oder Cachezugriff.

`node --test cmc-sentiment.test.mjs` führt die gezielten Negativ- und Zustandsprüfungen aus. Der letzte Lauf steht in `test-results.log`. Das Modul benötigt Node >=20 oder eine kompatible serverseitige Laufzeit mit Fetch, AbortController und structuredClone. **Nicht in ein Clientbundle aufnehmen.**

## Aktivierungsgates vor jeder späteren Integration

1. Bestehender, bereits autorisierter kostenloser CMC-Basic-Projektzugang für FolioLab muss nachgewiesen werden. Neue Konten, Zahlungen oder Vertragsannahmen werden durch diesen Code nicht erzeugt. Der Adapter liest ausschließlich den serverseitig bereitgestellten Key und ruft den festen HTTPS-Endpunkt auf. Redirects sind gesperrt. Keyless bleibt ein separat dokumentierter technischer Probeweg und wird nicht als Produktionsfreigabe ausgegeben.
2. Die tatsächlich anwendbaren aktuellen Bedingungen müssen für genau FolioLab geprüft sein: Index, Produktbindung, persönlicher Nutzerkreis, Abruf, Verarbeitung, Cachefrist, integrierte Anzeige, Attribution, Laufzeit/Beendigung und Kosten. Die aktuelle Preisseite ist ein Teilbeleg; sie ersetzt den vollständigen Vertragsstand nicht. Das dokumentierte Problem der generischen Commercial-Terms-Landingpage bleibt offen.
3. Ein **vertrauenswürdiger serverseitiger Berechtigungsprüfer** muss die überprüften Zugangs- und Rechtebelege gegen ein internes, administriertes Register prüfen. `verifyAuthorization` ist dieser Integrationsanschluss, kein Lizenzscanner. Er darf keine vom Browser/Request gelieferten Grants oder Booleans übernehmen. Auch gültig aussehende Referenzstrings in einem Objekt beweisen kein Recht. Die Schema-/Scopechecks des Adapters sind zusätzliche Sicherungen, keine unabhängige Fach- oder Rechtsfreigabe. Ohne den Prüfer bleibt die Defaultentscheidung `deny` bestehen.
4. Der Prüfer gibt ausschließlich nach erfolgter Originalprüfung einen zeitlich begrenzten Grant mit exaktem `SCOPE`, Belegreferenzen, erlaubter Cachefrist und überprüfter Attribution zurück. Er darf keine Keys, Cookies, Tokens oder privaten Belege zurückgeben. Belegreferenzen bleiben im Server; die Antwort enthält nur Quelle/Index, Wert, Datenzeit, Abrufzeit, Anzeigezustand und freigegebene Attribution. Der Prüfer muss Widerruf abbilden. Er wird bei Cachezugriff sowie erneut nach Providerantwort oder Fehler und unmittelbar vor jeder Wertausgabe geprüft; Entzug/Prüferausfall sperrt auch den alten Cachewert. Zeit und Datengrenzen werden nach den asynchronen Prüfer-/Cachezugriffen neu gelesen. Wird währenddessen die Frischegrenze überschritten, liefert dieser Aufruf keinen als frisch bezeichneten Wert und startet keine zusätzliche Abrufschleife.
5. Ein erfolgreicher Originalabruf muss das erwartete Antwortformat bestätigen. Der vorbereitete Parser erwartet `status.error_code === 0`, numerisches `data.value` in [0,100] und einen echten UTC-ISO-Zeitpunkt in `data.update_time`. Das ist ein **noch nicht durch erfolgreichen Projektabruf bestätigter Parserkandidat**. Keine Ersatznahme des Serverstatuszeitpunkts, keine String-/Nullkonvertierung und kein stiller Zugriff auf alternative undokumentierte Zeitfelder. Erst bei abweichender Originalantwort gezielt anpassen und erneut prüfen.

Der Defaultprüfer ist absichtlich nicht durch eine Konfigurationsoption wie `rights=true` aktivierbar. Der im Test enthaltene synthetische Allow-Prüfer darf nicht in produktive Konfiguration übernommen werden.

## Technischer Vertrag

| Zustand | Bedeutung |
|---|---|
| `disabled` | Zugang/Rechte nicht nachgewiesen, verfallen, widerrufen oder nicht prüfbar. Kein Wert wird ausgegeben. |
| `fresh` | Gültiger berechtigter Wert aus erfolgreichem Abruf oder frischem Cache. Datenzeit und Abrufzeit bleiben getrennt. |
| `stale` | Aktualisierung fehlgeschlagen; vorheriger Wert liegt noch innerhalb aller Daten-, Cache- und Lizenzgrenzen. Anzeige muss die Veraltung offen nennen. |
| `unavailable` | Kein zulässiger Wert vorhanden oder der technische Cachezugriff fehlt. Kein Null-/Neutralwert als Ersatz. |

Standardgrenzen: Cache frisch bis 15 Minuten nach Abruf; maximaler Cache 24 Stunden und zusätzlich nie länger als die überprüfte Lizenzfrist; Daten maximal 48 Stunden alt; Zukunftstoleranz 60 Sekunden; Request inklusive Body maximal 5 Sekunden. Diese Werte sind technische Vorbereitung, keine vom Anbieter gewährten Lizenzfristen. Der kleinere Cachehöchstwert gilt. Aktueller Tagesindex darf legitim älter sein als der Abrufzeitpunkt; UI darf beide nicht gleichsetzen.

Ein dedizierter Cache enthält genau einen versionierten Wert für den festen Index/Endpunkt. Derselbe Adapter fasst gleichzeitige Aufrufe zu einem Abruf zusammen und gibt unabhängige Kopien zurück. Bei Rückgang der Datenzeit wird die neue Antwort abgelehnt; der bekannte Zeitboden wird auch aus einem abgelaufenen gespeicherten Wert übernommen. Cache-/Providerfehler und Geheimnisse erscheinen nur als feste öffentliche Fehlerzustände. Die Datenzeit wird niemals durch die Abrufzeit ersetzt. Keine Wiederholungsschleife; jeder misslungene Refresh beendet diesen Versuch.

## Integrationsgrenzen

- Nur nach erfüllten Gates isoliert in den Server übernehmen, anschließend eigener Review. Noch kein Routing-/UI-/SW-Change vorhanden.
- Für mehrere Serverinstanzen braucht der Host einen geeigneten gemeinsamen Cache und einen globalen Singleflight/Lock beziehungsweise begrenzten Scheduler. Die lokale Zusammenfassung ist **keine** verteilte Sperre. Ein pro Request neu gebauter Adapter wäre kein gemeinsamer Cache.
- Cache muss zuverlässig, begrenzt und vom Index/Produkt isoliert sein. Der Host muss Zeitlimits für Berechtigungsprüfung, Keyleser und Cachezugriffe garantieren. Das implementierte Requestlimit umfasst Fetch und JSON-Body; es begrenzt diese injizierten Infrastrukturzugriffe nicht.
- Cachegrenzen im Adapter sperren die Ausgabe. Ein Cachehost muss zusätzlich echte Löschfristen und gegebenenfalls atomaren Berechtigungs-/TTL-Abgleich für seine eigene Speicherung umsetzen: ein bereits laufendes asynchrones `cache.set` lässt sich durch eine spätere Grantprüfung nicht rückwirkend ungeschehen machen. Das gilt insbesondere bei Widerruf während eines langsamen Schreibens. Diese Vorbereitung zertifiziert keine physische Datenlöschung oder verteilte Transaktion.
- Veraltete Daten bleiben nur während der aktuell bestätigten Rechte verfügbar. CMC wird niemals zu CNN umetikettiert; ein CMC-Wert schließt die CNN-Anforderung nicht.
- HTTP-Routing benötigt nach späterer Rechtefreigabe eine eigene Prüfung gegen eigenständige öffentliche Datenweitergabe. Ein ungeprüfter offener Rohdatenproxy darf nicht aus diesem Adapter entstehen.
- Fehler-/Trace-Logging muss Query-/Headerwerte, Keys und Rohantworten aussparen. Diesen Code nicht mit einem HTTP-Debuglogger betreiben, der Autorisierungsheader aufzeichnet.

## Kleinste echte Probe nach neuem Eingang

Nach vorhandenem gültigem Basic-Projektzugang **und** vollständigem überprüftem Rechtebeleg: zunächst nur auf isoliertem Server und mit dediziertem leeren Cache exakt einen GET gegen den festen Endpoint ausführen. Kein Browserkey, keine erneute Registrierung, keine wiederholten 429/500-Versuche. HTTP-Status, Hash des privaten Originalbodys, Belegzeit, Schemafelder und `data.update_time` prüfen. Ergebnis darf erst bei bestandenem Schema/Scopecheck in den Cache gelangen. Danach einmal Cache-Readback und ein injizierter Providerfehler: maximal zwei echte Netzwerkrequests sind hierfür nicht nötig, da der Fehler transportseitig lokal erzeugt werden kann. Anschließend Gate entziehen und verifizieren, dass der Cachewert nicht mehr ausgegeben wird. Erst danach separate Entscheidung über Integration, Produktionscache und authentifizierte Liveprüfung.

Der tatsächlich ausgeführte Keyless-Probeabruf bleibt separat gesichert: `../cmc-keyless-probe.json` lieferte HTTP 500. Die hier ausgeführten Tests verwenden keinen echten CMC-Abruf. Paketstand unverändert 18/29.

## Unabhängiges Hilfsreview der Vorbereitung

Der neue Prüfstand umfasst 17/17 synthetische Tests. Eine unabhängige Gegenprobe belegte zuvor eine Wertausgabe nach Grantablauf während eines verzögerten Berechtigungsprüfers. Die Vorbereitung liest die Zeit nun nach dem Await und prüft Berechtigung sowie Daten-/Cachefristen nochmals unmittelbar vor der Ausgabe. Regressionen verzögern den Prüfer, Cache-Read, Cache-Write und abschließenden Prüfer mittels Deferred-Promise; weitere Kontrollen widerrufen den Grant während des Cache-Read und überschreiten die Frischegrenze. Keine echten Providerrequests, Zugangs- oder Rechtefreigaben, keine App-/Workeranbindung.
