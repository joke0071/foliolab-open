# Sentiment / VWCE: begrenzter Quellenentscheid

Prüfung: 28.11.2026, 23:30–23:33 Europe/Vienna. Ausgangspunkt: `executionDelta.cloudflare20261128` am Dokumentationscheckpoint `2e08814d186b7839423ee051e04c6b6c78f04053`. Keine Produktdatei geändert, kein Konto registriert, keine Bedingungen angenommen, kein Kontakt zu Dritten. Fünf neue Primärseiten inhaltlich geprüft; anschließend Suchbudget beendet. Suchtreffer ohne Öffnung sind keine qualifizierte neue Datenquelle.

## Entscheidender neuer Versuch: CMC keyless

Offizielle Dokumentation führt ausdrücklich den schlüssellosen Pfad `GET https://pro-api.coinmarketcap.com/public-api/v3/fear-and-greed/latest` auf. Keine Authentifizierung/Signup erforderlich für diese Probe. Der Pfad ist ein anderer, dokumentierter Zugang als frühere fehlgeschlagene Projektabrufe. Daher genau **ein** neuer Probeabruf; keine Retry-Schleife.

Originalmessung: [cmc-keyless-probe.json](cmc-keyless-probe.json). Request 2026-11-28T22:30:00.887167Z, Antwortdatum 22:30:05 GMT, HTTP **500**, JSON `INTERNAL_SERVER_ERROR`, `credit_count: 0`. Body 141 Bytes, SHA-256 `6059f26a5dc0b9edfd3ee5905cbb915ea5765da735fa5e0556afce5818fd7267`. Kein Indexwert oder Datenzeitpunkt geliefert. Belegt: der veröffentlichte Pfad antwortet mit CMC-Fehlerformat; erfolgreicher Datenzugang oder Produktionseignung sind nicht bewiesen. Abbruchbedingung erreicht. Wiederaufnahme bei geänderter Anbieterverfügbarkeit oder vorhandenem autorisierten Basic-Projektzugang, nicht durch wiederholtes Abfragen im selben Lauf.

## CMC-Rechteentscheidung

Quellen:

1. https://coinmarketcap.com/api/documentation/pro-api-reference/keyless-public-api — Abruf heute; Keyless-Pfad und Fear-and-Greed explizit dokumentiert. Dokument verweist auf gemeinsames IP-Limit, keine konkrete Produktionslizenz für einen anonymen gemeinsamen Cache.
2. https://coinmarketcap.com/api/pricing/ — Abruf heute; Basic kostenlos, laut aktueller FAQ kommerzielle Nutzung für ein Produkt bis 100.000 Nutzer. Die FAQ empfiehlt für Produktion ausdrücklich Basic-Key oder bezahlten Plan. Integration als Teil eines Produkts für persönlichen, nichtkommerziellen Endnutzergebrauch wird von eigenständigem Datenweiterverkauf unterschieden.
3. https://pro.coinmarketcap.com/user-agreement-commercial/ — direkter Abruf lieferte eine generische API-Landingpage statt vollständiger Vertragsbedingungen. Der Suchindex liefert zwar einen Lizenztext; dieser wurde **nicht** als vollständiger aktueller Vertrag behandelt. Vertragsstand/Attribution/Beendigung bleiben dadurch zu qualifizieren.
4. https://coinmarketcap.com/api/documentation/guides/best-practices/ — Abruf heute; befürwortet legitimes lokales Caching für Produktbetrieb und nennt einen gemeinsamen Vorabruf mit anschließender Nutzerbedienung aus Cache als Muster, vorbehaltlich Commercial Terms. Feldvalidierung und begrenzte Backoff-Behandlung werden empfohlen.

Matrix für konkretes FolioLab-Produkt:

| Aspekt | Ergebnis |
|---|---|
| Quelle / Index | CMC eigener Crypto Fear and Greed, dokumentierter Pfad |
| Abruf | einmaliger Keyless-Abruf zulässig dokumentiert; tatsächlich HTTP 500 |
| Projekt / Nutzerkreis | FolioLab-Produktbindung unter bestehendem Basic-Account noch nicht belegt; aktuelle Preisseite nennt Personal-Endnutzer und Produktgrenze |
| Verarbeitung | Anzeige integrierten Indexwertes grundsätzlich im Produktumfang beschrieben; konkrete aktuelle Commercial Terms nicht vollständig abrufbar |
| Cache | Betriebscache offiziell als Muster beschrieben; kein unbegrenztes Historienarchiv daraus ableitbar |
| Anzeige / Attribution | integrierte Anzeige unter Basic allgemein beschrieben; konkrete Attributionsklausel nicht verifiziert |
| Vertragsstand | Preis-/Doku aktueller Abruf; vollständiger anwendbarer Vertrag offen |
| Kosten | Basic laut Preisseite kostenlos; keine Aktivierung vorgenommen |
| Produktionsverhalten | nicht geprüft, da weder erfolgreicher Indexabruf noch bestehender autorisierter Projektkey vorliegt |

