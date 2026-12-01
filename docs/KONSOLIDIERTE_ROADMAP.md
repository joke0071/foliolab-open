# FolioLab Open · Verbindliche Entwicklungsroadmap

## 1. Produktstand und Fortschritt · 1. Dezember 2026

**Projektabschluss bedeutet die Freigabe des alltagstauglichen Einzelplatz-Kerns.** Der Kern umfasst das lokale Portfolio, die unterstützten Importe, das führende Buchungsjournal mit FIFO und Kapitalflüssen, die vorhandenen Direktaktionen und jüngsten Rücknahmen, nachvollziehbare Bewertungslücken, Offline-Nutzung und sichere Wiederherstellung. Die Priorisierung vom 1. Dezember verschiebt Erweiterungen in den optionalen Backlog. Ihre vorhandenen Teilabnahmen und offenen Kriterien bleiben nachvollziehbar.

**3 von 4 Abschlusskriterien erfüllt.** Technische Liefergegenstände **2/2**. Öffentliche Aussagen **1/1**. Produktionsnachweis für die PIN-geschützte Cloudflare-Pages-Instanz **0/1** (Deployment und PIN-Schutz bestätigt, autorisierter Abruf offen). X01–X17 werden separat erfasst. X10 zählt einmal als Auslieferungsnachweis und trägt nicht zum technischen Feature-Fortschritt bei.

