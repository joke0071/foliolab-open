# Unabhängiger Belegreview: tatsächlicher 200%-Browserzoom

Prüfentscheidung: **PASS für den beschriebenen Chromium-Umfang. Es ist tatsächlicher Tab-/Seitenzoom des Browsers.** Präzise Umgebung: headless Chromium **141.0.7390.37**, Playwright **1.56.1**, Node-22-Workflow auf **Ubuntu 24.04 im GitHub-Actions-Runner**, temporäres persistentes Browserprofil, isolierte synthetische App auf `http://127.0.0.1:4175/`. Kein nativer OS-Desktop-, Android-, Safari- oder Produktionsbeleg.

Der Review prüft vorhandene Artefakte und den Testaufbau; er führte keine erneute App-/Zoommessung aus. Beobachtungsintervall im Originalreport: **28.11.2026, 23:51:17.732–23:51:25.765 Europe/Vienna** (22:51 UTC). Unabhängige Belegprüfung gegen 23:54 Europe/Vienna.

## Herkunft und Integrität

- [Runner 46198669868](https://github.com/joke0071/foliolab-open/actions/runs/46198669868), Job **141145598625**, abgeschlossen mit `success`; Lauf- und Jobstatus einschließlich Archivierungs-/Messschritten über GitHub gelesen.
- QA-Head **8b6850a809e99321364a938ad995b4ddb79dd3db**. [Workflow](https://github.com/joke0071/foliolab-open/blob/8b6850a809e99321364a938ad995b4ddb79dd3db/.github/workflows/sw370-zoom-qualification.yml) und [Prüfskript](https://github.com/joke0071/foliolab-open/blob/8b6850a809e99321364a938ad995b4ddb79dd3db/tests/browser-actual-zoom.mjs) am exakten Ref unabhängig gelesen. Lokale Quellkopien stimmen mit den Git-Blobs `f6f1a9c5e50b75c4440318e35223d517ad4e24e7` und `7a6b65ecac5321031a43018a9491121c2df1537c` überein.
- ZIP `sw370-actual-zoom.zip`: SHA256 **976e65b2cf7c574f35f7459310286045ef4a15e9ebcd6b910eb1c800828719ac**, CRC aller **28 Einträge** korrekt, keine absoluten oder parent-traversierenden Archivpfade. Enthält 20 Ansichts-Screenshots, einen Reflow-Screenshot, Report, Prüf-/Serverlogs und Herkunfts-/Assetmanifeste. Screenshots sind synthetische interne Evidenz.
- ZIP-report.json entspricht strukturell exakt der lokalen `actual-zoom-ci.json`.
- App wird aus `git archive d39a547acfce267db00c5afb8fd5b969c0023422` in ein getrenntes `application`-Verzeichnis exportiert und von dort unverändert bedient. Der Workflow erzwingt als QA-Delta ausschließlich Workflow und Testskript und prüft die Identität der benutzten Seedfixture. **Keine App-CSS-/JS-Korrektur durch den Zoomharness.**
- Alle vier manifestierten Assethashes wurden unabhängig mit den tatsächlichen Gitobjekten dieses Appcommits verglichen: HTML `b0e9af12…`, CSS `86a5a1a6…`, Appmodul `4047f0b9…`, SW370 `4841a291…`. Die ersten drei entsprechen den Finanzreviewbytes.

## Warum die Methode tatsächlichen Zoom belegt

Der temporäre Manifest-V3-Erweiterungsworker ruft **chrome.tabs.setZoom(tabId,2)** auf und liest den Faktor unabhängig mit **getZoom(tabId)** zurück. Die [offizielle Tabs-Dokumentation](https://developer.chrome.com/docs/extensions/reference/api/tabs#method-setZoom) beschreibt genau den Tabzoom und dessen Rücklesung; der [Playwright-Erweiterungsweg](https://playwright.dev/docs/chrome-extensions) dokumentiert persistenten Kontext und den `chromium`-Kanal für Headless-Erweiterungen. Beide Quellen wurden beim Review geöffnet.

Im Skript fehlen CSS-Fontverdopplung, CSS-zoom-Mutation, `deviceScaleFactor` und CDP-Seitenskalierung. Alle Messzeilen bestätigen zugleich `getZoom=2`, `devicePixelRatio=2`, `visualViewport.scale=1`, berechnetes Root-`zoom=1`. Der zusätzliche Kontrollfall hält das konfigurierte 1440×900-Fenster unverändert: `innerWidth` fällt von1440 auf720, `innerHeight` von900 auf450 und DPR steigt von1 auf2. Damit werden tatsächlicher Seitenzoom und responsive Neuberechnung beobachtet; es handelt sich nicht lediglich um vergrößerte Schrift oder ein gerastertes Screenshotbild.

## Genau nachgewiesener Umfang

- **20 eindeutige Fälle:** fünf Hauptreiter × finale CSS-`innerWidth` **320,390,768,1440** bei Zoomfaktor2. Jeweils `innerHeight=900`, keine horizontale Seitenüberbreite, `passed=true`, keine App-Pageerrors.
- Für diese Matrix wird der konfigurierte Render-Viewport vor Zoom bewusst auf das Doppelte gesetzt (640/780/1536/2880). Die Zahlen320/390/768/1440 bezeichnen die **tatsächlich verbleibenden CSS-Breiten bei200%**, nicht unveränderte Fensterbreiten vor Zoom. Das ist offenzulegen. Ein festes320px-Fenster→160CSSpx wurde hier nicht geprüft.
- Auf den zehn mobilen Fällen bleibt die Hauptnavigation nach Scrollen im sichtbaren Bereich. Gewinn-Einheitenwahl in der mobilen Übersicht, Verlauf-Einheitenwahl und Buchungs-Monatswahl werden tatsächlich bedient; Gesamtvermögensbeträge bleiben bei Einheitenwechsel gleich.
- Separater unveränderter **1440→720CSSpx-Reflow** ist für den Reiter **Verlauf** belegt, nicht für alle fünf Reiter bei nur450CSSpx Höhe.
- Nach jedem Matrixfall wird der vollständige kanonische IndexedDB-Record exakt mit dem Startstring verglichen; nach dem letzten Reflow erneut. Initial-/Finalrevision **2**, Initial-/Finalhash identisch: `14409f2b8e9d49f8b5240ec875a685a7441dd195c6f0fcd102be043c8895ce6a`.

## Abnahmegrenze

Die zuvor offene Aussage »tatsächlicher Browserzoom ist nicht bewiesen« darf für diesen exakt gebundenen **Headless-Chromium-200%-Umfang** durch den neuen erfolgreichen Nachweis ergänzt werden; frühere Fehlversuche bleiben erhalten. Dieser Beleg zertifiziert keine vollständige Tastatur-/Dialog-/Axe-Abnahme bei Zoom und keinen weiteren Browser. Er ersetzt weder Pflicht-CI des jeweils finalen Produktheads noch authentifizierte Livefunktion, physische Messung, Safari/VoiceOver oder den nativen ITP-Zeitfall. Eine spätere reine Testkorrektur bewahrt den Produktnachweis nur bei nachgewiesener Gleichheit der betroffenen Appbytes; keine pauschale Freigabe beliebiger Folgecommits.

Keine Folgepaket-Vollabnahme und keine Zählererhöhung durch diesen isolierten UI-Beleg.