**Entscheidung:** CMC-Teil weiter vorbereiten, keine Produktionsfreigabe und keine Paketabnahme. Keyless-Dokumentation schließt die technische Zugangsannahme teilweise, ersetzt aber weder erfolgreiche Datenantwort noch Produktbindung und vollständige Vertragsqualifikation. Frühere Behauptung „Basic grundsätzlich nur persönliche Nutzung“ wäre mit aktueller Preisseite unvereinbar; die aktuelle Basic-Kommerzialisierungsfreigabe ist als neues Teilindiz zu dokumentieren.

Kleinster nächster implementierbarer Schritt ohne neue Zugänge: isolierter deaktivierter CMC-Adapter mit injiziertem Transport, strengem Bereich 0–100 und gültigem Datenzeitpunkt, getrenntem `observedAt`/`fetchedAt`, Quelle und sichtbarem Stale-Zustand, Timeout, begrenztem Retry und Ablehnung von HTTP 500/429 als Datenwert. Tests mit dokumentierten synthetischen Antworten, keine vorgetäuschten Originaldaten. Serverkey ausschließlich Runtime-Secret; Cache/Endpoint vor Rechtequalifikation nicht öffentlich aktivieren. Für Aktivierung müssen existierender autorisierter Basic-Key, konkret anwendbarer Vertrag inklusive Attribution sowie erfolgreicher Providerabruf belegt sein.

## CNN separat

Eine gezielte offizielle Suche nach freigegebenem Fear-and-Greed-Feed/Embed auf `commercial.cnn.com` lieferte keinen passenden Treffer. Bekannte allgemeine Content-Sales-Seite wurde nicht erneut als scheinbarer Nachweis gelesen. Kein ausdrücklich freigegebener Originalfeed/Embed, kein bestehender Projektrechtebeleg. **Entscheidung:** keine CNN-Integration aktivieren, kein Wrapper/Scraping. Wiederaufnahme ausschließlich mit offizieller konkreter Feed-/Embed-Freigabe oder vorhandenem Projektrechtebeleg. Ein CMC-Teilabschluss würde #405 nicht schließen.

## VWCE #124: neuer Rechtekandidat vor Datenprüfung verworfen

5. https://live.deutsche-boerse.com/en/disclaimer-en — aktueller Direktabruf der Bedingungen für „Download Price History“. Kostenlose FWB-Datennutzung ist nur bei ausbleibender Kommerzialisierung gewährt. Der Text zählt auch das Angebot von aus diesen Daten gebildeten Mehrwertdiensten an Dritte zur gebührenpflichtigen Kommerzialisierung. Ein öffentlicher Portfolio-Benchmark ist damit ohne gesonderten Rechtebeleg kein eindeutig zulässiger kostenloser Auslieferungsweg. **Dieser konkrete Website-Downloadweg wird als Produktionskandidat verworfen**, bevor umfangreiche Historie abgerufen wird. Es wurde keine Aussage behauptet, dass dessen tatsächliche Reihe IE00BK5BQT80/Xetra/EUR seit 25.07.2019 vollständig ist. Keine Datenintegration.

Bekannter historischer Bucket-403 nicht wiederholt, Delayed-Dienst nicht erneut als 2019-Historie behandelt. Alternative offizielle Suchtreffer zu Marketplace/A7 liefern kostenpflichtige Angebote/Trials, kein vorhandenes kostenloses Konto mit Anzeigerecht; keine Anmeldung/Trial-Aktivierung. Restlücke: frei abrufbare vollständige Zielreihe **plus** konkretes Anzeige-/Speicherrecht. Wiederaufnahme erst bei neuem Rechte-/Datenkandidaten, der beide harten Voraussetzungen erfüllt.

## Paketstand

#405 und #124 bleiben offen. Kein vollständiges Folgepaket geschlossen. Teilfortschritt: dokumentierter neuer CMC-Zugang einmal tatsächlich geprüft, aktueller Basic-Rechtehinweis qualifiziert, Website-Downloadweg für VWCE vor Datenarbeit verworfen. Gesamtstand bleibt 18/29, solange andere Abnahmen keinen neuen vollständigen Nachweis liefern.