| Gegenstand | Geprüfter Stand |
|---|---|
| Produkt und Main | SW447 aus dem [Main-Merge `240d12ca`](https://github.com/joke0071/foliolab-open/commit/240d12ca0d003d3e381e2bb0adf9bfa6cdb290e4) von [#504](https://github.com/joke0071/foliolab-open/pull/504). Dialoge, Installationshilfe und Q05 sind im selben Produktstand integriert. Das Cloudflare-Pages-Deployment auf [foliolab.pages.dev](https://foliolab.pages.dev/) und der erwartete anonyme Access-Redirect sind für diesen Commit bestätigt. [Cloudflare-Prüfung](https://github.com/joke0071/foliolab-open/actions/runs/46687793995/job/142801610301) |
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

## 3. Vier Kriterien für den Projektabschluss

| Kriterium | Status | Was den Haken auslöst |
|---|---|---|
| #504 · Dialoge und Installationshilfe | **✓ Erfüllt.** [PR #504](https://github.com/joke0071/foliolab-open/pull/504), [Merge `240d12ca`](https://github.com/joke0071/foliolab-open/commit/240d12ca0d003d3e381e2bb0adf9bfa6cdb290e4) und [gemeinsame Paketabnahme](https://github.com/joke0071/foliolab-open/actions/runs/46687793995/job/142827275689) gehören zu demselben SW447-Produktstand. | Dialogumfang und Installationshilfe sind in Main integriert. Chromium, Firefox und WebKit bestätigten die Dialoggeometrie, Scrollsperre, Schließen und Fokus-Rückgabe bei 390 und 1280 CSS-px. Verwerf- und Schreibschutz sowie Offline-Betrieb wurden ebenfalls geprüft. |
| AP49 / Q06 · erste reguläre Zeitmessung | **✓ Erfüllt.** #503 integriert und erster regulärer Main-Lauf vollständig ausgewertet. | Beide Browsergruppen, gemeinsamer Check, SHA-gebundene Artefakte, Queue und Vergleich mit SW443/SW444 sind in Abschnitt 2 belegt. |
| Q05 · öffentliche Produkt- und Datenschutzaussagen | **✓ Erfüllt.** Die korrigierten [README-Passagen](https://github.com/joke0071/foliolab-open/blob/240d12ca0d003d3e381e2bb0adf9bfa6cdb290e4/README.md#L88) sind auf Main veröffentlicht. Die [Backup-Hilfe](https://github.com/joke0071/foliolab-open/blob/240d12ca0d003d3e381e2bb0adf9bfa6cdb290e4/index.html#L226) wurde im aus diesem Commit gebauten [SW447-Release-Paket](https://github.com/joke0071/foliolab-open/actions/runs/46687793995) online und nach Offline-Neustart geprüft. | Backup-Inhalt, Drive-Authentifizierung und Behandlung historischer Daten stimmen mit der Implementierung überein. |
| X10 · PIN-geschützte Produktivinstanz | **Teilweise verifiziert.** Deployment und PIN-Schutz für `240d12ca` bestätigt. [`cloudflare-access`](https://github.com/joke0071/foliolab-open/actions/runs/46687793995/job/142801610301) prüfte am 01.12.2026 um 17:30 MEZ die erwartete Access-Weiterleitung bei anonymen GETs auf `/` und `/sw.js` auf [foliolab.pages.dev](https://foliolab.pages.dev/). Die verfügbare Browsersitzung zeigte die Access-Anmeldung. | Für die vollständige Abnahme fehlen autorisierte GETs von `/` und `/sw.js`. App-HTML und SW dem SHA-gebundenen Release-Paket zuordnen und Cacheversion sowie CSP `frame-ancestors 'none'` und `X-Frame-Options: DENY` an den tatsächlichen App-Antworten prüfen. Zeitpunkt mit Zeitzone, Pfade, HTTP-Status, Header, Cache und Release-SHA festhalten. |

### Belege zu Q05 und X10

Der [Vollbackup-Abschnitt](https://github.com/joke0071/foliolab-open/blob/240d12ca0d003d3e381e2bb0adf9bfa6cdb290e4/README.md#L88) und die [Backup-Hilfe](https://github.com/joke0071/foliolab-open/blob/240d12ca0d003d3e381e2bb0adf9bfa6cdb290e4/index.html#L226) beschreiben den Ausschluss von Google-Zugriffstokens und privaten Geräteschlüsseln aus dem Backup sowie den kurzlebigen Zugriffstoken für Anfragen an Google. Die README beschreibt [den Umgang mit alten Gesamtwertlisten](https://github.com/joke0071/foliolab-open/blob/240d12ca0d003d3e381e2bb0adf9bfa6cdb290e4/README.md#L169) und [die Herkunft der Einzelverläufe](https://github.com/joke0071/foliolab-open/blob/240d12ca0d003d3e381e2bb0adf9bfa6cdb290e4/README.md#L216) aus Journal, Eröffnungen und datierten Quellen. Die Offline-Gegenprobe nutzte einen neuen Tab bei gesperrtem Netzwerk und aktivem Service Worker `foliolab-open-v447`. [Drive-Transport](../src/drive-backup.js) · [Vollbackup](../src/complete-backup.js) · [Migration](../src/journal-migration.js)

Erwartete SHA-256-Werte für den noch offenen autorisierten X10-Abruf. Das Release-Paket stammt aus `240d12ca0d003d3e381e2bb0adf9bfa6cdb290e4` und verwendet `foliolab-open-v447`.

| Pfad | SHA-256 im Release-Paket |
|---|---|
| `/` (`index.html`) | `1068dc01f046b4553f2605b76066f2a06e2396313892e186ef01a94f1114b866` |
| `/sw.js` | `cf959e09a46f1195ca76c0b52d21c36fd9265f897fb91ca98ea378dba67e8710` |

Die erwarteten Header stehen in der [Auslieferungskonfiguration](../_site/_headers).

## 4. Optional / kein Release-Blocker (Backlog)

Die folgende Zuordnung ersetzt die frühere Reihenfolge AP42–AP48. Sie enthält nur den verbleibenden Umfang. Die Kernfunktionen in Abschnitt 2 bleiben abgenommen. Zu jeder ID bleiben ursprüngliche Schritte, Teilnachweise und Abnahmekriterien in den [eingefrorenen Paketkarten](https://github.com/joke0071/foliolab-open/blob/0c9e6a5727c00159f30689eec21006f709460456/docs/KONSOLIDIERTE_ROADMAP.md#L32) erhalten.

| Paket / Rest-IDs | Optionaler Umfang |
|---|---|
| AP42 · U01, U02 | Allgemeines selektives Undo des früheren Stapels A nach unabhängiger Buchung B. Referenzfall 87 → 7 → 87 EUR mit identischem B. Portabler Finanz-/Herkunftsbeleg und lokales Undo haben verschiedene Lebenszyklen; ein Restore eines anderen Portfolios entwertet lokale Undo-Berechtigungen. |
| AP42 · U03, U04, U05 | Sichere Direktaktionen für verknüpfte Positionen und Konten, einschließlich Gegenpostings und objektübergreifendem Undo. Zusätzliche Toast-/Hoveranforderungen verbleiben im Backlog. |
| AP43 · E01.T, E02.TR, E02.BP, I01, I02 | Zusätzliche Kraken-Order-/FX-Teilfüllungen, native TR-AT-Abrechnung, Bitpanda-BCI25 und Stichtagssalden, ING/Scalable/DKB sowie weitere qualifizierbare B-Dialekte. Unterstützte Kraken-, Bitpanda-, flatex-, Bittr- und Ledger-Live-Fälle bleiben Kernbestand; der generische TR-Fall ist vom nativen AT-Profil unterscheidbar. |
| AP43 · I03, I04, I05, I07 | Community-JSON und dauerhafte Mappingvorlagen, zusätzliche generische Zuordnungen, flatex-Varianten und weitere Ereignisklassen. |
| AP43 · E04.T, I06 | AT-Jahresreport mit Einzelereignissen desselben Depots und Kostenbasisüberleitung. Gemischte Kapitalmaßnahmen über den belegten Stückrest hinaus sind teilweise implementiert; kombinierte Fälle verbleiben als Entwicklung. |
| AP43 · I08, I09 | Optionale lesende Börsen-APIs und begrenzte PDF-Machbarkeitsprüfung. |
| AP44 · E03.T, E05.T, W01, W02 | Slotgleicher Stake-Gesamtbestand, P-Chain/Sonic-Auszahlung, zusätzliche Mehrkettenfälle und ggf. zusätzliche Fortsetzung über den Walletdialog. Vorhandene Rewards/Scanner behalten ihre ausgewiesene Abdeckung. |
| AP45 · E06.T, E07.T, E08.T, I10, Q01 | Zusätzliche Geräte- und Langzeit-/Recoveryqualifikation, 50k/100k-Stresstests und ergänzende Datenschutz-/Plattformnachweise. Das normale CAS-, Recovery-, Sicherheits- und Offline-Gate bleibt in der Produktpflege bestehen. Die Domainprüfung ist ausschließlich X10 zugeordnet. |
| AP46 · V01, V02, E09.T | Weitere automatische Listing-/Quellenauswahl, historische Kurs-/FX-Lücken gezielt nachladen und nach Offline/429 wiederaufnehmen, vollständiger VWCE-/TWR-Vergleich. Beleglücken bleiben im Kern sichtbar. |
| AP46 · E10.C, E10.S | Produktive CMC- und CNN-Originalindizes, jeweils mit eigenem Datenweg, Zeitstempel und Berechtigung. |
| AP47 · Q02, E11.T | Zusätzliche reale Backup-Lebenszyklusprüfung und echter verschlüsselter Multi-Device-Sync mit Konflikten, Widerruf, unabhängiger Prüfung und A/B-Readback. [Isolierter Review #427](https://github.com/joke0071/foliolab-open/pull/427) |
| AP48 · Q03, Q04 | Bedienkomfort über den Dialogumfang von #504 hinaus. Den historischen 6×1-Wunsch erst bei geklärtem Kontext aufgreifen. Presets, Diagnoseexport, Zielgewichte/Sparplanplanung und Score bleiben bedingte Produktideen. Der pauschale UI-Gesamtaudit entfällt als Arbeitsauftrag. |

Q05 ist ausschließlich dem Aussagenabgleich in Abschnitt 3 zugeordnet. Eine allgemeine rechtliche Namensfreigabe bzw. Bewerbung bleibt eine gesonderte Betreiberentscheidung unter X17. Q06 ist mit AP49 abgenommen.

## 5. Externe Nachweise · X01–X17

Diese IDs präzisieren, welche Aussage ein Original, Zugang oder Gerät belegen könnte. **Nur X10 gehört zum Kernabschluss.** X07 und X11 sind historische Einzelfalldiagnosen. X17 bezeichnet eine Betreiberentscheidung. Alle übrigen X-Zeilen gehören ausschließlich zur optionalen Erweiterung. Synthetische Fixtures belegen Verarbeitung, unabhängige Rechenorakel die angegebenen Sollwerte und echte Originale das jeweilige Ereignis.

| ID | Herkunft | Für die Originalaussage erforderlich | Eigenständig verfügbarer Nachweis | Zuordnung |
|---|---|---|---|---|
| X01 | E01 · Kraken | Original-Fills derselben Order, Gebührenwährung, Netto und zugehöriger Ledger. | Synthetische Zwei-Fill-Order und unabhängige Salden prüfen die Rechen-/Zuordnungslogik. | Optional · AP43 |
| X02 | E02 · TR AT | Regionaler nativer Export und Abrechnung desselben Geschäfts. | Öffentliches Paar, falls belegbar, sonst dokumentierter Dialekt plus synthetisches Settlement. Persönlicher TR-Auszug unnötig. | Optional · AP43 |
| X03 | E02 · Bitpanda | Separater gebuchter Cashsaldo und BCI25-Einzelmengen zum gleichen Stichtag. | Synthetische Komponenten und unabhängige Endsalden; vorhandene UI-Rechnung wiederverwenden. | Optional · AP43 |
| X04 | E04 · AT05-B | Jahresreport und Einzelereignisse desselben Depots/Jahrs, fachlich unabhängige Bestätigung der Basisüberleitung. | Rechenorakel und öffentliche OeKB-/Broker-Einzelbelege; Abweichung pro Posten ausweisen. | Optional · AP43 |
| X05 | FLH03/05 · weitere Anbieter | Nur für tatsächlich unbelegte Dialekte: unabhängige Original-/Endsalden oder echte API-Berechtigung für den konkreten Zugang. | Öffentliche Version, reproduzierbare Fixture und lokaler Capability-Test; Unterstützungsstufe je Profil. | Optional · AP43 |
| X06 | E03 · Staking | Unabhängiger historischer Portfolio-Anker für freie und delegierte Menge am selben Slot. | Öffentliches Archiv oder lückenloser Vorwärtslauf ab belegtem Anfang kann gleichwertig sein; Fixture belegt nur die Verarbeitung. | Optional · AP44 |
| X07 | E05 · ETH-Incident | Unveränderte erste und folgende Antwort der damaligen privaten Sitzung für eine Aussage über deren Ursache. | Öffentliches Originalpaar und typisierte Gegenfälle qualifizieren die allgemeine Fortsetzung. | Historische Diagnose |
| X08 | E06/E07 · physische Geräte | Messzugriff auf reales Android, separates physisches Restoreziel und beobachtetes OS-Bereinigungsereignis, jeweils einzeln nachtragen. | Fünfermessungen auf AVD, getrennte Profile/Hosts, simulierte Eviction und kanonischer Restorevergleich. | Optional · AP45 |
| X09 | E08 · natives Verhalten | Persistenter nativer Safari-ITP-Langzeitfall, ausstehende native TalkBack-/IME-/Zoomfälle je Betriebssystem. | Vorhandene Safari-/VoiceOver-Belege und Drei-Engine-/Axe-Prüfung decken konkrete Bedienpfade ab. | Optional · AP45 |
| X10 | E08 · Cloudflare Pages | Autorisierter GET von `/` und `/sw.js` auf [foliolab.pages.dev](https://foliolab.pages.dev/) zum finalen Produktcommit. App-HTML, Service Worker, Cacheversion und tatsächliche Schutzheader dem Release zuordnen. | [`cloudflare-access`](https://github.com/joke0071/foliolab-open/actions/runs/46687793995/job/142801610301) bestätigt das Deployment für SW447 und den vorgesehenen PIN-Schutz bei anonymem Abruf. App-Inhalt, SW und Header hinter der Anmeldung sind offen. | Kernabschluss · Auslieferung |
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

Der alte Stichtagseditor, frühere Pflichtanbieter und die universelle Verlassenswarnung bleiben historisch abgelöst (U06, V04, Q07). Veraltete Release-/Branch-Anweisungen (Q08) und der alte AP42-Startauftrag bleiben im Archiv.

## 7. Technische Nachweise und Referenzen

| Quelle | Inhalt und Reichweite |
|---|---|
| [Ungekürzter Vorgänger auf Main](https://github.com/joke0071/foliolab-open/blob/3d1f09ef19db93c577b6689437da9cbf238817e4/docs/KONSOLIDIERTE_ROADMAP.md) | Enthält die eingefrorenen AP-Prüfberichte, Abweichungen, vollständigen Zahlenorakel, Gate G, Zwischenfehler, Nachweislinks und die frühere Einschränkung des Abschlussumfangs. Historisches Archiv. |
| [Restarbeiten-Audit v179](https://github.com/joke0071/foliolab-open/blob/3d1f09ef19db93c577b6689437da9cbf238817e4/docs/KONSOLIDIERTER_RESTARBEITEN_AUDIT.md) und [Roadmap v179/v180](https://github.com/joke0071/foliolab-open/blob/cd3151ed33acf12e393ab395c0d049cec8daf3d1/docs/KONSOLIDIERTE_ROADMAP.md) | Originalmatrix FLH03, AT, BENCH, R/WP/PLUS, UI17/AUD, technische Randbedingungen und damalige Entscheidungen. |
| [Historische Vollständigkeitsprüfung](https://github.com/joke0071/foliolab-open/blob/94ec689a5dad9262f876565cc6ef1e664145ce05/docs/ROADMAP_VOLLSTAENDIGKEIT_2026-11-02.md) und [Scope-/31-Issue-Matrix](https://github.com/joke0071/foliolab-open/blob/94ec689a5dad9262f876565cc6ef1e664145ce05/docs/KONSOLIDIERTE_ROADMAP.md) | L01–L12, 1.0-Scope, A01–A10, Altentscheidungen sowie Links zu Vorgängerplänen und Belegen. |
| [Kernbuch mit 1.0-Abnahme](https://github.com/joke0071/foliolab-open/blob/94ec689a5dad9262f876565cc6ef1e664145ce05/docs/FOLIOLAB_1_0_RELEASE_ACCEPTANCE_2026-11-18.md) und [Folgebuch mit Zwischenständen und Originalen](https://github.com/joke0071/foliolab-open/blob/94ec689a5dad9262f876565cc6ef1e664145ce05/docs/ROADMAP_EXECUTION_2026_11_25.md) | Historische Zähler, Finanz- und Gerätefälle, Steuerbelege, CI-Messungen und externe Nachweisgrenzen. Die interne Vorschau und veröffentlichte Walletbelege sind dort einzeln verlinkt. |
| [41er-Einzelplan](https://github.com/joke0071/foliolab-open/blob/36ec34ec38c2272872950a1ea5b55433c136d886/docs/KONSOLIDIERTE_ROADMAP.md), [E01–E11 vor Streichung](https://github.com/joke0071/foliolab-open/blob/f2be30f05377044129dc2a75169d4f96b919fd5a/docs/KONSOLIDIERTE_ROADMAP.md), [CSV-/Buchungszielvertrag](https://github.com/joke0071/foliolab-open/blob/f2be30f05377044129dc2a75169d4f96b919fd5a/docs/CSV_IMPORT_UND_BUCHUNGEN.md) | Die Detailkriterien aller Unterkarten bleiben abrufbar. Die elf Belegzeilen wurden am verkürzten 30.11.-Abschluss vorbei erneut bewertet. |
| [Produktmodule](https://github.com/joke0071/foliolab-open/tree/7ed19af496bccde55dd07eb2b9284a7bb2d6306d/src), [Testinventar](https://github.com/joke0071/foliolab-open/tree/7ed19af496bccde55dd07eb2b9284a7bb2d6306d/tests), [Release-Workflow](https://github.com/joke0071/foliolab-open/blob/7ed19af496bccde55dd07eb2b9284a7bb2d6306d/.github/workflows/import.yml) | Genannte JS-Module liegen unter src/, Testdateien unter tests/. Browserergebnisse aus den verlinkten GitHub-Läufen; die 1.631 lokalen Node-Tests des Vorgängeraudits sind am damaligen Baum dokumentiert. |
| [Drive-Reviewbefunde](https://github.com/joke0071/foliolab-open/blob/f2be30f05377044129dc2a75169d4f96b919fd5a/docs/release-evidence/sw368-leadership-2026-11-28/drive-review.md), [CMC-Adaptertests](https://github.com/joke0071/foliolab-open/blob/f2be30f05377044129dc2a75169d4f96b919fd5a/docs/release-evidence/sw368-leadership-2026-11-28/sentiment-preparation/cmc-sentiment.test.mjs), [Windows-K4](https://github.com/joke0071/foliolab-open/blob/f2be30f05377044129dc2a75169d4f96b919fd5a/docs/WINDOWS_K4_PLATFORM_ACCEPTANCE_2026-11-16.md), [Windows-K6/Bitpanda](https://github.com/joke0071/foliolab-open/blob/f2be30f05377044129dc2a75169d4f96b919fd5a/docs/SW321_WINDOWS_K6_BITPANDA_2026-11-16.md) | Isolierter Modellstand, isolierter Quelladapter und plattformspezifische Gegenproben. |

### Fortsetzungsprompt für den nächsten offenen Abschluss

> Prüfe den aktuellen Produktstand und Abschnitt 3 dieser Roadmap. #504, AP49/Q06 und Q05 sind für die dort belegten Stände abgenommen. Für X10 verwende zuerst den Main-Job `cloudflare-access` zum geprüften Produktcommit. Die PIN-Abfrage ist das erwartete anonyme Ergebnis. Prüfe anschließend einen vorhandenen autorisierten Nachweis oder nutze eine vorhandene autorisierte Sitzung für GETs von `/` und `/sw.js` auf https://foliolab.pages.dev/. Vergleiche beide Antworten per SHA-256 mit dem Release-Paket. Halte Zeit mit Zeitzone, Pfade, Status, Release-SHA, Cacheversion und tatsächliche Antwortheader fest. Der PIN-Schutz bleibt aktiv. Aktualisiere den Abschlusszähler bei belegtem X10 auf 4/4. Die optionalen Pakete werden durch einen eigenen Folgeauftrag aktiv.
