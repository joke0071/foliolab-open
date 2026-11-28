# Gezielte UI-Abnahme SW368 und PR464

Datum: 28.11.2026 Europe/Vienna. Verantwortlich: unabhängiger UI-Prüfagent, ohne Produktänderung.

## Exakte Stände und Umgebung

- SW368 Main `19f805443dfdaa96276be9bf8a28d8f3c3c89997`.
- SW369 PR464 Head `37f5821977c0f8a9a6b592c32d01f865fc4ace0f`, separater unveränderter Worktree `ui369`.
- Linux, Playwright 1.56.1, Chromium headless shell 141, lokale HTTP-Server. Service Worker für diese gezielte Layoutprüfung blockiert; CSP aus Original-HTML aktiv. Keine Produktions-/Geräte-/Safari-Abnahme.
- Ausschließlich synthetische Fixture aus `docs/ui-copilot-2026-11-03/capture.mjs` (lange Anbieter-/Positionsnamen, acht Cashpositionen und Buchungen, fünf Referenzwerte). Keine privaten Daten.

## Neu bewiesen

Je Stand 20 Ansichten: Übersicht/Verlauf/Positionen/Buchungen/Mehr bei 320,390,768,1440 CSS-Pixeln. Alle normalen Ansichten ohne horizontalen Seitenüberlauf. Auf Mobilbreiten bleibt sticky Hauptnavigation nach Scroll erreichbar. Verlauf-Gesamtvermögen bleibt bei Prozentwechsel unverändert in EUR. Monatsfilter lässt alle Monate wählen. Nach allen Navigationen/Einheiten-/Monatwechseln bleibt der vollständige kanonische IndexedDB-Record einschließlich Revision bytegleich. Keine Pageerrors.

Belege: `ui-probe.json`, `ui-probe369.json`. Der dauerhafte Regressionstest ist `tests/browser-ui-textscale.mjs` am finalen Kandidaten. Synthetische Screenshots wurden intern geprüft und nicht in dieses Textpaket übernommen.

## Reproduzierte Fehler und bestehende Korrektur

SW368 setzt Balken-/Punktfarben per Inline-style-Attribut. CSP `style-src 'self'` verwirft sie. Gezielter Kontrollversuch zeigt bei 320 und390: Balkenbreite 0, computed background `rgba(0,0,0,0)`, Anlageklassen-DOM vor Vermögensmetriken. Dies ist kein hypothetisches Risiko.

PR464 setzt Farben/Breiten programmgesteuert und Metriken vor Allokation. Exakter Vergleich: 320 Balken288px,390 Balken358px, Farbe `rgb(0,134,83)`, Punkt gleiche Farbe; DOM metricsBeforeAllocation=true. Beide Probleme damit am PR-Head behoben.

## 200 Prozent: Umfang und offene Abweichung

Bestehende `tests/browser-ui-textscale.mjs` läuft auf beiden exakten Ständen vollständig PASS: 320/768, Listen Normal/Verwaltung, Mehr, mobilen Dashboardheader/Nav; Record unverändert. Das ist berechnete Fontverdopplung, kein Browserzoom.

Zusätzlich wurden alle fünf mobilen Header und die Navigation mit exakt verdoppelten berechneten Fontgrößen je Element bei allen vier Breiten geprüft. 20 Ansichten durchlaufen, Record unverändert. PR464-Verlauf überläuft bei320 (scrollWidth393) und390 (393). Alle anderen Ansichten/Breiten bestehen Seitenüberlaufprüfung. Ursache `.history-summary-values{grid-template-columns:1.1fr 1fr}` mit automatischen Min-content-Grenzen; das untrennbare verdoppelte Gesamtvermögen-Label beansprucht232px, zweite Spalte reicht bis x393. Der intern betrachtete Screenshot zeigte denselben Überlauf; der vollständige Durchgang ist in `ui-probe369-hfont.json` gesichert. Je Zeile ist `headerFontDouble.pass` maßgeblich; top-level `passed:true` belegt nur den vollständig durchgelaufenen Grundparcours.

Kleinste plausible Korrektur: Gridspalten `minmax(0,1.1fr) minmax(0,1fr)`, Zellen `min-width:0`, Labels mit geeigneter Wortumbruchregel. Integration liegt beim Hauptagenten.

Headless Ctrl++-Probe änderte innerWidth1440, devicePixelRatio1, visualViewport.scale1 nicht. Kein echter 200%-Browserzoom belegt. Keine Ausgabe als Zoomabnahme.

## Weitere Umfangslücke

