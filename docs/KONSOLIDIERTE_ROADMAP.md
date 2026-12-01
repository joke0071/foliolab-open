# FolioLab Open · Verbindliche Entwicklungsroadmap

## 1. Produktstand und Fortschritt · 1. Dezember 2026

**Projektabschluss bedeutet die Freigabe des alltagstauglichen Einzelplatz-Kerns.** Der Kern umfasst das lokale Portfolio, die unterstützten Importe, das führende Buchungsjournal mit FIFO und Kapitalflüssen, die vorhandenen Direktaktionen und jüngsten Rücknahmen, nachvollziehbare Bewertungslücken, Offline-Nutzung und sichere Wiederherstellung. Die Priorisierung vom 1. Dezember verschiebt Erweiterungen in den optionalen Backlog. Ihre vorhandenen Teilabnahmen und offenen Kriterien bleiben nachvollziehbar.

**1 von 4 Abschlusskriterien erfüllt.** Technische Liefergegenstände: **1/2** (Release-CI abgenommen, Dialoge offen). Öffentliche Aussagen: **0/1**. Produktionsnachweis für die PIN-geschützte Cloudflare-Pages-Instanz: **0/1**. X01–X17 werden separat erfasst. X10 zählt einmal als Auslieferungsnachweis und trägt nicht zum technischen Feature-Fortschritt bei.

