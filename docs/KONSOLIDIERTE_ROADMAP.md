# FolioLab Open · Verbindliche Entwicklungsroadmap

## 1. Produktstand und Fortschritt · 2. Dezember 2026

**Projektabschluss bedeutet die Freigabe des alltagstauglichen Einzelplatz-Kerns.** Der Kern umfasst das lokale Portfolio, die unterstützten Importe, das führende Buchungsjournal mit FIFO und Kapitalflüssen, die vorhandenen Direktaktionen und jüngsten Rücknahmen, nachvollziehbare Bewertungslücken, Offline-Nutzung und sichere Wiederherstellung. Für die Erweiterungsphase gilt seit 2. Dezember die freigegebene Etappe in Abschnitt 4.

**4 von 4 Abschlusskriterien erfüllt.** Technische Liefergegenstände **2/2**, öffentliche Aussagen **1/1**, Auslieferungsnachweis X10 **1/1**. Der Einzelplatz-Kern ist für SW448 freigegeben. Die historischen Kennzahlen bleiben **6/6 Kernbereiche, 18/29 Folgepakete und 7/7 AP-Verträge**. Die erste Ausbauetappe wird getrennt gezählt.

**Historischer Statusabgleich am 2. Dezember 2026 vor Roadmap-Commit `99d58a7`.** Main [`b17801bb`](https://github.com/joke0071/foliolab-open/commit/b17801bbf9ba6b4fd55f2c73864bac0cf6bcb071) enthält SW449 und die in [#506](https://github.com/joke0071/foliolab-open/pull/506) integrierte technische FIFO-Jahresrechnung. [Main-Lauf 46747058311](https://github.com/joke0071/foliolab-open/actions/runs/46747058311) bestand einschließlich Access-Prüfung, Paketabnahme in drei Browsern und gemeinsamem Freigabejob. Der jüngste belegte authentifizierte Abruf mit passenden HTML- und Worker-Bytes gehört zu **SW448**, 1. Dezember, 19:51:56 MEZ. Abschnitt 3 enthält beide Messungen. Für SW449 belegt der [Access-Job](https://github.com/joke0071/foliolab-open/actions/runs/46747058311/job/143014118420) den erwarteten Login-Redirect.

**SW451 · #507 am 2. Dezember 2026.** Main-Merge [`1050090`](https://github.com/joke0071/foliolab-open/commit/1050090c94d48d63dff4fd702ceca4f96cac1139), [Main-Release 46868054634](https://github.com/joke0071/foliolab-open/actions/runs/46868054634), [Cloudflare-Deployment `c7192b31`](https://github.com/joke0071/foliolab-open/runs/143414705875) und authentifizierter X10-Abruf um 12:07:51,939 MEZ sind belegt. Der Produktivtest speicherte mit „+ Erste Position“ einen synthetischen Anbieter, ein Depot, eine ETF-Position über 2,5 Anteile und genau einen Eröffnungsbestand. Die Produktivbuchung blieb beim Wiederöffnen erhalten. Der Betreiber hat den Offline-Nachweis am bytegleichen Releasepaket für AP48.ON.8 akzeptiert. [SW451-Beleg](release-evidence/sw451-ap48-on8.json)

**SW452 · #508 am 2. Dezember 2026.** WebAPK-Manifest auf Main integriert. [`68827b0d`](https://github.com/joke0071/foliolab-open/commit/68827b0d499b540ff2e9d48233bcd6bd11188ef1) · [Main-Release 46919404952](https://github.com/joke0071/foliolab-open/actions/runs/46919404952) · [SW452-Beleg](release-evidence/sw452-ap45-e08t.json). Karte 2 ist mit akzeptierten Grenzen für den authentifizierten X10-Abruf und die physische X08-Probe abgeschlossen. [#427](https://github.com/joke0071/foliolab-open/pull/427) wurde am 3. Dezember als isoliertes FLH04-Prüfmodell in den [FLH04-Featurezweig](https://github.com/joke0071/foliolab-open/commit/03156f1d2fa38d5ede095b269757741be60b93b8) gemergt.

| Gegenstand | Geprüfter Stand |
|---|---|
| Produkt und Main | Kernabnahme SW447 aus dem [Main-Merge `240d12ca`](https://github.com/joke0071/foliolab-open/commit/240d12ca0d003d3e381e2bb0adf9bfa6cdb290e4) von [#504](https://github.com/joke0071/foliolab-open/pull/504). Dialoge, Installationshilfe und Q05 sind im selben Produktstand integriert. Das Cloudflare-Pages-Deployment auf [foliolab.pages.dev](https://foliolab.pages.dev/) und der erwartete anonyme Access-Redirect sind für diesen Commit bestätigt. [Cloudflare-Prüfung](https://github.com/joke0071/foliolab-open/actions/runs/46687793995/job/142801610301) |
| Portfolioanalyse | Erweiterungsstand SW448 mit [Audit, Integration und aktuellem Releasebeleg in #505](https://github.com/joke0071/foliolab-open/pull/505). Gelieferte Analysen und Grenzen sind unten dokumentiert. |
| Abnahmereichweite | SW447 mit grünen Main-Pflichtjobs und grüner Paketabnahme in Chromium, Firefox und WebKit. Chromium protokolliert 174 SHA-256-Übereinstimmungen mit dem ausgecheckten Release, 11 Prüfgruppen und 22 Axe-Scans. Die Q05-Backup-Hilfe war im Paket auch nach Offline-Neustart sichtbar. [Main-Release](https://github.com/joke0071/foliolab-open/actions/runs/46687793995) · [Chromium-Paketbeleg](https://github.com/joke0071/foliolab-open/actions/runs/46687793995/artifacts/15512529381) · [Firefox/WebKit-Paketbeleg](https://github.com/joke0071/foliolab-open/actions/runs/46687793995/artifacts/15514249824) |
| SW445-Produktionsabnahme | SW445 ist seit 1. Dezember 2026, 14:42 MEZ, auf Cloudflare Pages als `LIVE_ACCEPTED` dokumentiert. Die Freigabe gehört zum [Merge `7ed19af4`](https://github.com/joke0071/foliolab-open/commit/7ed19af496bccde55dd07eb2b9284a7bb2d6306d) und seinem [Main-Release](https://github.com/joke0071/foliolab-open/actions/runs/46647563744) mit erfolgreichem Cloudflare-Check und Paketabnahme in allen drei Browsern. |
| Schutz des Kerns | IndexedDB, atomare Speicheroperationen, Revisionsschutz, gemeinsame Import-/Replay-/Projektionspfade, nachvollziehbare Herkunft und sichere Altbestandsmigration bleiben verbindlich. Ein reproduzierter Datenverlust, eine Fehlbuchung/-bewertung oder eine irreführende Datenschutzaussage im unterstützten Kern wird mit Fundstelle und Auswirkungen separat ausgewiesen. Der Textbefund unten ist Q05 zugeordnet. |

## 2. Abgeschlossene und verifizierte Arbeitspakete

| Paket | Verifizierter Vertrag | Implementierung, Test und Integrationsbeleg |
|---|---|---|
| AP01 | Zitate, eingebettete Trenner und logische Kopfzeile | `csv-records.js`, `csv-batch.test.mjs`, [#482](https://github.com/joke0071/foliolab-open/pull/482) |
| AP02 | Gemeinsamer Byte-Einstieg, Profil, Fundstelle und Fehler für Picker/Drop | `csv-intake.js`, `shared-import.test.mjs`, [#490](https://github.com/joke0071/foliolab-open/pull/490) |
| AP03 | Stabile Quell-/Konten-/Assetbindung, Überlappung und Mehrdeutigkeit im Entwurf | `import-identity.js`, `draftSharedImportIdentity`, Umbenennen/Altbelege/Restore in `shared-import.test.mjs`, [#491](https://github.com/joke0071/foliolab-open/pull/491) |
| AP04 | Beleggruppen, Nettoeffekt, verlustfreier FolioLab-Buchungs-CSV im abgenommenen Umfang | `shared-import.js`, `booking-csv.js`, getrennte Ausführungen, Storno, Split und ISIN-Wechsel in `shared-import.test.mjs`, [#495](https://github.com/joke0071/foliolab-open/pull/495) |
| AP05 | Gemeinsamer Replay, FIFO-Restbasis 30 und Gewinn 15 bei Käufen 10/30 und Verkauf 25. Tagesvermögen 100/103/105 bzw. 100/102/104 nach Gebührenkorrektur | `transactions.js`, `historical-portfolio-value.js`, [#497](https://github.com/joke0071/foliolab-open/pull/497), [SW440](https://github.com/joke0071/foliolab-open/actions/runs/46504689001) |
| AP06 | Mehrdateiimport, Direktbearbeitung/-löschung im qualifizierten Umfang. Bis zu drei jüngste Aktionen innerhalb 24 Stunden, letzter Vorzustand nach Offline-Neustart | `atomic-storage.js`, `booking-management.js`, `browser-booking-durable-undo.mjs`, [#498](https://github.com/joke0071/foliolab-open/pull/498), [SW441](https://github.com/joke0071/foliolab-open/actions/runs/46522875755) |
| AP07.1–.6 | Eröffnungen, Cutoff ganzer Gruppen, Journalverlauf, UNKNOWN, Migration und Leerzustände. Zwei belegte Werte zu 120 EUR ohne weitere Flüsse ergeben 0 % IZF und TTWROR | `journal-migration.js`, `ap07-journal-history.test.mjs`, `browser-ap07-entry-states.mjs`, [#500](https://github.com/joke0071/foliolab-open/pull/500), [SW443](https://github.com/joke0071/foliolab-open/actions/runs/46613661218) |

Die sechs Kernbereiche und die 18 abgenommenen Folgezeilen behalten ihre ursprüngliche Reichweite. Ein historischer Broker-, Gerätesync- oder Lizenznachweis lässt sich aus keiner dieser Abnahmen ableiten. Die [vollständigen AP01–AP07-Prüfberichte einschließlich Zwischenfehlern](https://github.com/joke0071/foliolab-open/blob/3d1f09ef19db93c577b6689437da9cbf238817e4/docs/KONSOLIDIERTE_ROADMAP.md) bleiben erhalten.

### Bereits belegte Teilkriterien aus dem Restarbeiten-Audit

| Abgenommen | Belegter Umfang und Grenze |
|---|---|
| ✓ AP42 · U01/U05 | AP06 ermöglicht direkte Buchungsaktionen und die jüngste gültige Rücknahme, auch nach Offline-Neustart. Bis zu drei Vorzustände innerhalb von 24 Stunden. Beleggebundene Rücknahmen einzelner Anbieter bestehen ebenfalls. [Speicherpfad](../src/atomic-storage.js) · [AP06](https://github.com/joke0071/foliolab-open/pull/498) |
| ✓ AP43 · I04/I05/I10 | EUR-Kontoanlage am Dateieinstieg, 120 Reihenfolgen im Fünfquellenfall, 10.000 Datenzeilen und belegte flatex-Fälle mit Teilfüllung, extern finanziertem Sparplan, Storno, Split und ISIN-Wechsel. [Importtests](../tests/shared-import.test.mjs) |
| ✓ AP43 · E04.T/I06 | Belegorientierte Jahresansicht und separat abgerechneter Stückrest sind umgesetzt. Bei positivem Barausgleich direkt an Split, Swap oder Merger greift die sichere Ablehnung. [Jahresansicht](../tests/annual-overview.test.mjs) · [Stückrest und Gegenfälle](../tests/ledger-multistep-fx-corporate.test.mjs) |
| ✓ AP44 · E05.T | Typisierte ETH-Cursor, Vergleich von wiederholtem Ein-Seiten-Abruf und Vollabruf, Schleifen-/Reorg-/Scopeprüfungen, dazu öffentliche Blockscout-Seitenpaare. [Resume-Tests](../tests/ethereum-history.test.mjs) · [Öffentliche Originalpaare](https://github.com/joke0071/foliolab-open/blob/94ec689a/docs/release-evidence/sw321-eth-cursor-public-2026-11-16.json) |
| ✓ AP45/AP48 · E07.T/Q01/Q03 | Update, Offline-Wiederöffnung und gefüllte/leere Header im dokumentierten SW445-Umfang. Loader, Long-Press, Ring, Filter und Installationsaktion bleiben im bestehenden Regressionsgate. |
| ✓ AP46 · V01/V02/E10.C/E10.S | Listingvergleich, datierte FX-Gegenprüfung und lokale, rechtegebundene Kursübernahme; beide Sentiment-Fixtures mit Quellen-, Stale- und Offlineprüfung. Produktiv sind Alternative.me und ein eigener US-Indikator. [Kurscache](../src/history-evidence-cache.js) · [Indikatoren](../src/market-indicators.js) · [Fixture-Nachweis](https://github.com/joke0071/foliolab-open/issues/405#issuecomment-7058618529) |
| ✓ AP47/AP48 · Q02/Q03 | Optionales Drive-Backup, Verschlüsselung und lokaler Restore bestehen. Kursaktualisierung standardmäßig täglich; Kurs-CSV unter den erweiterten Optionen der Position. [Drive](../src/drive-backup.js) · [Frequenz](../src/refresh-frequency.js) · [Positionsdetail](../src/position-detail-ui.js) |

### AP49 · Parallele Release-Abnahme und gemessene CI-Wirkung

**Umgesetzt und gemessen.** [#503](https://github.com/joke0071/foliolab-open/pull/503) verkürzt die Paketabnahme nach dem Cloudflare-Check. Beide Jobs prüfen dieselbe Release-SHA mit den vorhandenen Browserversionen und Prüffällen. Jobbezogene Logs, Screenshots und Paketnachweise sind inklusive Commit und Laufversuch zuordenbar. Der gemeinsame Freigabecheck verlangt zwei erfolgreiche Jobs.

| Regulärer Main-Lauf | Gesamtdauer | Paketabnahme | Ersparnis gesamt / Paketabnahme |
|---|---:|---:|---:|
| [SW443](https://github.com/joke0071/foliolab-open/actions/runs/46613661218) | 62:06 | 44:50 | — |
| [SW444](https://github.com/joke0071/foliolab-open/actions/runs/46628157270) | 61:53 | 43:56 | — |
| [#503 auf SW445, Merge `a42d7fab`](https://github.com/joke0071/foliolab-open/actions/runs/46664070418) | 52:29 | 33:12 | 9:37 / 11:38 gegenüber SW443, 9:24 / 10:44 gegenüber SW444 |
| [SW447, Merge `240d12ca`](https://github.com/joke0071/foliolab-open/actions/runs/46687793995) | 56:20 | 35:06 | 5:46 / 9:44 gegenüber SW443, 5:33 / 8:50 gegenüber SW444 |

Die Paketdauer misst vom ersten Browserjobstart bis zum letzten Browserjobende. [Chromium](https://github.com/joke0071/foliolab-open/actions/runs/46664070418/job/142714038798) lief 13:39 und [Firefox/WebKit](https://github.com/joke0071/foliolab-open/actions/runs/46664070418/job/142714038690) 33:12. Die Browserjobs starteten zwei beziehungsweise drei Sekunden nach Cloudflare. Beide [Nachweispakete für Chromium](https://github.com/joke0071/foliolab-open/actions/runs/46664070418/artifacts/15500932288) und [Firefox/WebKit](https://github.com/joke0071/foliolab-open/actions/runs/46664070418/artifacts/15502007130) sowie der [gemeinsame Freigabecheck](https://github.com/joke0071/foliolab-open/actions/runs/46664070418/job/142737018825) sind dem Merge-Commit zugeordnet.

**Abnahme.** Der [Pflichtlauf am finalen PR-Integrationsstand](https://github.com/joke0071/foliolab-open/actions/runs/46660728551) und der Main-Release waren grün. Die Workflow-Vertragstests prüfen auch Teilerfolg, Abbruch, übersprungene Jobs und Commit-Zuordnung. Der App-Cache blieb SW445. Weitere Zeitvergleiche bei regulären Releases sind optional. AP49 und Q06 sind für den Einzelplatz-Kern vollständig abgenommen.

Queue ab Erstellung des Laufs bis Start des Planjobs: SW443 4 s, SW444 2 s, #503 4 s. Beide Artefakte des ersten parallelen Laufs tragen die vollständige Merge-SHA und Versuch 1.

### Gelieferte Portfolioanalyse und Jahresrechnung

**Umsetzung SW448.** Ein aufklappbarer Bereich in Positionen zeigt Gewichte am positiven Gesamtbestand, auch für archivierte Anlagen. ISIN mit gültiger Prüfziffer, eindeutige Kryptoidentität und Fiatwährung sind gruppierbar. Fehlende EUR-Bewertungen lassen das betroffene Instrument und die Prozentwerte offen. Die Detailzeilen nennen Anbieter, Konto und Position. In Verlauf → Rendite ergänzen die belegte Periodenüberleitung und ein aufklappbarer Risikoverlauf die bestehenden Kennzahlen. Gipfel, Tal und erste beobachtete Erholung beziehen sich auf die gewählten Bewertungstage. Bei unterbrochener Reihe entfällt die Dauer. Buchungen → Erträge zeigt Jahreswerte, bei gewähltem Jahr Monatswerte. Der ausdrücklich typisierte Staking-Reward ohne EUR-Ertragsbeleg erscheint als offene Einzelposition. Dadurch wird auch der gefilterte Netto-Ertrag bei betroffenen Buchungen als offen ausgewiesen. Diese fachliche Korrektur ist im [Regressionstest](../tests/portfolio-analysis.test.mjs) belegt. Der bekannte Saldo bleibt als unvollständig gekennzeichnet.

**AP43/E04.T · Technischer Umfang SW449.** Die Buchungsansicht zeigt die Periodenrechnung lesend aus demselben Journal und derselben FIFO-Projektion. Der Depotumfang enthält eigene Positionen und ausschließlich diesem Depot über Handelsbuchungen zugeordnetes Verrechnungsguthaben desselben Anbieters. Gemeinsam verwendetes Guthaben bleibt außerhalb. Depotübergreifende Wertpapiertransfers brauchen einen datierten EUR-Marktwert. Die Auswertung weist übertragene unrealisierte Gewinne und Verluste dem jeweiligen Besitzzeitraum zu. Kaufgebühren und beim Verkauf einbehaltene Abzüge gehen einmal ein. Separate Steuerbuchungen und Dividenden bleiben als Einzelbelege lesbar. Fehlende Stichtagskurse, historischer EUR-FX, nicht belegte Anschaffungen und ungeklärte Buchungen halten die betroffenen Beträge offen. X04 und Aussagen zur österreichischen Steuerbasis benötigen den unabhängigen Nachweis.


**Lokale Abnahme.** 1.640 Node-Tests am Erweiterungsstand, einschließlich sieben neuer Regressionsfälle. Der [Browsertest](../tests/browser-portfolio-analysis.mjs) verwendet ein aus einem Backup wiederhergestelltes Portfolio, prüft die regulären Einstiege, Tastatur, 320 und 1440 CSS-Pixel sowie Offline-Neustart mit 200 % CSS-Zoom. Die Sichtprüfung zeigte zwei Darstellungsfehler. Die Instrumentzeilen verwenden jetzt auch im Positionentab das zweispaltige Raster. Im Drawdown-Diagramm verwenden Kurve und Tastaturmarker auf Mobilgeräten und Desktop dieselbe Zeichenfläche. Beide Geometriebedingungen sind im Browsertest abgesichert. Die schmale Aktionsleiste und die Achsenaufteilung bei Vergrößerung wurden ebenfalls geprüft. Die neuen Ansichten wurden lokal in Chromium, Firefox und WebKit geprüft. Beim zusätzlichen WebKit-Lauf blieb der emulierte Offline-Aufruf hängen. Nach tatsächlichem Stoppen des lokalen Webservers wurden alle drei Ansichten aus dem Cache erneut geöffnet und bedient. Der Chromium-Pflichtfall und die bestehenden Paketprüfungen bleiben erhalten. PR- und Main-Releasebelege stehen bei [#505](https://github.com/joke0071/foliolab-open/pull/505).

## 3. Vier Kriterien für den Projektabschluss

| Kriterium | Status | Was den Haken auslöst |
|---|---|---|
| #504 · Dialoge und Installationshilfe | **✓ Erfüllt.** [PR #504](https://github.com/joke0071/foliolab-open/pull/504), [Merge `240d12ca`](https://github.com/joke0071/foliolab-open/commit/240d12ca0d003d3e381e2bb0adf9bfa6cdb290e4) und [gemeinsame Paketabnahme](https://github.com/joke0071/foliolab-open/actions/runs/46687793995/job/142827275689) gehören zu demselben SW447-Produktstand. | Dialogumfang und Installationshilfe sind in Main integriert. Chromium, Firefox und WebKit bestätigten die Dialoggeometrie, Scrollsperre, Schließen und Fokus-Rückgabe bei 390 und 1280 CSS-px. Verwerf- und Schreibschutz sowie Offline-Betrieb wurden ebenfalls geprüft. |
| AP49 / Q06 · erste reguläre Zeitmessung | **✓ Erfüllt.** #503 integriert und erster regulärer Main-Lauf vollständig ausgewertet. | Beide Browsergruppen, gemeinsamer Check, SHA-gebundene Artefakte, Queue und Vergleich mit SW443/SW444 sind in Abschnitt 2 belegt. |
| Q05 · öffentliche Produkt- und Datenschutzaussagen | **✓ Erfüllt.** Die korrigierten [README-Passagen](https://github.com/joke0071/foliolab-open/blob/240d12ca0d003d3e381e2bb0adf9bfa6cdb290e4/README.md#L88) sind auf Main veröffentlicht. Die [Backup-Hilfe](https://github.com/joke0071/foliolab-open/blob/240d12ca0d003d3e381e2bb0adf9bfa6cdb290e4/index.html#L226) wurde im aus diesem Commit gebauten [SW447-Release-Paket](https://github.com/joke0071/foliolab-open/actions/runs/46687793995) online und nach Offline-Neustart geprüft. | Backup-Inhalt, Drive-Authentifizierung und Behandlung historischer Daten stimmen mit der Implementierung überein. |
| X10 · PIN-geschützte Produktivinstanz | **✓ Erfüllt für SW448.** [Main-Release](https://github.com/joke0071/foliolab-open/actions/runs/46703197082) und [Cloudflare-Prüfung](https://github.com/joke0071/foliolab-open/actions/runs/46703197082/job/142854898197) für `89cac46c` erfolgreich. | Der autorisierte Abruf um 19:51:56 MEZ lieferte App-HTML und Service Worker mit HTTP 200. Beide Prüfsummen, beide Schutzheader und der Cache entsprechen dem Release. [Beide Messungen](release-evidence/sw448-x10.json) |

### Belege zu Q05 und X10

Der [Vollbackup-Abschnitt](https://github.com/joke0071/foliolab-open/blob/240d12ca0d003d3e381e2bb0adf9bfa6cdb290e4/README.md#L88) und die [Backup-Hilfe](https://github.com/joke0071/foliolab-open/blob/240d12ca0d003d3e381e2bb0adf9bfa6cdb290e4/index.html#L226) beschreiben den Ausschluss von Google-Zugriffstokens und privaten Geräteschlüsseln aus dem Backup sowie den kurzlebigen Zugriffstoken für Anfragen an Google. Die README beschreibt [den Umgang mit alten Gesamtwertlisten](https://github.com/joke0071/foliolab-open/blob/240d12ca0d003d3e381e2bb0adf9bfa6cdb290e4/README.md#L169) und [die Herkunft der Einzelverläufe](https://github.com/joke0071/foliolab-open/blob/240d12ca0d003d3e381e2bb0adf9bfa6cdb290e4/README.md#L216) aus Journal, Eröffnungen und datierten Quellen. Die Offline-Gegenprobe nutzte einen neuen Tab bei gesperrtem Netzwerk und aktivem Service Worker `foliolab-open-v447`. [Drive-Transport](../src/drive-backup.js) · [Vollbackup](../src/complete-backup.js) · [Migration](../src/journal-migration.js)

Die Referenzwerte gelten jeweils für die genannten Paketbytes. SW447 bezeichnet den Kernstand `240d12ca0d003d3e381e2bb0adf9bfa6cdb290e4`. Für den finalen X10-Abruf von SW448 müssen Cacheversion und beide SHA-256 mit dem grünen Main-Release aus [#505](https://github.com/joke0071/foliolab-open/pull/505) übereinstimmen.

| Pfad | Kernstand SW447 | Portfolioanalyse SW448 |
|---|---|---|
| `/` (`index.html`) | `1068dc01f046b4553f2605b76066f2a06e2396313892e186ef01a94f1114b866` | `55d112581ab56907f8b10f10a849afc13019d9e6daaf5a1c7b51d4e572bb3513` |
| `/sw.js` | `cf959e09a46f1195ca76c0b52d21c36fd9265f897fb91ca98ea378dba67e8710` | `71f18f1b0539339c42d5397bf04b6e123a062d9919ccfef6992804b11ddadbe4` |

Am **1. Dezember 2026 um 19:00:40,317 MEZ** (`2026-12-01T18:00:40.317Z`) lieferte der autorisierte Betreiberabruf für beide Pfade HTTP 200 und die erwarteten Schutzheader. Der Worker entsprach SW448. Die HTML-Prüfsumme `93f4ca8bd9867399e09ce4bea3fa876405af5b8a16d352bf8cc7513a2b6f36db` wich vom Paket ab. Die Ursache des ersten Befunds ist ungeklärt.

Am **1. Dezember 2026 um 19:51:56,067 MEZ** (`2026-12-01T18:51:56.067Z`) las die geschützte Prüfseite in einer zweiten autorisierten Browsersitzung beide Antworten direkt von `https://foliolab.pages.dev`. Beide Pfade lieferten HTTP 200 mit CSP `frame-ancestors 'none'` und `X-Frame-Options: DENY`. Die HTML- und Worker-Hashes stimmen mit der SW448-Spalte überein. Der Worker meldete `foliolab-open-v448`. Dieser Abruf erfüllt X10 für den geprüften Produktcommit. [Messwerte beider Sitzungen](release-evidence/sw448-x10.json) · [Headerkonfiguration](../_site/_headers) · [Paketfreigabe](https://github.com/joke0071/foliolab-open/actions/runs/46703197082/job/142875594826)

Der Cloudflare-Check meldet für `89cac46c` das Deployment `35e307e0` um 18:26:56 MEZ. Um 18:45 MEZ prüfte `cloudflare-access` den erwarteten Login-Redirect auf der Produktionsdomain und der SHA-gebundenen Deployment-Domain. Das Chromium-Artefakt enthält `release-checkout.txt` und `live/report.json` mit Commit, Paket-Prüfsummen und dem lokalen Runner-Server als Quelle. Der nachfolgende Commit `9a8bac46` dokumentiert den Betreiberabruf. Er enthält ausschließlich Roadmap-Änderungen und weist keinen Cloudflare-Check auf. [Cloudflare-Deployment](https://github.com/joke0071/foliolab-open/runs/142842264774) · [Access-Job](https://github.com/joke0071/foliolab-open/actions/runs/46703197082/job/142854898197) · [Chromium-Paketbeleg](https://github.com/joke0071/foliolab-open/actions/runs/46703197082/artifacts/15521385522)

**X10 für die geschützte Instanz.** Der vorhandene Main-Job prüft zusätzlich die Access-Anmeldung am Pfad `/x10`. Für den authentifizierten Teil die [Prüfseite](https://foliolab.pages.dev/x10) als erste Seite in einem frischen privaten Fenster öffnen und normal anmelden. Die Seite registriert keinen Service Worker. Nur bei unkontrolliertem Fenster liest sie die beiden festen Pfade `/` und `/sw.js` direkt mit deaktiviertem HTTP-Cache. „Nachweis kopieren“ liefert die beiden HTTP-Status, SHA-256, CSP, X-Frame-Options, Cacheversion, Origin und UTC-Zeit. Den kopierten Beleg mit den Bytes von `index.html` und `sw.js` im selben grünen Main-Release vergleichen. Die Prüfseite liest weder Geräteportfolio noch Cookies aus und sendet den Beleg an keinen Dienst. Eine erfolgreiche Paketprüfung, die anonyme Anmeldung oder ein Beleg eines anderen Stands reichen jeweils nur für ihren eigenen Prüfumfang.

**X10 für SW451.** Der authentifizierte Abruf auf `https://foliolab.pages.dev` um `2026-12-02T11:07:51.939Z` lieferte HTTP 200 für `/` und `/sw.js`. Die HTML- und Worker-Hashes stimmen mit dem Paket aus [`1050090`](https://github.com/joke0071/foliolab-open/commit/1050090c94d48d63dff4fd702ceca4f96cac1139) und [Main-Release 46868054634](https://github.com/joke0071/foliolab-open/actions/runs/46868054634) überein. Beide Antworten tragen CSP `frame-ancestors 'none'` und `X-Frame-Options: DENY`. Der Worker meldete `foliolab-open-v451`. Beim erneuten Öffnen der Produktiv-Origin war genau ein Eröffnungsbestand „SYNTHETISCH SW451 ETF“ mit +2,5 Anteilen sichtbar. Die Offline-Wiederöffnung gelang am bytegleichen Paket bei abgeschaltetem Server. Der Betreiber hat die fehlende Netztrennung in der Cloud-Sandbox für SW451 als Testumgebungs-Einschränkung akzeptiert. [SW451-Beleg](release-evidence/sw451-ap48-on8.json) · [Cloudflare-Access-Check](https://github.com/joke0071/foliolab-open/actions/runs/46868054634/job/143426025651)

**X10 für SW452.** [`68827b0d`](https://github.com/joke0071/foliolab-open/commit/68827b0d499b540ff2e9d48233bcd6bd11188ef1) · [Main-Release 46919404952](https://github.com/joke0071/foliolab-open/actions/runs/46919404952) · [SW452-Beleg](release-evidence/sw452-ap45-e08t.json). Der Main-Release und der Cloudflare-Access-Check sind grün. Der anonyme Abruf auf `https://foliolab.pages.dev/x10` lieferte erneut HTTP 302. Der vorhandene Cloud-Chrome-Kontext zeigte unter `/x10` erneut die Portfolioübersicht. In einem separaten Chromium-Kontext ohne Cookies und Worker scheiterte die erste Navigation vor einer HTTP-Antwort. Ein frisches Firefox-Profil erreichte am 2. Dezember 2026 um 17:10:23 UTC über den konfigurierten Proxy mit aktiver TLS-Zertifikatsprüfung die Cloudflare-Access-Anmeldung. Der HTTP-200-Status gehört zur Anmeldeseite. Der Betreiber akzeptiert die ausstehende Cloudflare-Access-Anmeldung als Sandbox-Grenze für Karte 2. Die direkt aus [`e8e5314`](https://github.com/joke0071/foliolab-open/commit/e8e5314bb62aa2d65a19e82f505759206e9a1b5e) gelesenen Dateien `index.html` und `sw.js` stimmen bytegenau mit dem SW452-Produktcommit überein. Beide SHA-256 entsprechen der Release-Referenz und der Worker enthält `foliolab-open-v452`. Die statische Regel `/*` in [`_site/_headers`](../_site/_headers) setzt für beide Routen CSP `frame-ancestors 'none'` und `X-Frame-Options: DENY`. Die authentifizierte Messung der produktiven Antworten steht aus.

## 4. Priorisierte Erweiterungen und erste Ausbauetappe

**Etappe 1 · 7/7 abgeschlossen.** Freigegeben sind genau die Karten **1, 2, 3, 4, 5, 7 und 8**. Karte 1 (#507 / AP48.ON.8) ist für SW451 abgeschlossen. Karte 2 (#508 / AP45/E08.T) ist für SW452 mit Betreiberfreigabe und akzeptierten X10- und X08-Einschränkungen abgeschlossen. Karte 3 (#509 / AP46/V01) ist für SW453 abgeschlossen. Karte 4 (#510 / AP46/V02) ist für SW454 abgeschlossen. Karte 5 (#511 / AP46/E09.T / PA05 lokal) ist für SW455 abgeschlossen. Die Karten 7 und 8 sind gemeinsam für SW456 auf [`63f64d0`](https://github.com/joke0071/foliolab-open/commit/63f64d00bf9f339d8ad92422c959474422f7180d) abgenommen. [PR #512](https://github.com/joke0071/foliolab-open/pull/512), [Prüfkorrektur #513](https://github.com/joke0071/foliolab-open/pull/513), [Main-Release 47125110946, Versuch 1](https://github.com/joke0071/foliolab-open/actions/runs/47125110946/attempts/1) und [Beleg](release-evidence/sw456-ap48-q04-allocation-plan.json) dokumentieren Umsetzung und Abnahme. Die übrigen **24 Karten** bilden den bewerteten Folgeumfang. Der Zähler steigt je Liefergegenstand einmal nach technischer Prüfung, Main-Integration, zugeordnetem Release und fachlicher Produktabnahme. SHA, SW, Prüfläufe, Beleg und Reichweite werden in der betreffenden Tabellenzeile nachgetragen.

**Bewertung.** Die sechs Einzelwerte stehen in der Reihenfolge Alltag (30 %), Korrektheit/Datenqualität (25 %), Nutzen für Folgepakete (15 %), Zuverlässigkeit/Datensicherheit (15 %), Aufwandsgunst (10 %) und Bedienung (5 %). Skala 0–5, Gesamtscore als gewichtete Summe. Hohe Aufwandsgunst steht für geringen Aufwand oder ein günstiges Aufwand-Nutzen-Verhältnis. S, M, L und XL bezeichnen den relativen Restaufwand. Die Priorität berücksichtigt außerdem Releasefolge, fachliche Voraussetzungen und externe Nachweise. Ein bestätigter kritischer Fehler im unterstützten Ablauf erhält P0 mit Soll/Ist, Fundstelle und Auswirkung.

**Leseschlüssel.** „Alt“ bezeichnet den Main-Plan vom 1. Dezember: N = nächstes UI-Paket, O = optional, B = bedingt/später, I = bedingte Produktidee, – = neue konkrete Releaseaufgabe. Nr. 1–31 sind die Kartennummern aus der Freigabe. Gemeinsame AP- oder X-IDs verweisen auf denselben Vertrag. Die einzelnen Liefergegenstände unterscheiden sich durch ihren ausgewiesenen Umfang.

| Nr. | Paket und Liefergegenstand | Alt → neu | Einzelwerte | Score | Aufwand | Abhängigkeit | Status | Beleggrenze / noch erforderlich |
|---:|---|---|---|---:|---|---|---|---|
| 1 | **#507 / AP48.ON.8** · Onboarding abschließen | N → P0 | 5/4/4/4/4/4 | 4,30 | M | AP05–07, Dialog #504 | Etappe 1 · SW451 produktiv abgenommen | [`1050090`](https://github.com/joke0071/foliolab-open/commit/1050090c94d48d63dff4fd702ceca4f96cac1139) · [Main-Release 46868054634](https://github.com/joke0071/foliolab-open/actions/runs/46868054634) · [SW451-Beleg](release-evidence/sw451-ap48-on8.json) · X10 und Buchungspersistenz auf der Produktiv-Origin, Offline-Wiederöffnung am bytegleichen Paket |
| 2 | **#508 / AP45/E08.T** · WebAPK auf Android abnehmen | – → P0 | 5/5/4/2/2/4 | 4,05 | S | #507 auf Main | Etappe 1 · SW452 abgeschlossen mit akzeptierten Einschränkungen | [`68827b0d`](https://github.com/joke0071/foliolab-open/commit/68827b0d499b540ff2e9d48233bcd6bd11188ef1) · [Main-Release 46919404952](https://github.com/joke0071/foliolab-open/actions/runs/46919404952) · [SW452-Beleg](release-evidence/sw452-ap45-e08t.json) · X10 statisch verifiziert · X10-Anmeldung und X08-Geräteprüfung als Einschränkungen akzeptiert · fehlender Vollbildstart laut Betreiber |
| 3 | **AP46/V01** · Listing und Bewertungsbeleg | O → P1 | 5/5/5/4/3/4 | 4,60 | M | Lokaler Katalog, AP05/AP07 | Etappe 1 · abgeschlossen (SW453) | [#509](https://github.com/joke0071/foliolab-open/pull/509) · [`d8ebf66`](https://github.com/joke0071/foliolab-open/commit/d8ebf665ee8eff702a58f39a098fb92d4d6791cd) · [Main-Release 46943434873, Versuch 2](https://github.com/joke0071/foliolab-open/actions/runs/46943434873/attempts/2) · [SW453-Beleg](release-evidence/sw453-ap46-v01.json). Listing, Bewertungsbeleg und FX-Konflikttest am geprüften Produktstand. |
| 4 | **AP46/V02** · Fehlende Intervalle nachladen | O → P1 | 5/5/5/2/4/5 | 4,45 | M–L | V01 samt grünem FX-Schutztest | Etappe 1 · abgeschlossen (SW454) | [#510](https://github.com/joke0071/foliolab-open/pull/510) · [`1e97e4a`](https://github.com/joke0071/foliolab-open/commit/1e97e4abfb25ab48d5496aa3025d261c9f43c92d) · [Main-Release 47056886958, Versuch 1](https://github.com/joke0071/foliolab-open/actions/runs/47056886958/attempts/1) · [SW454-Beleg](release-evidence/sw454-ap46-v02.json). Fehlintervalle, Wiederaufnahme und FX-Schutz am geprüften Paket. |
| 5 | **AP46/E09.T / PA05 lokal** · Lokaler Benchmark im Verlauf | B → P2 | 4/5/4/3/3/4 | 4,00 | M | V01-Regeln, AP05/AP07 | Etappe 1 · abgeschlossen (SW455) | Lokaler EUR-Vergleich mit unabhängiger TWR-Probe · [Beleg](release-evidence/sw455-ap46-local-benchmark.json) |
| 6 | **AP46/E09.T · X12** · Automatische VWCE-Referenz | B → P2 | 3/4/2/2/1/4 | 2,80 | M | Lokaler Vergleich, V01/V02 | Folge · extern bedingt | X12 für lizenzierte adjustierte Vollserie ab Ersthandel |
| 7 | **AP48/Q04.Z** · Zielgewichte und Abweichung | I → P3 | 5/4/4/3/3/4 | 4,05 | M | PA01, bestehende EUR-Bewertung | Etappe 1 · abgeschlossen (SW456) | Zielpflege, Kontonenner, Bewertungslücken und Restore · [`63f64d0`](https://github.com/joke0071/foliolab-open/commit/63f64d00bf9f339d8ad92422c959474422f7180d) · [Main-Release 47125110946, Versuch 1](https://github.com/joke0071/foliolab-open/actions/runs/47125110946/attempts/1) · [Beleg](release-evidence/sw456-ap48-q04-allocation-plan.json) |
| 8 | **AP48/Q04.S** · Monatsbetrag verteilen | I → P3 | 5/4/3/3/3/4 | 3,90 | M | Q04.Z, Dezimalarithmetik | Etappe 1 · abgeschlossen (SW456) | Budgeterhaltung, Centrest, Restore und unveränderte Journalrevision · [`63f64d0`](https://github.com/joke0071/foliolab-open/commit/63f64d00bf9f339d8ad92422c959474422f7180d) · [Main-Release 47125110946, Versuch 1](https://github.com/joke0071/foliolab-open/actions/runs/47125110946/attempts/1) · [Beleg](release-evidence/sw456-ap48-q04-allocation-plan.json) |
| 9 | **AP43/E02.TR** · Trade Republic Österreich | O → P4 | 4/5/4/3/2/4 | 3,90 | M | AP02–05, gemeinsamer Import | Folge · generisch vorhanden | X02 für regionales Originalpaar und tatsächliches Settlement |
| 10 | **AP43/I05** · flatex-AT-Varianten | O → P4 | 4/5/4/4/2/4 | 4,05 | M | Vorhandener flatex-Pfad | Folge · SW458 Classic EUR abgenommen | [PR #515](https://github.com/joke0071/foliolab-open/pull/515) · [Main-Release](https://github.com/joke0071/foliolab-open/actions/runs/47186851260/attempts/1) · [SW458-Beleg](release-evidence/sw458-ap43-flatex-classic-distribution.json) |
| 11 | **AP43/I03 · I04** · Dauerhafte CSV-Zuordnung | O → P4 | 4/4/4/3/3/4 | 3,75 | M | Generischer Mapper, AP02/03 | Folge · SW460 abgenommen | [PR #517](https://github.com/joke0071/foliolab-open/pull/517) · [Main-Release](https://github.com/joke0071/foliolab-open/actions/runs/47211698929/attempts/1) · [SW460-Beleg](release-evidence/sw460-ap43-csv-mapping-templates.json) |
| 12 | **AP43/E01.T** · Kraken-Order und FX | O → P4 | 3/5/4/3/2/3 | 3,55 | M | Kraken-Ledger und gemeinsamer Import | Folge · SW461 synthetisch abgenommen | [PR #518](https://github.com/joke0071/foliolab-open/pull/518) · [Main-Release](https://github.com/joke0071/foliolab-open/actions/runs/47288645023/attempts/1) · [SW461-Beleg](release-evidence/sw461-ap43-kraken-order-fx.json) · X01 offen |
| 13 | **AP43/E02.BP** · Bitpanda-Stichtag und BCI25 | O → P4 | 3/5/3/3/2/3 | 3,40 | M | Bitpanda-Import und Kontobeleg | Folge · teilweise umgesetzt | X03 für Cash und Indexkomponenten desselben Stichtags |
| 14 | **AP43/E04.T · X04** · AT-Jahresreport qualifizieren | O → P4 | 4/5/4/4/1/3 | 3,90 | M | SW449, AP05, AT05 | Folge · technisch integriert | X04 für Jahresreport, Einzelereignisse und unabhängige Bestätigung |
| 15 | **AP43/I06** · Gemischte Kapitalmaßnahmen | O → P4 | 3/5/4/4/1/3 | 3,60 | L | AP04/05, SW346 | Folge · Stückrest abgenommen | Mischfall mit unabhängiger Mengen-/Cash-/FIFO-Probe |
| 16 | **AP43/I07** · Weitere Ereignisklassen | O → P4 | 2/5/3/3/1/3 | 3,00 | M je Klasse | AP04/05 und Quelladapter | Folge · einzelne Rollen belegt | Genau ein neuer Ereignistyp je qualifiziertem Fall |
| 17 | **AP43/I01 · I02** · Weitere Broker und Dialekte | O → P4 | 3/5/3/2/2/3 | 3,25 | M je Dialekt | AP02–05, Profilkatalog | Folge · dialektabhängig | X05 je Anbieter, Version, Rolle und Endsaldo |
| 18 | **AP42/U01 · U02** · Älteren Import selektiv zurücknehmen | O → P5 | 4/5/4/4/1/2 | 3,85 | L | AP03–07, lokale Undo-Berechtigung | Folge · jüngstes Undo abgenommen | A nach unabhängigem B und Sperre bei Abhängigkeit |
| 19 | **AP42/U03 · U04 · U05** · Verknüpfte Objekte verwalten | O → P5 | 3/4/4/4/1/3 | 3,35 | L | U01/U02, Gegenpostings und Replay | Folge · begrenzte Direktaktionen vorhanden | Umkehrbarer und gesperrter Verbund je Objekttyp |
| 20 | **AP45/I10 · E06.T** · 50.000 und 100.000 Buchungen | O → P5 | 3/4/4/4/3/3 | 3,55 | M | 10k-Referenz, Speicher-/Importlimits | Folge · Lastmessung offen | 50k/100k Journal und Dateizeilen getrennt messen |
| 21 | **AP45/E07.T · Q01 / AP47/Q02** · Recovery und reales Backup | O → P5 | 4/5/4/5/1/3 | 4,05 | M–L | CAS, PWA-Update, Vault und Drive-Backup | Folge · Kern-Recovery abgenommen | Realer Restore, Eviction und Drive-Lebenszyklus getrennt |
| 22 | **AP45/E08.T · E06.T** · Native Plattform- und Datenschutzprüfung | O → P5 | 3/4/3/4/2/4 | 3,35 | M | X08/X09-Teilmessungen, TRUST01 | Folge · native Restfälle offen | Geräte-/OS-/Zeitbeleg; #508-Messung nur einmal verwenden |
| 23 | **AP48/Q04.F** · Gespeicherte Filter | I → P5 | 3/2/2/3/4/5 | 2,80 | S | Bestehende Positions-/Buchungsfilter | Folge · bedingt | Konkreter wiederkehrender Filter, Persistenz und Restore |
| 24 | **AP48/Q04.D** · Datensparsamer Diagnoseexport | I → P5 | 2/2/3/4/2/4 | 2,55 | S–M | Bestehende Diagnose und Datenschutzverträge | Folge · bedingt | Supportfall, Positivliste und rein lokaler Export |
| 25 | **AP44/E03.T · W01** · Staking und Auszahlung | O → P6 | 2/5/3/3/1/2 | 2,95 | L | Wallet-Historie, P-Chain/Sonic-Belege | Folge · Teilrollen belegt | X06 bzw. lückenloser Vorwärtslauf bis zum Slot |
| 26 | **AP44/E05.T · W02** · Wallet-Fortsetzung und Überschneidung | O → P6 | 2/5/3/3/2/3 | 3,10 | M | ETH-Cursor und vorhandene Bridges | Folge · allgemeiner Cursor belegt | Zusätzlichen kombinierten Einstieg gegen Vollabruf prüfen |
| 27 | **AP43/I08** · Lesende Börsen-API | O → P6 | 2/3/3/2/1/2 | 2,30 | L je Quelle | Adapter und Importvorschau | Folge · bedingt | X05 für autorisierten Lesezugang und reale Abdeckung |
| 28 | **AP43/I09 · FLH06** · PDF-Belege auf Machbarkeit prüfen | O → P6 | 2/3/2/2/2/3 | 2,30 | S–M Studie | Lokale Belegvorschau und CSV-Abgleich | Folge · Machbarkeitsprüfung | Mehrseitiges Muster, Grenzen und CSV-Dublette |
| 29 | **AP46/E10.C** · Originalindex CoinMarketCap | O → P6 | 1/2/1/2/2/3 | 1,60 | M | Marktindikatoren und CMC-Fixture | Folge · Adapter isoliert | X13 für autorisierte Anzeige und Cache |
| 30 | **AP46/E10.S** · Originalindex CNN | O → P6 | 1/2/1/2/1/3 | 1,50 | M | Marktindikatoren und Quellen-Fixture | Folge · Originalfeed offen | X14 für offiziellen Datenweg und Nutzungsrechte |
| 31 | **AP47/E11.T · FLH04** · Verschlüsselter Mehrgeräte-Sync | O → P6 | 2/4/3/5/1/2 | 3,00 | XL | Drive-Backup, Vault, CAS und #427 | Folge · isoliertes Modell | X15 Kryptoreview, X16 OAuth, Geräte und unabhängiger Readback |

### Entwicklungsfolge und verbindliche Abnahmegrenzen

1. **Zwei getrennte Auslieferungen in der Reihenfolge #507 → #508.** Zuerst #507 auf den dann aktuellen Main rebasen, integrieren und AP48.ON.8 mit SW451 produktiv abnehmen. Danach #508 von seinem geprüften Ausgangskopf `234ed6bc` auf Main **einschließlich #507** rebasen. Beide PRs ändern `index.html` und haben am geprüften Ausgangsstand byteidentische `sw.js`. Beim zweiten Release die Manifest-Anbindung mit der integrierten Oberfläche zusammenführen und die Worker-Revision zwingend von **SW451 auf SW452** erhöhen. Update einer bestehenden Installation und frische WebAPK-Installation getrennt prüfen.
2. **X10 und X08.** Jedem Produktstand seinen eigenen Beleg zuordnen. Nach #508 für SW452 den frischen authentifizierten X10-Abruf gemäß Abschnitt 3 protokollieren. Er wird nach erfolgreichem Byte- und Headervergleich der aktuelle Auslieferungsbeleg. Beide SW448-Messungen und der Beleg zu #507 bleiben erhalten. Für Karte 2 hat der Betreiber den Abschluss mit statischer X10-Prüfung sowie den unten dokumentierten Einschränkungen für X10 und X08 freigegeben. Auf realem Android Betriebssystem, Chrome-Version, Gerät, Datum, Start vom Launcher und tatsächlichen Anzeigemodus dokumentieren. Bei derselben Sitzung Offline-Wiederkehr und Basislatenz bis zur sicheren Bedienung samt Messbedingungen für E06.T/E08.T miterfassen. Die Basisbeobachtung qualifiziert nur diesen Gerätepfad. Karte 20 enthält die Lastmessung, Karte 22 die übrigen nativen Fälle.
3. **V01 → V02.** V01 verwendet strikt den lokalen Katalog und vorhandene Bewertungs-/FX-Belege. Neue Kursprovider und verpflichtende API-Schlüssel liegen außerhalb des Pakets. Bei Mehrdeutigkeit bleibt die Auswahl offen. Vor V02 ist folgender Regressionstest verbindlich: gleicher Provider, gleiche Position und gleicher Bewertungstag, gespeicherter FX 0,90, eingehender FX 0,80, `replace=false`. Auf `b17801bb` akzeptierte [retainedHistoryDraft](../src/history-evidence-cache.js) den geänderten Wert. Der vorhandene [Dialog](../src/booking-history-ui.js) überspringt bereits belegte FX-Tage. Ein weiterer Test hält die Rate konstant und ändert nur das Referenzdatum. In beiden Konfliktfällen muss der Speicherpfad den Konflikt melden, den ursprünglichen FX-Beleg einschließlich Referenzdatum erhalten und die persistente Revision unverändert lassen. Eine identische Wiederholung bleibt ohne Write. Diese Fälle als Unit- und IDB-Integrationsprüfung in V01 abnehmen und bei V02 über Wiederaufnahme/Reload wiederholen. **Erst nach grünem Nachweis darf die V02-Automatisierung beginnen.**
4. **Lieferpakete zum Abschluss der Etappe.** Karte 5 wurde in SW455 abgenommen. Karten 7 und 8 verwenden dieselbe PA01-Basis, denselben Zielplan und denselben Produktrelease SW456. Der gemeinsame Beleg dokumentiert jede Karte einzeln. Karte 6 kann eine qualifizierte Referenzreihe an den Vergleich aus Karte 5 liefern, sobald X12 für den gewünschten Datenumfang vorliegt.
5. **Folgeumfang.** Bei den Importen zuerst TR AT mit X02 oder eine nachweisbare flatex-Lücke. Liegt kein passendes Original vor, sind die generischen Vorlagen unabhängig umsetzbar. Gemeinsame Import-/Replay-Komponenten pro Fall bündeln. U01/U02 gehen den objektübergreifenden Direktaktionen voraus. Geräte- und Reportbelege können parallel eintreffen. Der isolierte Sync folgt erst bei tatsächlichem Bedarf und den Nachweisen X15/X16.

### Gemeinsame Arbeit im Folgeumfang · Prüfung vom 3. Dezember 2026

Die 24 Karten außerhalb der ersten Etappe sind im Folgenden ihren gemeinsamen Arbeitsschritten zugeordnet. Die Priorität und die Freigabe je Liefergegenstand stehen in der Kartentabelle oben. Für extern bedingte Fälle entscheidet das verfügbare Material, welcher Fall als Nächstes bearbeitet werden kann.

| Karten | Gemeinsam nutzbare Arbeit | Liefer- und Abnahmegrenze |
|---|---|---|
| 6 mit 5 · Benchmark | Identität, EUR-/Ertragsbasis, Zeitfenster und Lückenanzeige aus dem lokalen Vergleich übernehmen. | Karte 5 mit lokaler Reihe abschließen. Für 6 den tatsächlichen Feed, die Historientiefe und die Nutzungsrechte unter X12 belegen. |
| 9–13, 17 · CSV-Import | Dieselben Prüfungen für Vorschau, Reimport, Restore und unabhängige Endsalden mit passenden Beispieldaten je Quelle verwenden. Die Vorlage aus 11 liefert wiederverwendbare Zuordnungen. | Mit einem belegten TR-AT-Fall oder der ersten belegten flatex-Lücke starten. Fehlt ein Original, kann 11 eigenständig vorangehen. Order/Fills bei Kraken und der BCI25-Stichtag bei Bitpanda behalten ihre spezifischen Sollwerte. Jede Anbieterfreigabe benennt den geprüften Dialekt. |
| 14–16 · FIFO und Ereignisse | Bei passendem Geschäft dieselben Einzelbelege für Import, FIFO-Replay und Jahresüberleitung verwenden. Für einen Mischfall aus 15/16 einmal Buchungsrollen, Gebühren und erwartete Mengen festlegen. | 15/16 nur beim selben belegten Ereignis gemeinsam bearbeiten und je Karte ausweisen, was es abdeckt. Für 14 bleiben Depot, Jahr und unabhängige fachliche Bestätigung unter X04 maßgeblich. |
| 18 → 19 · Rücknahme | Die selektive Umkehr und Abhängigkeitsprüfung aus 18 in den Objektaktionen aus 19 wiederverwenden. Derselbe Bestand mit abhängigem Verkauf eignet sich für beide Konflikttests. | Erst die Umkehr eines früheren Imports abnehmen. Danach Gegenkonto, Zugehörigkeit und zugängliche Rücknahme im Objektkontext prüfen. |
| 20–22 · Last, Recovery und Plattform | Vergleichsportfolios und Sollsalden wiederverwenden. Bei gleicher Geräte-, Browser- und Buildversion Startzeit, Offline-Wiederkehr und Bedienbarkeit in einer Sitzung erfassen. | Für 20 fünf vergleichbare Messläufe je Modus, für 21 unabhängige Wiederherstellung und für 22 je Plattform die tatsächliche Beobachtungsdauer bzw. Bedienprobe ausweisen. |
| 23 und 24 · Filter und Diagnose | 23 kann den Einstellungs-/Restorepfad aus 7 nutzen. 24 kann belegte technische Fehlerzustände aus 21/22 für die Prüfung seiner Export-Positivliste verwenden. | 23 bei einem wiederkehrenden Filterfall, 24 bei einem konkreten Supportfall einplanen. Der Diagnoseexport braucht eine eigene Prüfung von Inhalt und Netzwerkzugriff. |
| 25/26 mit 16 · Wallet-Ereignisse | Für denselben belegten Transfer oder Reward Ereignisidentität, Gebühren und Sollsaldo einmal festlegen. Damit lassen sich Scanner-Fortsetzung, Quellenüberschneidung und Buchungsrollen auf Doppelzählung prüfen. | Auszahlung und Eigentum bei 25, vollständige Fortsetzung bei 26 und jede neu unterstützte Ereignisklasse bei 16 jeweils gesondert nachweisen. |
| 27/28 mit den CSV-Karten · Weitere Eingänge | Wenn API, PDF und CSV dasselbe Geschäft belegen, den redigierten Referenzfall und den erwarteten einmaligen Buchungseffekt gemeinsam verwenden. | 27 je tatsächlich autorisierter Lesequelle prüfen. 28 endet mit der Machbarkeitsentscheidung je PDF-Format. |
| 29/30 · Marktindikatoren | Vorhandene Anzeige und gemeinsame Testfälle für Zeitstempel, veraltete Daten, Offline-Status sowie mobile und zugängliche Darstellung nutzen. | CMC mit X13 und CNN mit X14 einzeln freigeben, sobald Zugang und Rechte für die jeweilige Quelle belegt sind. |
| 31 mit 21 · Mehrgeräte-Sync | Ein geprüftes Restore-Portfolio mit Sollbytes aus 21 dient als Ausgangspunkt für die spätere Gegenprobe auf zwei Geräten. | Sync bleibt ein eigenständiges Vorhaben mit Bedarfsentscheidung, Protokollreview X15 und autorisiertem Gerätetest X16. |

### Schritt 1 · #507 auf Main integrieren und AP48.ON.8 abnehmen

**Auftrag und Ergebnis.** Führe die bestehende [PR #507](https://github.com/joke0071/foliolab-open/pull/507) vom ersten noch offenen Nachweis bis zum integrierten und produktiv abgenommenen Onboarding in SW451. Maßgeblich sind [AP48.ON](AP48_ONBOARDING.md), die dortige Einstiegsmatrix und der [Implementierungsnachweis am geprüften PR-Kopf](https://github.com/joke0071/foliolab-open/blob/2c3ad900169f819b52ba7d13e3751b18983aff8b/docs/AP48_ONBOARDING.md). Der Auftrag umfasst ON.8 und unmittelbar nötige Korrekturen an diesem Liefergegenstand. #508, SW452, die native WebAPK-Abnahme und V01 gehören zu ihren eigenen Karten.

1. **Stand abgleichen und rebasen.** Remote-Main, PR-Kopf, Zielbranch und offene Prüfungen lesen. Ausgangspunkte sind Main `b17801bb` und #507 `2c3ad900`. Der Roadmap-Commit liegt bei Ausführung bereits auf Main. Den bestehenden PR-Zweig auf dessen aktuellen Kopf rebasen. Die Roadmap-Änderungen in #507 betreffen den früheren Abschnitt 4: Bei Konflikten die freigegebene 31er-Tabelle, den Etappenzähler und das Belegregister bewahren und belegte Onboarding-Ergebnisse in Karte 1 übernehmen. Aktualisierten Kopf, Basis und Integrationsbaum ausweisen. Bei einem bereits fortgeschrittenen PR am ersten offenen Kriterium ansetzen.
2. **ON.8 am gemeinsamen Prüfstand abnehmen.** SW451 und vollständige Paketassets prüfen. Den bestehenden Syntax-/Node-, Fach-, Wallet- und Browserumfang einschließlich Chromium, Firefox, WebKit und Dialogregression ausführen bzw. die erfolgreichen Pflichtläufe genau dieses Stands zuordnen. Das ältere grüne Testmerge `b005edfb` bleibt ein Vorbeleg. Kritische Befunde im Umfang von #507 beheben und betroffene Prüfungen am finalen Baum wiederholen.
3. **Fachliche Gegenproben.** Über reguläre Einstiege bei leerem, befülltem und gefiltertem Bestand prüfen: Erstkonto atomar anlegen, zweites Konto unter derselben Anbieter-ID, expliziten Kontokontext und Kategorie-Wechsel erhalten. „+ Buchung“ mit Kauf, Einlieferung oder Einzahlung erzeugt genau den gewählten Vorgang. Unbekannter Einstand bleibt UNKNOWN, unvereinbare Trefferwährung bleibt offen. Quota, veralteter Tab, Doppeltipp und Wiederholung erzeugen keine Teilobjekte oder Doppelbuchung. Katalog, Wallet-Ziel, Fokus, 320 px/200 % Zoom, Offline-Neustart und Backup/Restore einschließlich IDs, Mengen, Journal und FIFO nach der Paketkarte belegen.
4. **Integrieren und ausliefern.** Nach erfolgreichem finalem PR-Gate ausschließlich #507 in Main integrieren. Tatsächliche Merge-SHA, Main-Lauf, gemeinsames Paketfreigabeergebnis beider Browsergruppen und Cloudflare-Deployment für SW451 dokumentieren. Belege der vorigen Revisionen behalten ihre ursprüngliche Zuordnung.
5. **Produktivabschluss.** Auf der geschützten Origin den authentifizierten X10-Abruf gemäß Abschnitt 3 dem ausgelieferten SW451 zuordnen. HTML-/Worker-Bytes, Cache und Schutzheader prüfen. In einer isolierten Testsitzung am selben Release einen normalen Onboardingablauf mit synthetischem Bestand und anschließender Offline-Wiederöffnung belegen. Ergebnis in Karte 1 und bei X10 mit SHA, SW, Lauf, Zeit und Belegpfad vermerken. Fehlt autorisierter Zugang, die nachgewiesenen Stufen und den genauen offenen Betreiberbeleg ausweisen.

**Fertigmeldung vom 2. Dezember 2026.** AP48.ON.8 ist für SW451 produktiv abgenommen. Der Betreiber hat die Buchungspersistenz auf der Produktiv-Origin zusammen mit dem Offline-Nachweis am bytegleichen Releasepaket als Erfüllung von Punkt 5 freigegeben. Die Cloud-Sandbox erlaubte keine Netztrennung. Karte 1 zählt als erster von sieben Liefergegenständen. [SW451-Beleg](release-evidence/sw451-ap48-on8.json)

### Lieferumfang, Komponenten und Prüfungen je Karte

Die Nummern verweisen auf die Gesamttabelle. U bezeichnet Unit-/Domänentests, I Integration, B Browserprüfung und R Regression. Bei Produktänderungen gelten die bestehenden Release-Gates. IndexedDB, führendes Journal, CAS, FIFO, gemeinsame Import-/Bewertungslogik, Offline-Nutzung und Recovery bleiben maßgeblich. Bedienelemente verwenden die vorhandenen Material-3-Komponenten. Für Anzeigen mit Finanzbezug bleiben unbekannte Werte und der Geltungsbereich sichtbar.

<details>
<summary>1 · #507 / AP48.ON.8 · Onboarding abschließen</summary>

ON.1–ON.7 und die zugeordneten Leerzustände sind in SW451 implementiert. Die erste Einrichtung speichert Anbieter und Konto atomar. Bei „+ Buchung“ sind Kauf, Einlieferung und Einzahlung eigenständige Vorgänge. Der lokale Wertpapierkatalog liegt unter Mehr → Quellen. Der Verlauf hat keinen Erfassungs-CTA. Details und historische Prüfläufe stehen in der [Paketkarte](AP48_ONBOARDING.md#9-implementierung-und-nachweise). Der frühere Integrationsbeleg `b005edfb` gehört zur Basis `b17801bb`. Die neue Basis `99d58a7` enthält die freigegebene Roadmap. Der aktuelle Testmerge `a394d1bc` ist mit dem Main-Merge [`1050090`](https://github.com/joke0071/foliolab-open/commit/1050090c94d48d63dff4fd702ceca4f96cac1139) baumgleich. [Fach- und Browser-CI](https://github.com/joke0071/foliolab-open/actions/runs/46864311245) und [Wallet-CI](https://github.com/joke0071/foliolab-open/actions/runs/46864311235) bestanden. [Paketfreigabe Chromium](https://github.com/joke0071/foliolab-open/actions/runs/46868054634/job/143426142314) · [Paketfreigabe Firefox/WebKit](https://github.com/joke0071/foliolab-open/actions/runs/46868054634/job/143440218568) · [Gemeinsames Paket-Gate](https://github.com/joke0071/foliolab-open/actions/runs/46868054634/job/143458780412)

AP05/06/07, Dialog #504 und #507. asset-wizard, app, section-views, atomic-storage, index.html. Kein neuer Scanner, Suchanbieter oder Undo.

Einlieferung mit unbekanntem Einstand behält UNKNOWN. Kauf erzeugt genau eine Buchung. Zweites Konto behält die Anbieter-ID. Quota, veralteter Tab oder Abbruch hinterlassen keine Teilobjekte. Abweichende Trefferwährung bleibt klärbar.

U Entwurf/Typ und FX. I CAS, Restore, Offline-Katalog. B browser-ap48-onboarding, public-instruments, Wallet-Ziel und Leerzustände mit Fokus. R AP07, SW449-Jahresrechnung und Dialogbilder. Die Betreiberfreigabe für SW451 ist im [Abnahmebeleg](release-evidence/sw451-ap48-on8.json) dokumentiert. Gemeinsame Cacheprüfung mit #508 nur einmal.

</details>

<details>
<summary>2 · #508 / AP45/E08.T · WebAPK auf Android abnehmen</summary>

Bei gültiger Cloudflare-Sitzung installiert Chrome die App mit lesbarem Manifest und startet sie vom Launcher im beobachteten Anzeigemodus. Ein Gerätebeleg entscheidet über die Vollbildaussage.

#508 und tatsächlicher Integrationsstand nach #507. index.html, manifest.webmanifest, sw.js, browser-fullscreen. Keine Änderung von Origin oder App-Identität, keine Datenlöschung als Testvorbedingung. Nach der Auslieferung von #507 auf den neuen Main rebasen. Die auszuliefernde Service-Worker-Revision ist zwingend SW452.

Credential-Link, Start-URL, Scope, Icons und Anzeigepriorität aus dem Paket. Auf echtem Android frisches Testprofil und bestehende Installation getrennt prüfen. Online-/Offline-Start, Darstellung, Cachewechsel, vorhandener Bestand und Entwurf nachvollziehbar.

U Manifest-/Assetvertrag. I geschützter Manifestabruf mit/ohne Sitzung in einer lokalen Cookie-Fixture. B Chromium/Firefox mit SW451 → SW452. R alter Tab, synthetischer Bestand, Entwurf und #507-Einstieg geprüft. [PR-Integration 46914627870](https://github.com/joke0071/foliolab-open/actions/runs/46914627870) · [`68827b0d`](https://github.com/joke0071/foliolab-open/commit/68827b0d499b540ff2e9d48233bcd6bd11188ef1) · [Main-Release 46919404952](https://github.com/joke0071/foliolab-open/actions/runs/46919404952) · [SW452-Beleg](release-evidence/sw452-ap45-e08t.json).

Der Betreiber hat Karte 2 für SW452 mit den dokumentierten Einschränkungen abgeschlossen. X10 ist statisch verifiziert, die ausstehende Cloudflare-Access-Anmeldung ist als Sandbox-Grenze akzeptiert. Für X08 fehlen in der Testumgebung ein physisches Android-Gerät mit Google-Play-WebAPK-Generierung und eine aktive SW451-Bestandsinstallation. Der Betreiber akzeptiert diese Geräte- und Infrastrukturgrenze. Offen sind der Start der frisch installierten WebAPK und der Start nach dem Wechsel von SW451 auf SW452. Für beide Fälle sind Launcher-Anzeigemodus, sichtbare Leisten, Online- und Offline-Wiederöffnung sowie die Zeit bis zur ersten erfolgreichen Bedienaktion zu erfassen. Beim Update sind außerdem Cachewechsel, synthetischer Bestand und offener Entwurf zu prüfen.

**Betreiberbeobachtung vom 2. Dezember 2026.** Die installierte Android-WebAPK startet über ihr Launcher-Symbol weiterhin ohne Vollbild. Anzeigemodus, sichtbare Leisten, Gerät, Android- und Chrome-Version sowie die Zuordnung zu Neuinstallation oder Update sind offen. Die Reproduktion ist für **Neuinstallation noch ungeprüft** und für **Update noch ungeprüft**. Die Paketprüfung bestätigt die Priorität `fullscreen` vor `standalone`. Für die Vollbildaussage zählt der unmittelbar beobachtete Launcherstart vor jeder manuellen Vollbildaktion. [SW452-Beleg](release-evidence/sw452-ap45-e08t.json)

</details>

<details>
<summary>3 · AP46/V01 · Listing und Bewertungsbeleg</summary>

Nutzer sehen im bestehenden Prüfbereich, ob ein belegtes Listing und datierte EUR-Bewertung vorliegen. Eindeutige kompatible Treffer vorschlagen bzw. übernehmen, Konflikte sichtbar machen. Quelle, Datum, Kursart und Aktualität am Wert anzeigen.

AP05/AP07, Bezug zur Trefferprüfung aus #507. security-discovery, reference-listings, position-history, fx-state, quote-quality, position-quality-review. Keine Pflichtschlüssel und kein neuer Qualitätsbildschirm.

Gleiche ISIN an zwei Plätzen oder widersprechende Währung erzwingt Auswahl. Zwei Stück zu 10 USD mit 0,90 EUR/USD ergeben 18 EUR. Fehlt der FX-Beleg, bleibt der Wert offen. Bewertungs-FX verändert keinen Ausführungskurs.

U Listingkonflikt, Währung, Richtung/Datum des FX. I vom Suchtreffer über Bewertung bis Herkunft. B Prüfen und Position mobil/offline. R AP48-Treffer, manueller Kurs und historischer EUR-Betrag. Nur lokaler Katalog und vorhandene belegte Bewertungsdaten. Der oben festgelegte FX-Konflikttest gehört zur Abnahme von V01.

**Abgenommen am 2. Dezember 2026.** [Main-Release 46943434873, Versuch 2](https://github.com/joke0071/foliolab-open/actions/runs/46943434873/attempts/2), [Chromium](https://github.com/joke0071/foliolab-open/actions/runs/46943434873/job/143779068935), [Firefox/WebKit](https://github.com/joke0071/foliolab-open/actions/runs/46943434873/job/143779068972) und [gemeinsame Paketfreigabe](https://github.com/joke0071/foliolab-open/actions/runs/46943434873/job/143804284451) sind grün. Die Browser-Paketprüfung lief auf dem lokalen Runner. Der [Cloudflare-Access-Job](https://github.com/joke0071/foliolab-open/actions/runs/46943434873/job/143778920104) bestätigt die anonyme Login-Weiterleitung auf der geschützten Origin. Ein authentifizierter X10-Abruf und eine fachliche Messung auf dieser Origin stehen für SW453 aus.

Die [mobile Offline-Prüfung](https://github.com/joke0071/foliolab-open/blob/d8ebf665ee8eff702a58f39a098fb92d4d6791cd/tests/browser-ap46-v01.mjs#L25) in Chromium bestätigt die explizite Listingauswahl bei gleicher ISIN und die Sperre bei widersprechender Kurswährung. Zwei Stück zu je 10 USD und 0,90 EUR je USD ergeben 18 EUR. Bei fehlendem FX zeigt die Position „Nicht bewertet“ und der Prüfbereich meldet die Lücke. Quelle, Datum, Kursart und Aktualität sowie die Nachweise zu #507, manuellen Kursen, Ausführungs-FX und historischen EUR-Beträgen stehen im [SW453-Beleg](release-evidence/sw453-ap46-v01.json).

**FX-Konflikttest für V02 bestanden.** Bei `replace=false` weist der Speicherpfad am selben Bewertungstag sowohl den abweichenden Kurs (0,80 statt 0,90) als auch das abweichende Referenzdatum bei gleichem Kurs zurück. Die identische Wiederholung löst keinen Schreibvorgang aus. Der [Unit-Test](https://github.com/joke0071/foliolab-open/blob/d8ebf665ee8eff702a58f39a098fb92d4d6791cd/tests/ap46-v01.test.mjs#L9) und der [IndexedDB-Test](https://github.com/joke0071/foliolab-open/blob/d8ebf665ee8eff702a58f39a098fb92d4d6791cd/tests/browser-atomic-storage.mjs#L158) sind im [Main-Testjob](https://github.com/joke0071/foliolab-open/actions/runs/46943434873/job/143770110187) grün. In allen drei Fällen bleiben der gespeicherte FX-Beleg einschließlich Referenzdatum, die Bytes des Datensatzes und seine Revision unverändert.

</details>

<details>
<summary>4 · AP46/V02 · Fehlende Intervalle nachladen</summary>

Nur fehlende Kurs- und FX-Beobachtungen eines bestätigten Listings laden. Abruf nach 429, Offline, Reload oder Abbruch begrenzt fortsetzen. Fortschritt und verbleibende Lücken am bestehenden Verlauf zeigen.

V01 liefert Identität und Qualitätsregeln. position-history, history-evidence-cache, historische Bewertung, booking-history-ui, bestehende IDB-/CAS-Fassade. Keine Hintergrundpflicht, Interpolation oder automatische Überschreibung manuell bestätigter Belege. V02-Automatisierung erst nach bestandenem FX-Konflikttest aus V01.

Bei drei erwarteten Handelstagen mit belegtem ersten und dritten Tag nur die mittlere Lücke anfordern, soweit der Anbieter Intervalle erlaubt. Zweiter Lauf schreibt nichts. Bei Seiten-/Fenster-API belegte Punkte deduplizieren. Anbieterwechsel oder veraltete Revision verwirft den unpassenden Schreibversuch.

U Kalender, Rechte, Intervall und Rücksetzpunkt. I 429/Retry-After, Abbruch, Tabwechsel, Restart und Quota. B browser-etf-source-recovery und historischer Positionswert. R Alt-CSV, FIFO, Wallet-Jobs. Lokal mit begrenztem Adapter testbar, Rechte-/Quotenlücke bleibt je Provider sichtbar.

**Abgenommen am 3. Dezember 2026.** [#510](https://github.com/joke0071/foliolab-open/pull/510) · [`1e97e4a`](https://github.com/joke0071/foliolab-open/commit/1e97e4abfb25ab48d5496aa3025d261c9f43c92d) · [Main-Release 47056886958, Versuch 1](https://github.com/joke0071/foliolab-open/actions/runs/47056886958/attempts/1) · [SW454-Beleg](release-evidence/sw454-ap46-v02.json). Die Paketprüfungen in [Chromium](https://github.com/joke0071/foliolab-open/actions/runs/47056886958/job/144092099445) und [Firefox/WebKit](https://github.com/joke0071/foliolab-open/actions/runs/47056886958/job/144092099532) sowie die [gemeinsame Paketfreigabe](https://github.com/joke0071/foliolab-open/actions/runs/47056886958/job/144110273141) sind grün. Der [Cloudflare-Access-Job](https://github.com/joke0071/foliolab-open/actions/runs/47056886958/job/144092001908) bestätigte die anonyme Anmeldeweiterleitung auf Haupt- und Deployment-Origin. Die fachliche Prüfung lief auf dem Releasepaket im Runner.

Der begrenzte Adapter und die Browserprüfung belegen den Einzelabruf für den 1. Dezember zwischen zwei vorhandenen Kursbelegen. Das Alpha-Vantage-Fenster lieferte drei Beobachtungen. Nur die fehlende Beobachtung wurde übernommen. Nach HTTP 429 und Reload setzte der Abruf für die offenen EUR-FX-Belege fort. Tag 2 ergab in der Positionshistorie 21,60 EUR. Nach vollständiger Ergänzung blieben Anfragezahl und Schreibzahl beim Wiederholen bei null.

Bei `replace=false` wies der V02-Schreibpfad nach Wiederaufnahme und Reload sowohl 0,80 statt 0,90 EUR je USD als auch den abweichenden Referenztag zurück. Die identische Wiederholung blieb ohne Write. Nach jedem Fall wurden Beleg, Referenztag, Bytes und Revision erneut aus IndexedDB geprüft. Abbruch, Tabkonflikt, Quota, Anbieter- und Listingwechsel sowie die Regressionen für Alt-CSV, FIFO und Wallet sind im [SW454-Beleg](release-evidence/sw454-ap46-v02.json) zugeordnet.

</details>

<details>
<summary>5 · AP46/E09.T / PA05 lokal · Lokaler Benchmark im Verlauf</summary>

Belegte Portfoliorendite und ausgewählte Referenz auf derselben EUR- und Ertragsbasis im Verlauf vergleichen. Eine geeignete lokale Serie genügt. VWCE als Vorauswahl bei passendem Listing. Alternative qualifizierte Reihe mit Name, Identität und Kursart wählbar.

AP05/AP07, portfolioTwr, performanceIssues, tab-summaries, historical-csv und vorhandene Verlaufskomponenten. V01-Regeln für Identität/FX. V02 und Vollhistorie sind keine Startvoraussetzung. Benchmarkdaten von rohen Positionsschlusskursen trennen.

**Eigenständiges Lieferpaket.** Zuerst die folgende Rechenprobe als unabhängigen Test festschreiben, dann den lokalen CSV-Einstieg und die Verlaufsansicht daran prüfen. Dieser Auftrag endet mit der dokumentierten Abnahme von Karte 5.

Beide Reihen am ersten gemeinsamen belegten Tag auf 100 setzen. 100 → 110, Einzahlung 100 zum belegten Grenzwert, 210 → 231 ergibt +21 % TTWROR. Eine Referenz 100 → 121 ergibt 0 Prozentpunkte Abstand. Split und reinvestierte Ausschüttung genau einmal. Fehlende Tages-/Flussgrenze unterbricht oder verkürzt den Vergleich mit Erklärung.

U unabhängiges TWR-Orakel, Kalender, FX, Ausschüttung, Split. I lokale CSV bis gemeinsamer Index, Datenlücke, Rohkursimport unverändert. B Zeitraum, Referenzwechsel, Tastatur/Offline. R IZF, Dietz, Drawdown, PA04. Kein Vergleichsspread bei bloßer Dietz-Näherung oder unpassender Price-Return-Reihe.

**Abgenommen am 3. Dezember 2026.** [#511](https://github.com/joke0071/foliolab-open/pull/511) · [`e6afa51`](https://github.com/joke0071/foliolab-open/commit/e6afa51b32bc74a4d12d6108e3322b7cf6b68669) · [Main-Release 47085679009, Versuch 1](https://github.com/joke0071/foliolab-open/actions/runs/47085679009/attempts/1) · [SW455-Beleg](release-evidence/sw455-ap46-local-benchmark.json). Die Paketprüfung bestand in [Chromium](https://github.com/joke0071/foliolab-open/actions/runs/47085679009/job/144194592426) und [Firefox/WebKit](https://github.com/joke0071/foliolab-open/actions/runs/47085679009/job/144194592738) mit [gemeinsamer Paketfreigabe](https://github.com/joke0071/foliolab-open/actions/runs/47085679009/job/144219560836). Der [Cloudflare-Access-Job](https://github.com/joke0071/foliolab-open/actions/runs/47085679009/job/144194492480) bestätigte die anonyme Anmeldeweiterleitung. Der fachliche Vergleich wurde im Releasepaket geprüft.

100 → 110 EUR und 210 → 231 EUR nach einer belegten Einlieferung über 100 EUR ergeben verkettet +21 % TTWROR. Bei Referenzindex 121 beträgt der Abstand 0 Prozentpunkte, bei 120 beträgt „Portfolio minus Referenz“ +1 Prozentpunkt. Fehlende erforderliche Kurse oder FX-Belege begrenzen den Vergleich auf den belegten Ausschnitt. Bei offener Flussgrenze oder Price Return bleibt der Spread ausgeblendet. Im Browser blieben Positionsschlusskurse nach CSV-Import, Referenzwechsel und Offline-Neustart unverändert.

</details>

<details>
<summary>6 · AP46/E09.T · X12 · Automatische VWCE-Referenz</summary>

Zugelassene VWCE-Zeitreihe auswählen, aktualisieren und ihre tatsächliche Abdeckung nennen. Weitere Indizes/ETFs nur bei eigenem qualifiziertem Vertrag. VWCE ist ein thesaurierender ETF auf den FTSE All-World mit eigener Kosten- und Renditehistorie.

Lokaler Vergleich und V01/V02. Adapter, historischer Cache, Verlaufsansicht. Xetra/EUR, ISIN IE00BK5BQT80. Fondsbasiswährung und Handelswährung getrennt halten. Kein implizites Recht aus einem Factsheet oder aus einem API-Key.

Für den Vollumfang Serie ab belegtem Ersthandel samt Handelskalender, Adjustierung, Stichprobe gegen unabhängige Referenz sowie Anzeige-/Speicherrecht dokumentieren. Teildaten geben nur ihre konkreten Daten und Lücken frei.

U Identität/Kursart/Zeitzone. I erlaubter Abruf, Speicherung, 429 und Rechteentzug. B Standardauswahl und Offline-/Fehlerzustand. R lokaler Vergleich und Positions-CSV. X12 blockiert ausschließlich den entsprechenden automatischen bzw. vollständigen Datenumfang. Lokale Teilserie verfügbar lassen.

</details>

<details>
<summary>7 · AP48/Q04.Z · Zielgewichte und Abweichung</summary>

Ziele lokal für Klassen oder bestätigte Instrumente speichern. Bestehende positive Allokationsbasis und instrumentAllocation verwenden. Abweichung als Ist minus Soll in Prozentpunkten und EUR pro gewähltem Geltungsbereich.

PA01 auf Main und bestehende Bewertungsqualität. allocation-ui, assets, model/settings, complete-backup und Positionen. Nur Zielvorgaben sind neu. Keine zweite Positionsliste oder Renditeprognose. Klassen- und Instrumentplan getrennt wählen.

**Gemeinsames Lieferpaket mit Karte 8.** Ein Zielplan mit stabilen IDs und einheitlichem Bewertungsumfang versorgt beide Ansichten. Im Releasebeleg für Karte 7 Zielpflege, Nenner, fehlende Bewertung und Restore nachweisen.

Ist 600/400 EUR, Ziel 50/50 ergibt +10/−10 Prozentpunkte und +100/−100 EUR. Zielsumme 100 %, keine negativen Gewichte. Fehlender Wert im gewählten Umfang sperrt die Gesamtquoten. Ausgeschlossene Doppelabbildung und Schulden getrennt, archivierte echte Bestände nach bestehender Semantik.

U Nenner, Null-, Alt- und unbekannte Werte, zweites Depot. I stabile IDs, Restore und CAS von Einstellungen. B Ziel pflegen, Fehler und Tastatur/Zoom. R angezeigte Ist-Gewichte und Journal unverändert. Kein externer Blocker. Bewusste Teilmenge mit eigenem Nenner beschriften.

**Abgenommen am 3. Dezember 2026 für SW456.** Die 600/400-EUR-Probe ergibt +10/−10 Prozentpunkte und +100/−100 EUR. Depot 2 hat seinen eigenen Nenner von 450 EUR. Ein fehlender Kurs sperrt die Gesamtquoten des betroffenen Umfangs und nennt Position und Konto. Die Ziel-IDs blieben im Restore erhalten. [Main-Release 47125110946, Versuch 1](https://github.com/joke0071/foliolab-open/actions/runs/47125110946/attempts/1) · [Beleg](release-evidence/sw456-ap48-q04-allocation-plan.json).

</details>

<details>
<summary>8 · AP48/Q04.S · Monatsbetrag verteilen</summary>

Monatlichen Betrag auf untergewichtete Ziele verteilen und Vorher/Nachher einmalig simulieren. Einzahlungen und Daueraufträge legt der Nutzer selbst an. Bei Klassenplan nur bis zur Klasse rechnen, bei Instrumentplan bis zum Instrument.

Q04.Z und dieselbe Allokationsberechnung. allocation-ui, Dezimalarithmetik, vorhandene Positionsansicht. Keine Handelsaufträge, automatischen Verkäufe, Renditeannahmen oder Schreibvorgänge im Journal.

**Abnahme im Release von Karte 7.** Den 600/400-EUR-Bestand und den gespeicherten 50/50-Zielplan aus Karte 7 übernehmen. Nach Restore dieselbe Verteilung prüfen. Für Karte 8 Budgeterhaltung, Centrest und unveränderte Journalrevision beim Simulieren gesondert belegen. Beide Karten verweisen auf denselben Release-Commit und Pflichtlauf.

Beispiel 600/400 bei Ziel 50/50 und 200 EUR Einzahlung ergibt 0/200 und danach 600/600. Vorschlag: positive Fehlbeträge zum Zielwert nach Einzahlung proportional bedienen. Summe gleich Budget, Beträge ≥0, Centrest nach größtem Rest und stabiler ID. Uninvestierbarer Anteil ausdrücklich als Rest.

U Gleichstand, Cent, Nullbudget, leerer Bestand, Übergewicht, fehlende Bewertung. I dieselben Ziele und EUR-Werte vor/nach Restore. B Betrag ändern und abbrechen, Verteilung ansagen. R Bestand, Revision beim Simulieren und FIFO identisch. Mehrperiodige Simulation separat erst bei konkretem Bedarf.

**Abgenommen am 3. Dezember 2026 für SW456.** 200 EUR ergeben 0/200 EUR Zuteilung und 600/600 EUR in der Vorschau. Die Centprobe weist B und C je einen Cent zu, auch bei gedrehter Anzeige und nach Restore. Betragsänderungen und Abbruch ließen Positionen, Buchungen, Journalrevision und FIFO unverändert. [Main-Release 47125110946, Versuch 1](https://github.com/joke0071/foliolab-open/actions/runs/47125110946/attempts/1) · [Beleg](release-evidence/sw456-ap48-q04-allocation-plan.json).

</details>

<details>
<summary>9 · AP43/E02.TR · Trade Republic Österreich</summary>

Regionalen Export und Abrechnung desselben Geschäfts im Dateidialog zuordnen. Trade und Cash-Settlement bilden gemeinsam eine Wirkung. Generische TR-Eingänge weiterhin explizit als generisch führen.

AP02–05, csv-intake, import-identity, shared-import und Vorschau. Kein Zugang zum Brokerkonto. Ohne qualifizierte Signatur keine automatische native Erkennung.

U regionale Signatur, Betrag, Gebühren und Valuta. I Kauf plus Settlement in beiden Reihenfolgen, Endbestand/Quelle identisch, Reimport ohne Write. B Picker, Drop, Konflikt und Restore. R generischer TR-Fall. X02 Originalpaar oder öffentlich belegbarer gleichwertiger Fall. Synthetik qualifiziert die Verarbeitung.

**X02 weiterhin offen · 3. Dezember 2026.** Die öffentlich zugänglichen Quellen erläutern Export und Belegabruf. Ein beziffertes Paar aus österreichischer CSV-Zeile und Abrechnung mit derselben Transaktions- oder Orderreferenz oder gleichwertiger eindeutiger Zuordnung fehlt. Daraus lassen sich weder der Settlementbetrag mit Valuta noch der Stückzugang verifizieren. [Trade Republic AT](https://support.traderepublic.com/de-at/845) · [Portfolio Performance](https://forum.portfolio-performance.info/t/import-trade-republic-csv-transaktionsexport/39126)

</details>

<details>
<summary>10 · AP43/I05 · flatex-AT-Varianten</summary>

Classic-/Next-Depot- und Kontobelege fallweise gegen das vorhandene Profil prüfen. Nur die erste tatsächlich fehlende Signatur oder Buchungsrolle ergänzen und je Variante freigeben.

Vorhandene flatex-native-, Settlement-, Gebühren- und FIFO-Pfade. Teilfüllungen, Sparplan-Fremdfinanzierung, Storno, Split und ISIN-Wechsel sind im belegten Umfang bereits geliefert.

U Signatur, Valuta, Gebühren/Steuer und Paarung. I Einzelereignisse bis Cash-/Stückendsaldo, Storno, Replay, identische Lots. B Vorschau und Bestätigung. R vorhandene Teilfüllungen und fünf Quellen. X05 nur für neue Originalaussage. Bei einem vorhandenen passenden Original darf I05 vor TR rücken.

**Auswahl und Umfang · 3. Dezember 2026.** Ein privater Classic-Kontoumsatzexport reproduzierte auf SW457 die fehlende Buchungsrolle für ein positives EUR-Cash-Ereignis mit dem Präfix `Erträgnisausschüttung`. Im Original stehen Buchungstag, Valuta, EUR-Betrag, Konto- und Bankreferenz. Die Sollwirkung ist genau eine Ausschüttung in Höhe des gebuchten Nettobetrags. Die Depotmenge und bestehenden FIFO-Lots bleiben betrags- und mengengleich. Der Depotexport dient zum Abgleich, ob bereits ein Gegenbeleg mit derselben Referenz vorliegt. Für Karte 9 fehlt das X02-Belegpaar. Karte 10 wird gemäß Lieferreihenfolge vorgezogen. [Formatmatrix](FLH03_PROVIDER_MATRIX.md)

Der bestehende Modus „EUR-Erträge, Gebühren und Steuern“ prüft den Vorgang nach bestätigter Kontobindung und belegtem Anfangsstichtag. Freigegeben wird ausschließlich die positive Classic-EUR-Variante als Cash-Ausschüttung. Abweichende Währungen, nicht positive Beträge, Stornos und Depotvorgänge erhalten daraus keine neue Buchungsfreigabe. Die synthetische Abnahme erwartet aus 100,00 EUR Anfangssaldo und 7,45 EUR Ausschüttung einen Endsaldo von 107,45 EUR, dazu unverändert 2 Stück mit einem offenen FIFO-Lot über 24,00 EUR sowie 12,00 EUR realisiertem Ergebnis aus den vorherigen Trades. Preview und Wiederimport dürfen keine Speicherrevision erzeugen. [Fachtest](../tests/flatex-distribution.test.mjs) · [Browsertest](../tests/browser-flatex-distribution.mjs)

**Abnahme SW458.** Der [Produktcommit `0d8c15ab`](https://github.com/joke0071/foliolab-open/commit/0d8c15ab87cab34337634493325a3eb0acb3e84b) ist baumgleich mit dem geprüften Testmerge aus [PR #515](https://github.com/joke0071/foliolab-open/pull/515). [Integration](https://github.com/joke0071/foliolab-open/actions/runs/47183486576) und [Wallet-Prüflauf](https://github.com/joke0071/foliolab-open/actions/runs/47183487174) waren grün. Der [Main-Release](https://github.com/joke0071/foliolab-open/actions/runs/47186851260/attempts/1) bestand die Paketprüfung in [Chromium](https://github.com/joke0071/foliolab-open/actions/runs/47186851260/job/144553187834) und [Firefox/WebKit](https://github.com/joke0071/foliolab-open/actions/runs/47186851260/job/144553187798) mit [gemeinsamer Paketfreigabe](https://github.com/joke0071/foliolab-open/actions/runs/47186851260/job/144575745993). Der [Cloudflare-Prüfjob](https://github.com/joke0071/foliolab-open/actions/runs/47186851260/job/144553090918) bestätigt den Access-Login für Produktion und zugeordnetes Deployment.

Soll und Ist am Releasepaket waren 107,45 EUR Cash, 2 Stück, ein FIFO-Lot über 24,00 EUR und weiterhin 12,00 EUR realisiertes Ergebnis. Die Übernahme schrieb eine Revision. Vorschau, Negativfall und Wiederimport schrieben keine. Restore und Replay bestätigten die Werte. Die 120 Importreihenfolgen der fünf Anbieter und insgesamt 1.674 Node-Tests bestanden lokal. Der private Originalabgleich deckt Betrag, Buchungsdatum, Valuta und Quellenidentität des isolierten Kontovorgangs ab. Eine Gesamthistorienabnahme erfordert unabhängige historische Anfangs- und Endsalden. [SW458-Beleg](release-evidence/sw458-ap43-flatex-classic-distribution.json)

</details>

<details>
<summary>11 · AP43/I03 · I04 · Dauerhafte CSV-Zuordnung</summary>

Bestätigte Spalten-/Kontenrollen lokal als versionierte Vorlage speichern. Wiederverwenden mit Vergleichsvorschau, manuellem Fallback bei Formatwechsel und deklarativem Community-JSON ohne ausführbare Regeln.

Generischer Mapper, csv-intake, import-identity, shared-import, IDB/Backup. Keine Anbieterfreigabe durch Headerähnlichkeit. Schema- und Kontobindung bei Restore neu prüfen.

U inkompatible Version, Zahlengruppen, übergroße Felder, Formeltext und mehrdeutige Aliasse. I zwei Dateien und umbenanntes Konto, Vorschau/Endsaldo identisch, falsche Bindung blockiert. B Vorlage bestätigen, exportieren, wiederladen und verwerfen. R 120 Importreihenfolgen. Ohne Originaldatei mit synthetischem Schema lieferbar.

**Auswahl und Abnahmesoll · 3. Dezember 2026.** Karte 11 wurde wegen des offenen X02-Nachweises umgesetzt. Die synthetische Probe beginnt mit 100,00 EUR. Datei 1 bucht +25,50 EUR und −10,25 EUR auf 115,25 EUR. Datei 2 bucht nach Kontoumbenennung +8,75 EUR und −4,00 EUR auf 120,00 EUR. Vorlage und CSV-Kontoreferenz werden mit der lokalen Konto-ID gebunden. Für die Wiederverwendung ist eine stabile Kontoreferenzspalte erforderlich. Ein geändertes Format löst den manuellen Spaltenabgleich aus. JSON-Version, Rollen und Kontobindung werden beim Laden und Restore geprüft. [Synthetische Prüfdateien](../tests/csv-template-fixture.mjs) · [Fachtest](../tests/csv-template.test.mjs) · [Bedientest](../tests/browser-csv-template.mjs)

**Abnahme SW460.** Der [Produktcommit `6e3b476`](https://github.com/joke0071/foliolab-open/commit/6e3b4765c48e1a9d354903c92c5090bbe031a668) ist baumgleich mit dem geprüften Testmerge aus [PR #517](https://github.com/joke0071/foliolab-open/pull/517). [Integration](https://github.com/joke0071/foliolab-open/actions/runs/47208362526) und [Wallet-Prüflauf](https://github.com/joke0071/foliolab-open/actions/runs/47208362506) sind grün. Der [Main-Release](https://github.com/joke0071/foliolab-open/actions/runs/47211698929/attempts/1) bestand die Paketprüfung in [Chromium](https://github.com/joke0071/foliolab-open/actions/runs/47211698929/job/144641929902) und [Firefox/WebKit](https://github.com/joke0071/foliolab-open/actions/runs/47211698929/job/144641929852) mit [gemeinsamer Paketfreigabe](https://github.com/joke0071/foliolab-open/actions/runs/47211698929/job/144668303472).

Soll und Ist am Releasepaket waren 115,25 EUR nach Datei 1, 120,00 EUR nach Datei 2 und 0,00 EUR auf dem anderen Konto. Vier Buchungen erzeugten vier Journaleinträge. Der Versuch mit falscher CSV-Kontoreferenz oder falschem lokalen Konto erzeugte jeweils null Buchungen, null Journaländerungen und null Portfolio-Schreibvorgänge. Der Wiederimport schrieb ebenfalls nichts. Bestätigung, JSON-Export, Wiederladen, Verwerfen, Restore und Formatwechsel wurden im regulären Bedienablauf geprüft. Die 1.677 Node-Tests umfassen alle 120 Importreihenfolgen. Der [Cloudflare-Prüfjob](https://github.com/joke0071/foliolab-open/actions/runs/47211698929/job/144641851751) prüfte den Access-Login für Produktion und das zugeordnete Deployment. Die fachlichen Bedienprüfungen liefen am Paket. [SW460-Abnahmebeleg](release-evidence/sw460-ap43-csv-mapping-templates.json)

</details>

<details>
<summary>12 · AP43/E01.T · Kraken-Order und FX</summary>

Trades-Fills, Ledger und Gebührenrollen einer Order gemeinsam zuordnen. Separate Fills und tatsächlich belastete Währungen nachvollziehbar darstellen.

Kraken-Ledger, Quellenplan und shared-import. Kein Ausbau allgemeiner Exchange-APIs. Bestehende geprüfte Kraken-Reconciliation weiterführen.

U Gebühren in dritter Währung und zwei echte gleichartige Fills. I zwei Ausführungen, eine Cashwirkung je wirksamem Beleg, drei Salden gegen unabhängige Sollwerte. B Dateidialog, Unklarheit/Restore. R bestehende Ledgerimporte. X01 passende Originale für Anbieteraussage, synthetische FX-/Reihenfolgefälle sofort möglich.

[Zuordnung, synthetischer Sollfall und X01-Lücke](AP43_KRAKEN_ORDER_FX.md)

**Synthetische Abnahme · 4. Dezember 2026.** SW461 auf [`079695b3`](https://github.com/joke0071/foliolab-open/commit/079695b3de9086df73e42ec5a40ebee5ba415ab3) prüft zwei getrennte ETH/USD-Käufe mit je 0,25 ETH, 500,00 USD und 0,50 EUR Gebühr. Endbestände in Chromium, Firefox und WebKit: 500,00 USD, 0,50 ETH und 9,00 EUR. Beide Dateireihenfolgen und die gemeinsame Auswahl führen zu zwei Käufen und zwei Gebührenbuchungen. Wiederimport nach Übernahme und Restore erzeugt keine neue Speicherrevision. Journal-Replay ergibt dieselben Mengen. Referenz- und Gebührenkonflikte sperren die Übernahme. Ohne FX-Beleg bleibt der EUR-Kaufgegenwert unbekannt. Die Prüfung am ausgelieferten Paket und der direkt am Deployment geprüfte anonyme Zugriffsschutz sind im [SW461-Abnahmebeleg](release-evidence/sw461-ap43-kraken-order-fx.json) einzeln ausgewiesen. X01 bleibt für einen zusammengehörigen nativen Kraken-Originalfall offen.

</details>

<details>
<summary>13 · AP43/E02.BP · Bitpanda-Stichtag und BCI25</summary>

Fiat-Endsaldo und einzeln belegte Indexkomponenten desselben Stichtags zusammenführen. Lücken je Komponente anzeigen. Bestehende Ein- und Auszahlungsimporte beibehalten.

Bitpanda-Import/Vorschau, account-evidence und shared-import. Keine rekonstruierte Indexzusammensetzung aus Marktpreisen.

U Menge, Zeitgrenze, fehlende Komponente. I Cash 70 und Komponentenwerte 10/20 am selben Zeitpunkt getrennt und ohne Doppelzählung, fremder Stichtag abgelehnt. B Vorschau, Konflikt/Restore. R bisherige Bitpanda-Fälle. X03 unabhängiger Cashsaldo und Komponentenliste. Fixture qualifiziert nur die Rechnung.

</details>

<details>
<summary>14 · AP43/E04.T · X04 · AT-Jahresreport qualifizieren</summary>

SW449 gegen genau ein Depot/Jahr abgleichen. Je Wert Anfangsbasis, Einzelereignisse, Korrekturen und Endbasis überleiten. Abweichungen betrags- und belegbezogen erklären.

annual-attribution, annual-overview, FIFO und AT05. Reiner Nachweis bei Übereinstimmung. Keine pauschale österreichische Steuerfreigabe. Bestätigter Rechenfehler im unterstützten Bereich wird P0.

U bestehendes Orakel 100 + 140 − 100 = 140 und realisiert 50. I Report plus zugehörige Ereignisse inkl. FX/Gebühren/Steuer. B vorhandene Jahresansicht und Zeilenbelege. R Portabilität und UNKNOWN. X04 benötigt zusammengehörige Belege und unabhängige fachliche Bestätigung. Fehlen sie, bleibt das technische SW449-Ergebnis gültig.

</details>

<details>
<summary>15 · AP43/I06 · Gemischte Kapitalmaßnahmen</summary>

Nur zusätzliche nachweisbare Kombination aus Split, Swap bzw. Merger und positivem Barausgleich zulassen. Separat gebuchter Stückrest bleibt bestehender Referenzfall.

transactions, FIFO und Ledger-/Importprüfungen, #52. Keine pauschale Zulassung unklarer Mischfälle. Pro Ereignistyp eigenes Belegbeispiel am selben Pfad.

U Reverse Split 1:3 mit Bruchstück, FX, Gebühren und Valuta. I exakte Mengen, Clearing und FIFO nach Replay/Restore alter Formate. B Vorschau, Ablehnung ohne Teilwirkung. R SW346-Stückrest. Ohne Beleg/Rechenvertrag bleibt der Fall gesperrt. Fehlberechnung eines zugelassenen Falls hat Vorrang.

</details>

<details>
<summary>16 · AP43/I07 · Weitere Ereignisklassen</summary>

Belegbaren nächsten Fall aus Gas, Dust, Airdrop, Mining, LP oder Swap im bestehenden Rollenmodell ergänzen. Unauflösbare Ereignisse mit Ursache im Prüfbereich belassen.

AP04/05, Transaktionen und Anbieteradapter. Bei Überschneidung mit I06 oder W02 einen Eigentümer pro Ereignis festlegen. Keine generelle Kostenbasis aus Zuflussmenge.

U Herkunft, Präzision und Gebührenrolle. I Aktiv-/Cash-/Gebührenseiten gegen unabhängigen Saldo, Wiederimport und Undo. B Vorschau mit offener Zuordnung. R bestehende Ereignistypen. Originale je Anbieter unter X05, synthetische Gegenfälle jetzt möglich. Je Abschluss nur die qualifizierte Klasse ausweisen.

</details>

<details>
<summary>17 · AP43/I01 · I02 · Weitere Broker und Dialekte</summary>

Scalable (Stück/Nettocash), ING (Kauf/Cash), DKB (Giro/Sparplan) nach erreichbarem Original und tatsächlicher Nutzung qualifizieren. B-Katalog einzeln führen: DADAT, DEGIRO, Revolut, Binance, Coinbase, Bitstamp, Crypto.com.

AP02–05, Profilkatalog, csv-intake und shared-import. DKB als externe Geldquelle allein qualifiziert kein natives DKB-Profil. Vorlagen ermöglichen generische Vorschau. Kein Sammelrelease aller Anbieter.

U Positiv-/Negativsignatur je Version. I Geschäft bis unabhängiger Stück- und Cashsaldo, Reimport ohne Write, Korrektur/Restore. B normale Datei/Drop-Einstiege und Konflikt. R vorhandene Anbieterprofile. X05 je Dialekt. Ohne nachgewiesenen Nutzungsvorteil und Material im Katalog belassen.

</details>

<details>
<summary>18 · AP42/U01 · U02 · Älteren Import selektiv zurücknehmen</summary>

Fehlerhaften früheren Stapel A auch nach unabhängigem B gezielt umkehren. Abhängige Verkäufe und widersprüchliche Eigentumszuordnung vor jedem Write sperren.

AP03–07, booking-management, csv-batch, atomic-storage, Replay. Portabler Finanzbeleg getrennt von lokaler Undo-Berechtigung. Keine pauschale Snapshot-Rücksetzung.

U A +100/−20, B +7 ergibt 87 → 7 → nach Reimport 87 EUR. I B mit identischer ID/Quelle/Postings, abhängiger Verkauf ohne Revisionswechsel, Altbackup ohne Batch-ID. B Undo, Zweittab, Doppeltipp, Offline. R jüngste drei Aktionen/24 h, FIFO, Crash/Restore. Kein externer Blocker.

</details>

<details>
<summary>19 · AP42/U03 · U04 · U05 · Verknüpfte Objekte verwalten</summary>

Eröffnung, Gegenpostings und Zugehörigkeit bei direkter Positions-/Kontoaktion gemeinsam behandeln. Konflikt benennen und verlinken. Schnellaktion, Tastatur und zugängliche Rücknahme im vorhandenen Dialog.

Selektive Umkehr U01/U02. portfolio-edit-actions, booking-management, app und Journalspeicher. Keine freie Löschung geteilter DeFi-/Kontoreferenzen.

U je ein leeres, umkehrbares und gesperrtes Objekt. I Gegenkonto und FIFO nach Undo identisch, Konflikt ohne Write. B Liste/Detail, 7-s-Meldung mit Fokus/Hover plus dauerhafter Zugang. R Altbestände, jüngstes Undo, Quota/CAS und Wiederimport. Kein externer Blocker.

</details>

<details>
<summary>20 · AP45/I10 · E06.T · 50.000 und 100.000 Buchungen</summary>

Große vorhandene Portfolios und große Eingabedateien getrennt messen. Importlimits, Abbruch, Speicherverbrauch, Zeit bis sichere Interaktion und Kalt-/Warm-/Offline-Start belegen.

10.000er-Referenz und bestehende Schutzlimits. csv-intake/Worker, portfolio-scale, IDB, app. Keine Zusage, dass jeder 100.000-Zeilen-Stapel in einem Import zulässig ist.

U Grenzwerte und Abbruch. I 10k/50k/100k Journalereignisse, Stück-/Cash-/Quellensummen nach Restore identisch; Dateizeilen separat. B fünf vergleichbare Messläufe je Modus mit Median/Streuung, RAM/Long Tasks soweit messbar. R kein partieller Write, aktive Oberfläche. X08 nur für physische Leistungsangaben. Erst am gemessenen Engpass optimieren.

</details>

<details>
<summary>21 · AP45/E07.T · Q01 / AP47/Q02 · Recovery und reales Backup</summary>

Alt-Tab, Update, Prozessabbruch, knapper Speicher und Langzeit-/Gerätewechsel prüfen. Bestehendes verschlüsseltes Backup einschließlich optionalem Drive-Lebenszyklus mittels unabhängiger Wiederherstellung verifizieren.

atomic-storage, sw, backup-vault, complete-backup und drive-backup. Keine Änderung des Syncprotokolls. Systembereinigung, Simulation, lokale Datei und reales Drive separat ausweisen.

U alte Formate, Integrität, Ablauf und Revocation von Zugang. I Crash vor/nach Commit, Quota, Restore auf frischem Ziel, Sollbestand samt IDs/UNKNOWN. B alter/neuer Tab, Consent, Tokenablauf, Reconnect, offline. R kein falsches leeres Portfolio; Snapshot-Berechtigungen an Installation gebunden. X08 echtes Ziel/Eviction, Q02 autorisierte Drive-Sitzung. Profile/Dateirestore unabhängig testen.

</details>

<details>
<summary>22 · AP45/E08.T · E06.T · Native Plattform- und Datenschutzprüfung</summary>

Offene reale Android-Latenz-, TalkBack-/IME-/Zoom- und Safari-ITP-Langzeitfälle sowie konkrete Datenfluss-/Attributionsreste je Plattform nachweisen.

Bestehende X08/X09-Teilmessungen, Prüfpfade der PWA und TRUST01. Ein #508-Launcherbeleg zählt einmal. Domainschutz ausschließlich als X10. Kein erneuter allgemeiner UI-Audit.

U bestehende Privacy-/Attributionsverträge. I Offline-Wiederkehr mit demselben Bestand. B Drei-Engine-/Axe-Gegenprobe, zusätzlich reale Gerätesitzung mit Datum, OS, Browser und jeweiligem Pfad. R belegte Safari-/VoiceOver- und Windows-Fälle. Für ITP echte Beobachtungsdauer angeben. Ohne Gerät nur Emulation und klar begrenzte Aussage.

</details>

<details>
<summary>23 · AP48/Q04.F · Gespeicherte Filter</summary>

Häufig verwendete Filterkombinationen in Buchungen oder Positionen lokal sichern, anwenden und zurücksetzen. Nur Filterkriterien speichern.

Bestehende Suche/Filter, position-search, section-views und Einstellungen. Keine zusätzliche Navigation, keine gespeicherten Ergebnislisten. Voraussetzung ist ein benannter wiederkehrender Filterfall.

U normalisierte Filter und entfernte IDs. I Speichern/Reload/Restore, verschwundenes Konto sichtbar behandeln. B Filter anwenden, null Treffer und zurücksetzen per Tastatur. R Gesamtsummen und Archivfilter. Alternative bleibt die vorhandene Filterwahl.

</details>

<details>
<summary>24 · AP48/Q04.D · Datensparsamer Diagnoseexport</summary>

Für einen konkreten Supportfall lokal einen vorab sichtbaren Bericht erzeugen. Positivliste aus App-Version, groben Fehlerklassen und technischen Statusfeldern verwenden.

market-diagnostics, bestehende Datenschutz-/Exportgrenzen. Kein Upload, keine Rohbelege, Freitexte, Adressen, Konten, URLs mit Parametern, Schlüssel oder Portfoliozahlen.

U exaktes Ausgabeschema, Testwerte für sensible Felder und Fehlermeldungen bleiben ausgeschlossen. I fehlerhafter Provider und Offline-Zustand erzeugen lesbaren Bericht. B Vorschau, Abbruch, expliziter Download. R keine Netzanforderung, Journal unverändert. Ohne wiederkehrenden Supportfall genügen vorhandene lokale Meldungen.

</details>

<details>
<summary>25 · AP44/E03.T · W01 · Staking und Auszahlung</summary>

Freie und delegierte Menge am selben Slot belegen. Für P-Chain C↔P und Eigentum, für Sonic tatsächliche Auszahlung zusätzlich zu Antrag/Fälligkeit getrennt nachweisen.

wallet-history-state/-days, pchain-evidence und sonic-staking-evidence. Bestehende Rewards und P-Chain-UTXO gelten weiter. Ein reifer Antrag ist kein Zahlungseingang.

U skalierte Ganzzahlen, Slot, Gebühr und Eigentum. I Archivantwort oder lückenloser Vorwärtslauf mit unabhängigen Endsalden, keine interne Doppelwirkung. B Scanner/Detail und Offline-Restore. R BTC/ETH/SOL, Cosmos und NEAR. X06 historischer Anker, sonst Teilabdeckung mit Grund.

</details>

<details>
<summary>26 · AP44/E05.T · W02 · Wallet-Fortsetzung und Überschneidung</summary>

Nur den zusätzlich belegbaren Rest am kombinierten Wallet-Einstieg abnehmen. Token-, interne oder Mehrketten-Streams nach Seitenlimit fortsetzen und Überlappungen mit Ledger-Live/Börsen erkennen.

ethereum-history, wallet-history-ui und bestehende Bridges. Typisierte ETH-Cursor und öffentlicher Blockscout-Fall sind bereits geprüft. X07 betrifft ausschließlich die damalige private Sitzung.

U geänderter Scope, Reorg, Schleife. I Ein-Seiten-Budget bis zum Vollabruf, gleiche Ereignismenge/Gebühren, echte Quellenüberschneidung getrennt. B Unterbrechung/Fortsetzung am Scanner und Restore. R UTC-Tagesgrenze, Tokenpräzision. Zusätzliche Kette nur mit passender Evidenz. Aktueller reproduzierter falscher Saldo wird P0.

</details>

<details>
<summary>27 · AP43/I08 · Lesende Börsen-API</summary>

Einen tatsächlich genutzten Read-only-Zugang je Quelle auf Revisionsbindung, Historientiefe und eindeutige Überschneidung mit CSV prüfen. Zugang freiwillig.

Bestehende Adapter und Importvorschau. X05 Scope, CORS/Origin, Konto und Quoten. Kein Order-/Auszahlungsrecht und kein verpflichtender Proxy. Bei fehlender Browserfähigkeit CSV beibehalten.

U Leserechte, Nonce-/Rate-Limit und Lücken. I Mehrtab, abgelaufener Zugang, Replay mit CSV ohne Doppelbuchung. B Vorschau, Widerruf, Offline. R keine Secrets in Diagnose, öffentlichen Dateien oder Browserpaket. Reale Quelle nur mit autorisiertem Lesetest als unterstützt ausweisen.

</details>

<details>
<summary>28 · AP43/I09 · FLH06 · PDF-Belege auf Machbarkeit prüfen</summary>

Lokale Extraktion für ausgewählte Muster aus TR, Scalable, Baader, comdirect, flatex oder DADAT bewerten. Ergebnis ist eine begründete Formatentscheidung mit Grenzen je Beleg.

Gemeinsame CSV-/Belegvorschau. Redigierte Originale und belastbare Feldzuordnung. Kein allgemeiner Parserauftrag, keine Cloud-OCR. PDF-Produktimport benötigt später eine eigene Entscheidung.

U Sollfelder und unsichere Lesung. I mehrseitiger Beleg versus CSV desselben Geschäfts, Null-Doppelwirkung. B lokale Auswahl/Abbruch bei einem Versuchsmuster, ansonsten dokumentierter Bedienentwurf. R bestehender CSV-Import. Fehlende Originale begrenzen die Aussage auf das untersuchte Format.

</details>

<details>
<summary>29 · AP46/E10.C · Originalindex CoinMarketCap</summary>

Originalindex mit Datum, Quelle und Ausfallzustand im vorhandenen kompakten Bereich anzeigen, sofern ein erlaubter Lieferweg besteht.

market-indicators, archivierter CMC-Adapter mit 18 Tests. X13 autorisierter Zugang und Anzeige-/Cacherecht, gegebenenfalls bereits vorgesehener Pages-Build. Alternative.me bleibt korrekt benannt.

U 0/100, stale, fehlerhaft, 429. I erlaubter Feed/Cache samt Zeit und Attribution. B 320 px/Offline und Screenreader. R kein neutraler Fehlerersatz, keine Portfoliomutation, kein Secret im Bundle. Ohne Rechte nur Fixture und bestehende Quelle.

</details>

<details>
<summary>30 · AP46/E10.S · Originalindex CNN</summary>

Den originalen Aktienindex unabhängig von CMC anschließen, wenn zulässiger Datenweg, Zeitstempel und Bedingungen geklärt sind.

market-indicators und bestehende Stimmungszeilen. X14 offizielle Quelle und erlaubte Speicherung/Anzeige. Eigener US-Indikator bleibt unter seinem Namen. Kein unqualifizierter Ersatzabruf.

U Grenze, fehlende/alte Daten. I positive und fehlerhafte Quellantwort bis Anzeige. B mobile Zahl, Beschriftung, Offline. R getrennte Quellen und unveränderte Allokation. Ohne Freigabe ausschließlich Fixture und vorhandener Indikator.

</details>

<details>
<summary>31 · AP47/E11.T · FLH04 · Verschlüsselter Mehrgeräte-Sync</summary>

Zwei berechtigte Geräte sollen eigenständig lesen, Konflikte erkennen und widerrufene Geräte ausschließen. #427 liefert ein isoliertes Modell der Autoritätsprüfung. Ein Produktrelease braucht eine begründete Anforderung.

Drive-Backup, Vault, CAS, isolierter Zweig. X15 unabhängiges Review des konkreten Protokolls/Heads, X16 OAuth-Origin/Scope, autorisiertes Konto und getrennte Geräte. Lokales Backup bleibt verfügbar.

U Modell-, Wire-, Konflikt- und Widerrufsfälle. I A schreibt, B liest unabhängig, verspätete Antwort, Rotation, Offline-Replay. B Fresh-Readback und Restore auf zwei Geräten mit gleichen Sollbytes. R lokale Recovery bei Transportausfall. Modell-CI qualifiziert nur den Modellstand. Bis zur Freigabe kein produktives Enrollment oder Remote-Write.

</details>

### Verlauf vereinheitlichen und Benchmark als eigene Unterseite führen

**Status:** Am 3. Dezember 2026 mit SW457 abgenommen. Eigenständiges UI-Folgepaket zu Karte 5 außerhalb der 31 bewerteten Karten und der abgeschlossenen Etappe 1 (7/7). Fachliche Grundlage ist der [SW455-Abnahmebeleg für Karte 5](release-evidence/sw455-ap46-local-benchmark.json). Karte 6 (X12), automatische Referenzfeeds, Änderungen an der Vergleichsrechnung oder am Speicherformat und neue Erfassungswege liegen außerhalb des Pakets.

#### Ist-Stand auf SW456

Geprüft auf Main `e9d9084b803ae3d50ad228cce30c2df0a000b78a` (Produkt `63f64d00bf9f339d8ad92422c959474422f7180d`) in lokalem Chromium bei 390 CSS-Pixeln mit getrennten leeren und synthetisch befüllten Datenständen. Der [Karte-5-Browsertest](../tests/browser-ap46-benchmark.mjs) und die acht [Karte-5-Fachtests](../tests/ap46-benchmark.test.mjs) bestanden auf diesem Stand.

| Ansicht / Aktion | Beobachtung |
|---|---|
| Portfolio ohne Positionen und Journalbuchungen | Der sichtbare Header „Verlauf“ erklärt die Entstehung aus Positionen und Buchungen. Die Karte „Mit dem Verlauf starten“ wiederholt das und kündigt drei Funktionen an. Das Untermenü ist ausgeblendet. Unter der Karte bleibt „Benchmark“ als aufklappbarer Block mit eigener Fläche sichtbar. Über „Referenzen verwalten“ erreicht man dort sogar das CSV-Formular. |
| Portfolio mit Buchungen und Kursen | Unter dem gemeinsamen Header mit Vermögenszusammenfassung stehen „Verlauf“, „Rendite“ und „Simulation“. Unter „Verlauf“ folgen Zeitraum und Kalender, Tageschart, bei passender Basis der Kapitalvergleich, „Datenabdeckung“ und darunter „Benchmark“. Aufgeklappt zeigt der Benchmark Auswahl, Status und gegebenenfalls das Vergleichsdiagramm. Der Dateipicker liegt eine Ebene tiefer unter „Referenzen verwalten“. |
| Referenzfälle | Ohne Import steht „Importiere eine lokale Referenz-CSV.“. Mit gültiger VWCE-Testreihe erscheinen Identität, gemeinsamer Zeitraum, Indizes 121/121 und 0 Prozentpunkte. Ein fehlender Portfolio-Schlusskurs am 30.11.2026 meldet eine unvollständige Bewertung an der Geldflussgrenze mit Datum und Ursache. Eine fehlende Referenzbeobachtung am selben Tag ergibt im Regressionstest keinen Plot und keinen Abstand. |
| Unterseiten und Zeitraum | „Rendite“ und „Simulation“ wechseln den Inhalt per URL-Fragment. Der Header samt Vermögenswerten und €/% bleibt sichtbar. Tageschart und Benchmark liegen dann im ausgeblendeten Tagesbereich. Zurück stellt die vorherige Unterseite wieder her. „7 T“ statt „Max“ setzt im offenen Benchmark mit der VWCE-Testreihe den Basis-100-Start von 27.11. auf 30.11. und den Endindex von 121 auf 110. Die Zeitraumauswahl bleibt beim Wechsel zu Rendite und zurück erhalten. |

#### Zielzustand

**Leerzustand.** Dieselbe fachliche Erkennung wie in `syncSectionViews` und `renderHistoryCard` verwenden: keine Positionen und keine wirksamen Journalbuchungen (einschließlich der bestehenden Berücksichtigung von `adjust` und `correction`). Der Kopf zeigt „Verlauf“ und einmal „Dein Vermögensverlauf entsteht automatisch aus deinen Positionen und Buchungen.“. Die Karte „Mit dem Verlauf starten“ beginnt direkt mit der Vorschau. Untermenü, Zeitraum-/Kalenderbedienung sowie Benchmark, Vergleich und Referenzverwaltung entfallen aus Layout, Fokusreihenfolge und Screenreader-Navigation. Der Kartencontainer endet mit der Vorschau und seinem normalen Innenabstand. Der leere Header bleibt am expliziten Leerzustand ausgerichtet, da das aktuelle CSS die Sichtbarkeit von `#historyEntryPrompt` auch als Layout-Signal verwendet. Ein vorhandener Bestand ohne verwertbare Kurse erhält weiterhin den Befund zu fehlender Historie.

| Vorschau | Wortlaut |
|---|---|
| Tagesverlauf | „Sieh, wie sich dein Vermögen anhand historischer Kurse und Buchungen entwickelt hat.“ |
| Rendite | „Sieh die geldgewichtete und die zeitgewichtete Rendite für den gewählten Zeitraum.“ |
| Simulation | „Spiele durch, wie sich Sparraten, Entnahmen und Renditeannahmen auf dein Vermögen auswirken könnten.“ |
| Benchmark | „Vergleiche deine zeitgewichtete Portfoliorendite mit einer lokal importierten Referenz.“ |

**Befüllter Zustand.** Der gemeinsame Kopf trägt „Verlauf“. Das Untermenü enthält in dieser Reihenfolge „Tagesverlauf“, „Rendite“, „Simulation“, „Benchmark“. Jede Unterseite zeigt ihren eigenen Inhalt. Die börsen- und bewertungsbezogenen Werkzeuge des Tagesverlaufs bleiben dort erreichbar.

| Unterseite | Inhalt und Bedienung |
|---|---|
| Tagesverlauf | Bisherige Vermögenszusammenfassung mit Wert und Veränderung, €/%-Umschalter und Zeitrauminformation. Darunter Zeitraumauswahl, Kalender, Tagesdiagramm und bestehende Darstellungs-/Datenbasisoptionen. Kapitalvergleich „Startvermögen & Einzahlungen im Diagramm anzeigen“ und „Datenabdeckung“ mit den bestehenden Kurs- und Bestandspfaden bleiben hier. |
| Rendite | IZF, TTWROR, erklärte Ersatz- oder Fehlzustände, Periodenüberleitung, Drawdown und „Geldflüsse prüfen“. Den angewendeten historischen Zeitraum sichtbar nennen. |
| Simulation | Szenarioformular mit heutiger belegter Ausgangsbasis oder manueller Eingabe, monatlicher Sparrate bzw. Entnahme, Laufzeit, Rendite und Inflation sowie Ergebnis und Rechenhilfe. Die Laufzeit der Simulation bleibt unabhängig vom Historienzeitraum. |
| Benchmark | Eigener Einstieg `?page=history#localBenchmark`. Reihenfolge im Inhalt: „Lokale Referenz“, Listing- und Kursartangaben bei Auswahl, „Vergleichszeitraum“, Vergleichsstatus und gegebenenfalls Diagramm, danach „Referenzen verwalten“. Das vorhandene lokale Formular mit „Referenz-CSV“, „Referenz importieren“, Format-/FX-Hilfe, Status und „Gewählte Referenz entfernen“ hier einmal einbinden. |

Tagesverlauf und Benchmark erhalten jeweils eine bedienbare Zeitraumauswahl. Beide verwenden den bestehenden gemeinsamen historischen Periodenzustand mit Kurzzeiträumen, „Max“ und freiem Kalenderintervall. Rendite liest denselben Zustand. Der Benchmark zeigt den angefragten Zeitraum und im Ergebnis das tatsächlich belegte Fenster. Zeitraum- und Referenzwechsel aktualisieren den Vergleich sofort. Die Anzeigeoptionen für Teil-, Modell- und geschätzte Kurven bleiben auf den Tagesverlauf beschränkt. Ein Unterseitenwechsel erhält Zeitraum, Kalenderintervall und Referenzauswahl für die laufende Sitzung. Direkte Einstiege, Browser-Zurück und Browser-Vorwärts nutzen die bestehende Fragmentnavigation. `#historyDiagram`, `#historyCoverage`, `#performanceDetails` und `#portfolioProjection` bleiben gültig. Im Leerzustand führt auch ein direkter Benchmark-Link zur Startkarte.

#### Benchmarkzustände und fachliche Regeln

| Zustand | Anzeige und nächste Aktion |
|---|---|
| Ohne lokale Referenz | „Importiere eine lokale Referenz-CSV.“. „Referenzen verwalten“ mit Dateipicker, bestehender Spaltenhilfe und Importaktion direkt zugänglich machen. Bei vorhandenen Reihen ohne aktive Auswahl steht „Wähle eine lokale Referenz.“. Kalender und Zeitraum bleiben bedienbar. „Gewählte Referenz entfernen“ erscheint bei aktiver Auswahl. Diagramm und Differenz erscheinen erst mit ausreichender Vergleichsbasis. |
| Gültige Vergleichsbasis | Auswahl und Identitätszeile zeigen Name, Ticker, ISIN, MIC, Kurswährung und Kursart. Status „EUR-Index ab {Startdatum} (Basis 100) bis {Enddatum} · Portfolio {Index} · Referenz {Index}.“ und „Portfolio minus Referenz {Differenz} Prozentpunkte.“ anzeigen, soweit die Rechnung sie liefert. Das Diagramm zeigt beide Reihen mit Legende und datierten Tastaturwerten. Referenz wechseln, importieren oder entfernen und Zeitraum ändern sind im selben Bereich möglich. |
| Unzureichende Abdeckung | „Für den gewählten Zeitraum fehlt eine vollständige Vergleichsbasis.“ und die vorhandene datierte Ursache bzw. der vorhandene Hinweis zur Kursart. Ein vom bestehenden Vergleich zurückgeliefertes Teilfenster samt zulässigem Abstand klar auf dessen Daten begrenzen. Bei weniger als zwei gemeinsamen belegten Tagen bleibt die Diagrammfläche ausgeblendet. Bei gesperrtem Spread bleibt dessen Zeile aus. Der Zeitraum kann geändert werden. Bei Referenz- oder FX-Lücken steht „Referenzen verwalten“ bereit. Bei fehlenden Portfolio-Kursen oder Beständen führt „Datenabdeckung im Tagesverlauf prüfen →“ zur bestehenden Abdeckung. Bei offenen Geldflussgrenzen führt „Rendite und Geldflüsse prüfen →“ zur Rendite-Unterseite. |

Karte 5 bleibt fachlich maßgeblich. Eine eindeutige, ertragsgeeignete VWCE-Reihe mit ISIN `IE00BK5BQT80`, MIC `XETR` und Handelswährung EUR wird wie bisher vorgeschlagen. Andere qualifizierte Reihen sind wählbar. Listingidentität und Kursart werden offengelegt. Fremdwährungswerte benötigen datierte `EURPerUnit`- und `FXDate`-Belege. Vergleichsbasis sind belegte EUR-Portfoliobewertungen, verkettete TTWROR und Total Return bzw. belegte ertragsbereinigte Schlusskurse der Referenz. Price Return liefert keinen Renditeabstand. Split und reinvestierte Ausschüttungen zählen je einmal. Beide Reihen starten am ersten geeigneten gemeinsamen Tag mit positiver Kapitalbasis bei 100. Mindestens zwei belegte gemeinsame Handelstage im gewählten Fenster sind erforderlich. Belegte Börsenschließtage, erforderliche Bewertungstage und Geldflussgrenzen folgen der bestehenden Vergleichslogik. Fehlende Kurse, FX-Belege oder Flussgrenzen begrenzen oder unterbrechen das Fenster. Offene Flussgrenzen unterdrücken den Spread. Interpolation, Modellwerte und Modified Dietz liefern keinen Ersatz für den Benchmark. CSV-Import, Dublettenerkennung, Entfernen und Offline-Wiederöffnung verwenden den vorhandenen lokalen Speicherpfad für `localBenchmarks`, getrennt von `priceHistories` und Journal.

#### Umsetzungspunkte

- [`index.html`](../index.html#L68) enthält den gemeinsamen Verlaufskopf und ab `#historyPage` die Tages-, Rendite- und Simulationsstruktur. `#localBenchmark` aus `#historyOverview` in einen eigenen Panelbereich überführen. `#localBenchmarkSelect`, `#localBenchmarkChart`, `#localBenchmarkImport` und die Statusregionen weiterverwenden. Benchmark beim Eintritt initial rendern. Die aktuelle Sperre in `renderLocalBenchmark` richtet sich nach dem geöffneten Disclosure und muss auf die aktive Unterseite abgestimmt werden.
- [`src/section-views.js`](../src/section-views.js#L39) enthält Tab-Liste, Roots, Auswahl, Scrollnachführung und Ausblendung. [`src/app.js`](../src/app.js#L311) verbindet Leerzustand, Fragmentnavigation und Fokus. Die bestehende Navigation mit Ankerlinks und `aria-current="page"` weiterverwenden. Pfeiltasten sowie Pos1/Ende verschieben den Fokus, Enter aktiviert. Zurück und Vorwärts setzen den Fokus auf den aktiven Link. Wenn der Link im Leerzustand entfällt, erhält die Überschrift der Startkarte den programmatischen Fokus.
- [`src/app.js`](../src/app.js#L775) enthält `renderHistoryCard`, `selectedHistoryPeriod`, `renderLocalBenchmark` und `renderHistory`. Zeitauswahl und Kalender aus [`src/chart-periods.js`](../src/chart-periods.js) und der bestehenden Dialogbindung wiederverwenden. Bedienelemente eindeutig beschriften und DOM-IDs nur einmal vergeben. Nach Schließen des Kalenders Fokus zum Auslöser zurückführen. Die Benchmark-Datei-, Auswahl- und Entfernen-Handler in [`src/app.js`](../src/app.js#L3662), [`src/historical-csv.js`](../src/historical-csv.js#L125) und [`src/tab-summaries.js`](../src/tab-summaries.js#L133) weiterverwenden.
- [`styles.css`](../styles.css#L3140) enthält Startkarten-, Header- und Unterseitenlayout. Ausgeblendete Panels und leere Diagrammflächen dürfen weder Höhe belegen noch fokussierbare Elemente enthalten. Die bestehende horizontal scrollbare Untermenüleiste auf schmalen Geräten und den sichtbaren Fokus beibehalten.

#### Abnahmematrix

| Prüffall | Erwartung |
|---|---|
| Leerzustand | Neues Portfolio und Direktaufruf des Benchmark-Fragments zeigen denselben Startzustand. Genau vier Vorschauzeilen, Erklärung einmal, regulärer Kartenabschluss ohne Benchmark-, Import- oder Kalenderfläche und ohne versteckte Tabstopps. Ein Portfolio mit Positionen und fehlender Bewertung zeigt den Lückenbefund und das Untermenü. |
| Ohne Referenz | Benchmark zeigt Importhinweis, erreichbaren Dateipicker und Status. Keine Vergleichswerte. Ungültige Datei meldet den vorhandenen Fehler, gültige Datei wird lokal gespeichert und ausgewählt. |
| Gültiger Vergleich | Testreihe mit belegter Einlieferung ergibt 100/110/121 und 0 Prozentpunkte zu 121, +1 Prozentpunkt zu 120. „7 T“, „Max“ und der Kalender ändern das Fenster und setzen die gemeinsame Basis neu. Relative Tagesanzeige und Modell-/Schätzoption beeinflussen den Benchmark nicht. Entfernen und Neuauswahl aktualisieren den Status. |
| Lücken und ungeeignete Reihe | Fehlender Schlusskurs/FX, offene Geldflussgrenze und Price Return liefern den passenden Hinweis. Bei zu kurzer Basis kein Plot und kein Abstand. Ein zulässiges Teilfenster nennt seine konkreten Daten. Portfolio- und Referenzlücken führen zur jeweils passenden Aktion. |
| Wechsel und Browsernavigation | Alle vier Unterseiten per Menü und Fragment erreichbar. Nur die aktive Inhaltsfläche ist sichtbar und fokussierbar. Von Tagesverlauf über Benchmark zu Rendite und Simulation wechseln. Zurück und Vorwärts stellen Unterseite, aktiven Link und Fokus wieder her. Zeitraum und Referenz bleiben während des Wechsels erhalten. |
| Tastatur und schmale Breite | Mit Tab, Pfeiltasten, Pos1/Ende, Enter und Escape Untermenü, Zeitraumwahl, Kalender, Referenzauswahl, Dateipicker und Chart bedienen. Statusmeldungen sind zugänglich. Bei 320 und 390 CSS-Pixeln bleiben Benchmark-Tab und Aktionen erreichbar, ohne horizontalen Seitenüberlauf oder abgeschnittene Felder. |
| Regression Karte 5 | [Fachtest](../tests/ap46-benchmark.test.mjs) und [Browsertest](../tests/browser-ap46-benchmark.mjs) am neuen Einstieg ausführen. Selektoren an Unterseite und Zeitraumsteuerung anpassen. Rechenproben, datierte Referenzlücke, Tastaturwerte, Offline-Neustart und unveränderte Positionsschlusskurse weiterhin in den bestehenden Release-Prüfpfaden belegen. |

**Abnahme SW457.** Der [Produktcommit `7a848aff`](https://github.com/joke0071/foliolab-open/commit/7a848aff05cc1128c3f7b61c932d1904f86c43d8) ist baumgleich mit dem geprüften Testmerge aus [PR #514](https://github.com/joke0071/foliolab-open/pull/514). Der [Integrationslauf](https://github.com/joke0071/foliolab-open/actions/runs/47145610734) und der [Wallet-Prüflauf](https://github.com/joke0071/foliolab-open/actions/runs/47145610754) waren grün. Der [Main-Release 47149921387, Versuch 1](https://github.com/joke0071/foliolab-open/actions/runs/47149921387/attempts/1) bestand die Paketprüfung in [Chromium](https://github.com/joke0071/foliolab-open/actions/runs/47149921387/job/144421373332) und [Firefox/WebKit](https://github.com/joke0071/foliolab-open/actions/runs/47149921387/job/144421373032) mit [gemeinsamer Paketfreigabe](https://github.com/joke0071/foliolab-open/actions/runs/47149921387/job/144445609495).

Die drei Browser bestätigten die Startkarte, Referenzauswahl und lokalen Import, die Indizes 100/110/121 und die Abstände 0/+1 Prozentpunkt, die Neubasierung und den freien Kalenderzeitraum sowie datierte Lücken. Direkteinstieg, Browser-Zurück und -Vorwärts, Tastaturfokus, das Diagramm bei 320 und 390 CSS-Pixeln und die Offline-Wiederöffnung wurden am Releasepaket geprüft. Die Positionsschlusskurse blieben beim Referenzimport unverändert. Lokal bestanden zusätzlich 1.672 Node-Tests.

Der [Cloudflare-Prüfjob](https://github.com/joke0071/foliolab-open/actions/runs/47149921387/job/144421125982) bestätigte den anonymen Access-Login auf `foliolab.pages.dev` und `08d67942.foliolab.pages.dev`. Der funktionale Browsernachweis stammt aus dem Releasepaket auf `http://127.0.0.1:4173/`. [SW457-Beleg](release-evidence/sw457-history-benchmark-subpage.json)

## 5. Externe Nachweise · X01–X17

Diese IDs präzisieren, welche Aussage ein Original, Zugang oder Gerät belegen könnte. **Nur X10 gehört zum Kernabschluss.** X07 und X11 sind historische Einzelfalldiagnosen. X17 bezeichnet eine Betreiberentscheidung. X01–X06, X08–X09 und X12–X16 qualifizieren jeweils den genannten Produktumfang. X08 ist für den Geräteabschluss von #508 erforderlich. Das produktbezogene X10 wird je ausgelieferter Revision fortgeschrieben. Synthetische Fixtures belegen Verarbeitung, unabhängige Rechenorakel die angegebenen Sollwerte und echte Originale das jeweilige Ereignis.

| ID | Herkunft | Für die Originalaussage erforderlich | Eigenständig verfügbarer Nachweis | Zuordnung |
|---|---|---|---|---|
| X01 | E01 · Kraken | Original-Fills derselben Order, Gebührenwährung, Netto und zugehöriger Ledger. | Synthetische Zwei-Fill-Order und unabhängige Salden prüfen die Rechen-/Zuordnungslogik. | Optional · AP43 |
| X02 | E02 · TR AT | Regionaler nativer Export und Abrechnung desselben Geschäfts. | Öffentliches Paar, falls belegbar, sonst dokumentierter Dialekt plus synthetisches Settlement. Persönlicher TR-Auszug unnötig. | Optional · AP43 |
| X03 | E02 · Bitpanda | Separater gebuchter Cashsaldo und BCI25-Einzelmengen zum gleichen Stichtag. | Synthetische Komponenten und unabhängige Endsalden; vorhandene UI-Rechnung wiederverwenden. | Optional · AP43 |
| X04 | E04 · AT05-B | Jahresreport und Einzelereignisse desselben Depots/Jahrs, fachlich unabhängige Bestätigung der Basisüberleitung. | **Offen.** Das technische Rechenorakel belegt die Portfolioauswertung. In den Repository-Nachweisen und [AT05 #129](https://github.com/joke0071/foliolab-open/issues/129) fehlt das vollständige zusammengehörige Belegpaket mit fachlicher Bestätigung. | Optional · AP43 |
| X05 | FLH03/05 · weitere Anbieter | Nur für tatsächlich unbelegte Dialekte: unabhängige Original-/Endsalden oder echte API-Berechtigung für den konkreten Zugang. | Öffentliche Version, reproduzierbare Fixture und lokaler Capability-Test; Unterstützungsstufe je Profil. | Optional · AP43 |
| X06 | E03 · Staking | Unabhängiger historischer Portfolio-Anker für freie und delegierte Menge am selben Slot. | Öffentliches Archiv oder lückenloser Vorwärtslauf ab belegtem Anfang kann gleichwertig sein; Fixture belegt nur die Verarbeitung. | Optional · AP44 |
| X07 | E05 · ETH-Incident | Unveränderte erste und folgende Antwort der damaligen privaten Sitzung für eine Aussage über deren Ursache. | Öffentliches Originalpaar und typisierte Gegenfälle qualifizieren die allgemeine Fortsetzung. | Historische Diagnose |
| X08 | E06/E07 · physische Geräte | Messzugriff auf reales Android, separates physisches Restoreziel und beobachtetes OS-Bereinigungsereignis, jeweils einzeln nachtragen. | Fünfermessungen auf AVD, getrennte Profile/Hosts, simulierte Eviction und kanonischer Restorevergleich. Für SW452 belegen Desktop-Chromium und Firefox Cachewechsel, Bestand und Entwurf. Der Betreiber meldet einen Launcherstart ohne Vollbild. Der Betreiber akzeptiert für Karte 2 die fehlende Geräteinfrastruktur. Ein physisches Android-Gerät mit Google-Play-WebAPK-Generierung und eine aktive SW451-Bestandsinstallation fehlen. Neuinstallation und Update sind noch ungeprüft. [SW452-Beleg](release-evidence/sw452-ap45-e08t.json) | Etappe 1 · #508 und native Folgeprüfungen in AP45 |
| X09 | E08 · natives Verhalten | Persistenter nativer Safari-ITP-Langzeitfall, ausstehende native TalkBack-/IME-/Zoomfälle je Betriebssystem. | Vorhandene Safari-/VoiceOver-Belege und Drei-Engine-/Axe-Prüfung decken konkrete Bedienpfade ab. | Optional · AP45 |
| X10 | E08 · Cloudflare Pages | HTML und Worker auf der geschützten Produktivinstanz dem finalen Release zuordnen und Antwortheader prüfen. | **✓ Erfüllt für SW448.** [Deployment und PIN-Schutz](https://github.com/joke0071/foliolab-open/actions/runs/46703197082/job/142854898197) sowie [autorisierte HTTP-200-Antworten](release-evidence/sw448-x10.json) mit übereinstimmenden Paketbytes, Cache und beiden Schutzheadern sind belegt. **✓ SW451.** X10 und produktive Buchungspersistenz bestätigt, Offline-Nachweis am bytegleichen Paket akzeptiert. [`1050090`](https://github.com/joke0071/foliolab-open/commit/1050090c94d48d63dff4fd702ceca4f96cac1139) · [Main-Release 46868054634](https://github.com/joke0071/foliolab-open/actions/runs/46868054634) · [SW451-Beleg](release-evidence/sw451-ap48-on8.json). **SW452.** Beide Asset-Hashes, Cacheversion und statische Header-Vorgaben sind gegen `e8e5314` verifiziert. HTTP 302 ist anonym bestätigt. Der Betreiber akzeptiert die ausstehende autorisierte Cloudflare-Access-Anmeldung als Sandbox-Grenze für Karte 2. [`68827b0d`](https://github.com/joke0071/foliolab-open/commit/68827b0d499b540ff2e9d48233bcd6bd11188ef1) · [Main-Release 46919404952](https://github.com/joke0071/foliolab-open/actions/runs/46919404952) · [SW452-Beleg](release-evidence/sw452-ap45-e08t.json). | Kernabschluss SW448 · je neuem Release eigener Abruf |
| X11 | E08 · Altprofil | Ursprüngliches, erhaltenes Profil für die Aussage über genau den historischen Updateübergang. | Reproduzierbare alte Releasebäume/Fixtures und aktueller Übergang qualifizieren die Migrationslogik. | Historische Diagnose |
| X12 | E09 · VWCE | Vollständige adjustierte Xetra-EUR-Reihe ab Ersthandel mit für Anzeige und Speicherung geeigneten Rechten. | Zulässige Teilserie/mitgebrachte lokale CSV sowie getrenntes synthetisches TWR-Orakel. | Optional · AP46 |
| X13 | E10 · CMC | Betriebsfähiger autorisierter Originalzugang und erlaubte Auslieferung/Cache für genau diese App, direkt oder beim Pages-Build. | Isolierter Adapter, archivierte Erfolgs-/Fehlerantwort, Ersatzquellen nur unter eigenem Namen. | Optional · AP46 |
| X14 | E10 · CNN | Zulässiger offizieller Datenweg und Anzeige-/Cachebedingungen für den Aktienoriginalindex. | Eigenständige Adapterfixture, „nicht verfügbar“ und getrennt benannter vorhandener Aktienindikator. | Optional · AP46 |
| X15 | E11 · Review | Unabhängiger Kryptobefund zu exakt implementiertem Protokoll und Head. | Deterministische Modell-, Wire- und Konflikttests liefern technische Vorprüfung. | Optional · AP47 |
| X16 | E11 · Betreiber | Freigegebene OAuth-Origin/Scope, autorisiertes Testkonto und getrennte reale Geräte für unabhängigen Readback und Widerruf. | Lokaler Transportdoppelgänger, zwei isolierte Clients und echter verschlüsselter Datei-Restore. | Optional · AP47 |
| X17 | Produktmaster · Veröffentlichung | Gesonderte Betreiberentscheidung zur externen Bewerbung; gegebenenfalls autorisierte rechtliche Namensfreigabe. | Interne Vorschau und öffentlich zugängliche Namens-/Aussagenprüfung technisch abschließen. | Betreiberentscheidung |

## 6. Inaktive historische Arbeitspakete und Zuordnung

Die abgeschlossenen **6/6 Kernbereiche, 18/29 historischen Folgepakete und 7/7 AP-Verträge** behalten ihren damaligen Umfang. Der Vorgängeraudit bewertete 96 Positionen, davon 37 vollständig erfüllt, 10 zur Nachprüfung, 21 teilweise umgesetzt, 7 offen, 4 überholt und 17 extern abhängig. Das ist eine historische Bestandsaufnahme. Für den heutigen Abschluss gilt der Vier-Kriterien-Stand oben.

| Historisches Register | Unveränderter Nachweis |
|---|---|
| 96 Teilkriterien und ihre Einzelbegründungen | [Vollständige Zuordnungstabelle vor der neuen Priorisierung](https://github.com/joke0071/foliolab-open/blob/0c9e6a5727c00159f30689eec21006f709460456/docs/KONSOLIDIERTE_ROADMAP.md#L170) |
| 41 frühere AP-Familien und E01–E11 | [52 historische Familien mit Einzelkarten und Beleggrenzen](https://github.com/joke0071/foliolab-open/blob/0c9e6a5727c00159f30689eec21006f709460456/docs/KONSOLIDIERTE_ROADMAP.md#L273). Damaliger Stand: 39 ersetzt, 12 verifiziert, eine überholt. |
| FLH, UH, WH, AT, BENCH, R/WP/PLUS, TRUST, UI und Effizienz | [Weitere historische Bezeichnungen und Herkunft](https://github.com/joke0071/foliolab-open/blob/0c9e6a5727c00159f30689eec21006f709460456/docs/KONSOLIDIERTE_ROADMAP.md#L332) |
| Offene Issues zum Auditzeitpunkt | [Zuordnung der 23 Issues](https://github.com/joke0071/foliolab-open/blob/0c9e6a5727c00159f30689eec21006f709460456/docs/KONSOLIDIERTE_ROADMAP.md#L380) |

Der alte Stichtagseditor, frühere Pflichtanbieter und die universelle Verlassenswarnung bleiben historisch abgelöst (U06, V04, Q07). Veraltete Release-/Branch-Anweisungen (Q08) und der alte AP42-Startauftrag bleiben im Archiv. Als separate Vorhaben entfallen der zweite Allokationsring, ein zweiter Renditerechner, der pauschale M3-Gesamtaudit, erneute AP48-Textpflege und erneute Kernzertifizierung. Die 6×1-Ansicht und ein unkalibrierter Portfolio-Score bleiben ohne Entwicklungsslot.

## 7. Technische Nachweise und Referenzen

| Quelle | Inhalt und Reichweite |
|---|---|
| [Planungsstand vor der Freigabe am 2. Dezember](https://github.com/joke0071/foliolab-open/blob/b17801bbf9ba6b4fd55f2c73864bac0cf6bcb071/docs/KONSOLIDIERTE_ROADMAP.md) | Historische Auditmatrix, Wortlautvergleich der Leerzustände sowie fachliche Sollwerte und Testbelege der Portfolioanalyse. |
| [Ungekürzter Vorgänger auf Main](https://github.com/joke0071/foliolab-open/blob/3d1f09ef19db93c577b6689437da9cbf238817e4/docs/KONSOLIDIERTE_ROADMAP.md) | Enthält die eingefrorenen AP-Prüfberichte, Abweichungen, vollständigen Zahlenorakel, Gate G, Zwischenfehler, Nachweislinks und die frühere Einschränkung des Abschlussumfangs. Historisches Archiv. |
| [Restarbeiten-Audit v179](https://github.com/joke0071/foliolab-open/blob/3d1f09ef19db93c577b6689437da9cbf238817e4/docs/KONSOLIDIERTER_RESTARBEITEN_AUDIT.md) und [Roadmap v179/v180](https://github.com/joke0071/foliolab-open/blob/cd3151ed33acf12e393ab395c0d049cec8daf3d1/docs/KONSOLIDIERTE_ROADMAP.md) | Originalmatrix FLH03, AT, BENCH, R/WP/PLUS, UI17/AUD, technische Randbedingungen und damalige Entscheidungen. |
| [Historische Vollständigkeitsprüfung](https://github.com/joke0071/foliolab-open/blob/94ec689a5dad9262f876565cc6ef1e664145ce05/docs/ROADMAP_VOLLSTAENDIGKEIT_2026-11-02.md) und [Scope-/31-Issue-Matrix](https://github.com/joke0071/foliolab-open/blob/94ec689a5dad9262f876565cc6ef1e664145ce05/docs/KONSOLIDIERTE_ROADMAP.md) | L01–L12, 1.0-Scope, A01–A10, Altentscheidungen sowie Links zu Vorgängerplänen und Belegen. |
| [Kernbuch mit 1.0-Abnahme](https://github.com/joke0071/foliolab-open/blob/94ec689a5dad9262f876565cc6ef1e664145ce05/docs/FOLIOLAB_1_0_RELEASE_ACCEPTANCE_2026-11-18.md) und [Folgebuch mit Zwischenständen und Originalen](https://github.com/joke0071/foliolab-open/blob/94ec689a5dad9262f876565cc6ef1e664145ce05/docs/ROADMAP_EXECUTION_2026_11_25.md) | Historische Zähler, Finanz- und Gerätefälle, Steuerbelege, CI-Messungen und externe Nachweisgrenzen. Die interne Vorschau und veröffentlichte Walletbelege sind dort einzeln verlinkt. |
| [41er-Einzelplan](https://github.com/joke0071/foliolab-open/blob/36ec34ec38c2272872950a1ea5b55433c136d886/docs/KONSOLIDIERTE_ROADMAP.md), [E01–E11 vor Streichung](https://github.com/joke0071/foliolab-open/blob/f2be30f05377044129dc2a75169d4f96b919fd5a/docs/KONSOLIDIERTE_ROADMAP.md), [CSV-/Buchungszielvertrag](https://github.com/joke0071/foliolab-open/blob/f2be30f05377044129dc2a75169d4f96b919fd5a/docs/CSV_IMPORT_UND_BUCHUNGEN.md) | Die Detailkriterien aller Unterkarten bleiben abrufbar. Die elf Belegzeilen wurden am verkürzten 30.11.-Abschluss vorbei erneut bewertet. |
| [Produktmodule](https://github.com/joke0071/foliolab-open/tree/7ed19af496bccde55dd07eb2b9284a7bb2d6306d/src), [Testinventar](https://github.com/joke0071/foliolab-open/tree/7ed19af496bccde55dd07eb2b9284a7bb2d6306d/tests), [Release-Workflow](https://github.com/joke0071/foliolab-open/blob/7ed19af496bccde55dd07eb2b9284a7bb2d6306d/.github/workflows/import.yml) | Genannte JS-Module liegen unter src/, Testdateien unter tests/. Browserergebnisse aus den verlinkten GitHub-Läufen; die 1.631 lokalen Node-Tests des Vorgängeraudits sind am damaligen Baum dokumentiert. |
| [Drive-Reviewbefunde](https://github.com/joke0071/foliolab-open/blob/f2be30f05377044129dc2a75169d4f96b919fd5a/docs/release-evidence/sw368-leadership-2026-11-28/drive-review.md), [CMC-Adaptertests](https://github.com/joke0071/foliolab-open/blob/f2be30f05377044129dc2a75169d4f96b919fd5a/docs/release-evidence/sw368-leadership-2026-11-28/sentiment-preparation/cmc-sentiment.test.mjs), [Windows-K4](https://github.com/joke0071/foliolab-open/blob/f2be30f05377044129dc2a75169d4f96b919fd5a/docs/WINDOWS_K4_PLATFORM_ACCEPTANCE_2026-11-16.md), [Windows-K6/Bitpanda](https://github.com/joke0071/foliolab-open/blob/f2be30f05377044129dc2a75169d4f96b919fd5a/docs/SW321_WINDOWS_K6_BITPANDA_2026-11-16.md) | Isolierter Modellstand, isolierter Quelladapter und plattformspezifische Gegenproben. |

### Fortsetzung nach Freigabe des Einzelplatz-Kerns

> Der Einzelplatz-Kern ist mit SW448 und allen vier Kriterien aus Abschnitt 3 abgenommen. Für die freigegebene erste Ausbauetappe gelten die sieben Liefergegenstände und die Releasefolge aus Abschnitt 4. Bei einem neuen Produktrelease den Auslieferungsnachweis dem jeweils geprüften Produktcommit zuordnen. Die beiden SW448-Messungen bleiben unter ihrem ursprünglichen Produktstand erhalten.