Mobile Übersicht blendet `.dashboard-change` aus. Ihr EUR/Prozent-Schalter steuert ausschließlich Anlageklassenanteile. Der aktuelle explizite Auftrag fordert auch auf Übersicht eine gewinn-/veränderungsbezogene EUR/Prozent-Wahl. Hauptagent wurde informiert und integriert die Anzeige im bestehenden PR464-Kandidaten mit Wiederverwendung von periodGain. Der bisher geprüfte Head erfüllt diesen Punkt noch nicht.

## Restgrenze

Keine vollständige Folgepaketabnahme neu; Paketstand bleibt18/29. Finale UI-Freigabe erfordert erneute zielgerichtete Prüfung der integrierten Korrekturen sowie verbindliche CI am finalen Head. Authentifizierte Livefunktion und native Geräte bleiben separate Kriterien.

## Bewahrte Erstversuche

- Erste lokale Teststarts scheiterten vor Appprüfung an Playwright1.64.1/fehlendem Browserbuild1248. Danach vorhandene projektübliche1.56.1/Chromium1194 verwendet, ohne Installation.
- Separater Serverstart war im nachfolgenden Kommando nicht erhalten: ERR_CONNECTION_REFUSED. Server und Tests im selben Ausführungsaufruf wiederholt.
- Erste 200%-Headeruntersuchung stoppte nach erstem echten Überlauf. Danach unveränderter Head mit Befund pro Ansicht vollständig durchlaufen.

## Integrierte Korrektur und Regression (28.11.2026 Europe/Vienna)

Hauptagent integrierte die beschriebenen Gridkorrekturen und eine separate mobile Gewinn-EUR/Prozent-Anzeige in `sw369-candidate` (noch Arbeitsbaumdelta auf PR464). Der UI-Prüfagent änderte ausschließlich `tests/browser-ui-textscale.mjs`: statt nur Dashboard bei320 werden alle fünf Header und die Navigation bei320 und390 exakt pro Element auf doppelte berechnete Fontgröße gesetzt, geprüft und danach wiederhergestellt. Vorhandene Listen-/Verwaltung-/IDB-Prüfungen bleiben bestehen. Keine Behauptung eines Browserzooms.

Reproduzierbare Rot/Grün-Kontrolle:
- Neuer Test gegen unveränderten PR464Head `37f5821977c0f8a9a6b592c32d01f865fc4ace0f`: ROT bei `chromium 320 history enlarged mobile header and navigation`, ausschließlich `overflow:true` stattfalse. Log `ui-textscale-regression-old.log`.
- Neuer Test gegen integrierten Arbeitsbaum: Chromium vollständigPASS (`ui-textscale-final.log`), Firefox vollständigPASS (`ui-textscale-final-cross.log`). WebKit erreichte wegen fehlender Hostbibliothek `libGLESv2.so.2` keinen Appstart, daher ungeprüft in dieser lokalen Umgebung. CI muss WebKit am finalen Commit bestätigen.
- Zusätzlicher20-Ansichten-Parcours gegen integrierten Arbeitsbaum: alle vier Breiten × fünf Tabs sowie alle20 Header-FontverdopplungenPASS; vollständiger IndexedDB-Record unverändert, CSP-Balken/DOM-Reihenfolge weiterhinPASS. Beleg `ui-probe-final.json`.

Getestete Produktbytes:
- src/app.js SHA256 `4047f0b922e80ba3fb21ef59504d1c30c3f6603308e8802404d48ee1e40e03ba`
- styles.css SHA256 `86a5a1a60fc36e222f18f473aef64b501918f2db3dc6d6b8766ccb0b38174652`
- index.html SHA256 `b0e9af12093aeb602450b06ecdd52378d451f216d99e78bfd5753584f07f7292`
- tests/browser-ui-textscale.mjs SHA256 `30df8010dc4002298ad3d067ac1fbd7fa9c6e5b032773bc5bdb3fad7c9b3228a`

Normale Dashboardheaderhöhe mit synthetisch unvollständigen Gewinnstichtagen:262.67px bei320,247.56px bei390; andere Reiter106–187px. Die fehlenden Daten werden korrekt als unbekannt mit Grund gezeigt. Kein Funktionsverlust: Header scrollt weg, Hauptnavigation bleibt erreichbar; auch bei verdoppeltem Headertext keine Seitenüberbreite. Höhe ist gegenüber anderen Reitern sichtbar größer und bleibt eine kompakte-Darstellung-Abwägung, kein rechnerischer oder Speicherfehler. Die Gewinn-/Einheiten-Semantik prüft der getrennte Finanzreview.


Finaler gepushter Korrekturstand: PR #464, SW370, Commit `d39a547acfce267db00c5afb8fd5b969c0023422`, Tree `d8b32039c6a66e34153f6c1279064aa359080c1b`. Die oben geprüften Produktdateien sind per SHA-256 identisch; zusätzlich wurden Service-Worker-Revision und die genannten Tests geändert. Die Pflicht-CI dieses finalen Heads läuft getrennt.