| Gegenstand | Geprüfter Stand |
|---|---|
| Produkt und Main | App-Cache SW445. [#502](https://github.com/joke0071/foliolab-open/pull/502) ist auf Cloudflare Pages als `LIVE_ACCEPTED` dokumentiert. [#503](https://github.com/joke0071/foliolab-open/pull/503) änderte die Release-CI. [Main vor dieser Roadmap-Änderung](https://github.com/joke0071/foliolab-open/commit/0c9e6a5727c00159f30689eec21006f709460456) dokumentiert die Abnahmen beider Änderungen. |
| Abnahmereichweite | SW445: 1.631 Node-Tests, 173 SHA-256-Übereinstimmungen, 11 Chromium-Prüfgruppen und 22 Axe-Scans. Firefox und WebKit bestanden die Paketregression. 105 befüllte Header und 21 Übersichten stimmten im Bildvergleich mit SW444 überein. Offline-Neustart und IndexedDB-Bestand nach SW444→445 in drei Browsern bestätigt. [SW445-Main-Release](https://github.com/joke0071/foliolab-open/actions/runs/46647563744) |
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

Die Paketdauer misst vom ersten Browserjobstart bis zum letzten Browserjobende. [Chromium](https://github.com/joke0071/foliolab-open/actions/runs/46664070418/job/142714038798) lief 13:39 und [Firefox/WebKit](https://github.com/joke0071/foliolab-open/actions/runs/46664070418/job/142714038690) 33:12. Die Browserjobs starteten zwei beziehungsweise drei Sekunden nach Cloudflare. Beide [Nachweispakete für Chromium](https://github.com/joke0071/foliolab-open/actions/runs/46664070418/artifacts/15500932288) und [Firefox/WebKit](https://github.com/joke0071/foliolab-open/actions/runs/46664070418/artifacts/15502007130) sowie der [gemeinsame Freigabecheck](https://github.com/joke0071/foliolab-open/actions/runs/46664070418/job/142737018825) sind dem Merge-Commit zugeordnet.

**Abnahme.** Der [Pflichtlauf am finalen PR-Integrationsstand](https://github.com/joke0071/foliolab-open/actions/runs/46660728551) und der Main-Release waren grün. Die Workflow-Vertragstests prüfen auch Teilerfolg, Abbruch, übersprungene Jobs und Commit-Zuordnung. Der App-Cache blieb SW445. Weitere Zeitvergleiche bei regulären Releases sind optional. AP49 und Q06 sind für den Einzelplatz-Kern vollständig abgenommen.

Queue ab Erstellung des Laufs bis Start des Planjobs: SW443 4 s, SW444 2 s, #503 4 s. Beide Artefakte des ersten parallelen Laufs tragen die vollständige Merge-SHA und Versuch 1.

## 3. Vier Kriterien für den Projektabschluss

| Kriterium | Status | Was den Haken auslöst |
|---|---|---|
| #504 · Dialoge und Installationshilfe | **Offen.** [PR #504](https://github.com/joke0071/foliolab-open/pull/504) liegt als Kandidat SW447 vor. | Finaler Dialogumfang einschließlich bestehender Verwerf-/Schreibschutzregeln in Main integriert; erfolgreiches Release-Paket demselben integrierten Produktstand zugeordnet. Der Produktionsnachweis zählt unter X10. |
| AP49 / Q06 · erste reguläre Zeitmessung | **✓ Erfüllt.** #503 integriert und erster regulärer Main-Lauf vollständig ausgewertet. | Beide Browsergruppen, gemeinsamer Check, SHA-gebundene Artefakte, Queue und Vergleich mit SW443/SW444 sind in Abschnitt 2 belegt. |
| Q05 · öffentliche Produkt- und Datenschutzaussagen | **Offen.** Sachabgleich durchgeführt; konkrete Textkorrekturen unten. | Öffentliche Hilfen und README beschreiben die belegten Datenflüsse und den aktuellen Journalverlauf konsistent. Korrekturen am ausgelieferten bzw. veröffentlichten Text nachprüfen. |
| X10 · PIN-geschützte Produktivinstanz | **Offen.** Cloudflare Pages veröffentlicht den Branch `main` auf [foliolab.pages.dev](https://foliolab.pages.dev/). | Für den finalen Produktcommit zuerst im regulären Main-Lauf den Job `cloudflare-access` mit [Prüfskript](../tools/check-cloudflare-access.py) verifizieren und verlinken. Die Access-Anmeldung ist für anonyme GET-Anfragen vorgesehen. Für die vollständige Abnahme per autorisiertem GET `/` und `/sw.js` abrufen, App-HTML und SW dem SHA-gebundenen Release-Paket zuordnen und Cacheversion sowie CSP `frame-ancestors 'none'` und `X-Frame-Options: DENY` an den tatsächlichen App-Antworten prüfen. Zeitpunkt mit Zeitzone, Pfade, HTTP-Status, Header, Cache und Release-SHA festhalten. |

### Befund zu Q05

Das Portfolio liegt lokal in IndexedDB. Kursabfragen übertragen die erforderlichen Instrument-/Paarangaben, Wallet-Abfragen die für die Abfrage erforderlichen öffentlichen Adressen an die verwendete Quelle. Bei Bitcoin-HD leitet der Scanner Adressen lokal ab. Der Marktbereich nutzt die Pages Function für öffentliche Indikatoren. Drive ist optional: Nach Autorisierung lädt FolioLab verschlüsselte Backups direkt zu Google hoch. Einstellungen und API-/RPC-Zugangsdaten sind nur bei aktivierter Zusatzoption im verschlüsselten Backup enthalten. Der unverschlüsselte Export bleibt ohne API-Schlüssel. [README](../README.md) · [Bitcoin-HD](../src/bitcoin-hd.js) · [Marktabruf](../functions/api/market.js) · [Vollbackup](../src/complete-backup.js)

| Öffentliche Fundstelle | Erforderliche Korrektur |
|---|---|
| Backup-Hilfe in [index.html](https://github.com/joke0071/foliolab-open/blob/0c9e6a57/index.html#L232): Google-Zugriffstokens würden „nie übertragen“. [Drive-Zugriff](https://github.com/joke0071/foliolab-open/blob/0c9e6a57/src/drive-backup.js#L161) sendet den kurzlebigen Token im Authorization-Header an Google. | Die Aussage auf den Backup-Inhalt begrenzen und die Authentifizierung erklären: „Das Backup enthält weder Google-Zugriffstokens noch private Geräteschlüssel. Bei verbundenem Drive verwendet FolioLab den kurzlebigen Zugriffstoken für Anfragen an Google.“ |
| [README zum Vollbackup](https://github.com/joke0071/foliolab-open/blob/0c9e6a57/README.md#L91) und [zu Einzelverläufen](https://github.com/joke0071/foliolab-open/blob/0c9e6a57/README.md#L220) führen Stichtage bzw. die Erfassung aktueller Einzelpositions-Stichtage als gegenwärtige Funktion. AP07 hat den normalen Verlauf und seine Einstiege auf Journal, Eröffnungen und datierte Quellen umgestellt. [Migration](../src/journal-migration.js) · [UI-Gegenprobe](../tests/browser-history-followup.mjs) | Den aktuellen Verlauf und die Behandlung alter Gesamtwertlisten beschreiben; alte Stichtagsfunktionen nur mit ihrer historischen Reichweite nennen. |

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
| X10 | E08 · Cloudflare Pages | Autorisierter GET von `/` und `/sw.js` auf [foliolab.pages.dev](https://foliolab.pages.dev/) zum finalen Produktcommit. App-HTML, Service Worker, Cacheversion und tatsächliche Schutzheader dem Release zuordnen. | Der Main-Job `cloudflare-access` belegt das Deployment zum Commit und den vorgesehenen PIN-Schutz bei anonymem Abruf. Bei fehlendem autorisiertem Readback ist X10 damit teilweise verifiziert. | Kernabschluss · Auslieferung |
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

> Prüfe im Repository https://github.com/joke0071/foliolab-open den aktuellen Main-Stand und die vier Kriterien in Abschnitt 3 dieser Roadmap. Beginne mit #504 und ordne seinen Dialogumfang sowie das erfolgreiche Release-Paket dem integrierten Stand zu. Prüfe Q05 anhand der veröffentlichten README und der Backup-Hilfe im ausgelieferten Release nach Offline-Neustart. Verwende für X10 am finalen Produktcommit zuerst den Job `cloudflare-access` und verlinke den Lauf. Die PIN-Abfrage ist das erwartete anonyme Ergebnis. Prüfe danach vorliegende autorisierte Nachweise zum selben Release oder nutze eine vorhandene autorisierte Sitzung für GETs von `/` und `/sw.js` auf https://foliolab.pages.dev/. Ordne beide Antworten per SHA-256 dem Paket zu und dokumentiere Zeitpunkt, Status, Cacheversion, CSP und X-Frame-Options. Fehlt autorisierter Zugriff nach grünem Job, dokumentiere Deployment und PIN-Schutz als bestätigt und X10 als teilweise verifiziert. Der PIN-Schutz bleibt aktiv. AP49 ist abgenommen. Die optionalen Pakete werden erst durch einen eigenen Folgeauftrag aktiv.
