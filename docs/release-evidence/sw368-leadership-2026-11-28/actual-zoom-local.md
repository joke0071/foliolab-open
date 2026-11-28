# Tatsächlicher Browserzoom: begrenzter Fähigkeitstest

Datum: 28.11.2026 Europe/Vienna. Tatsächlicher Versuch laut JS-Zeitstempeln 22:45:27.663–22:45:27.799 UTC (23:45:27 Europe/Vienna). Kein behaupteter 200%-Browserzoomnachweis.

Prüfziel: SW370 Kandidat auf dem vom Hauptagenten benannten Commit `d39a547acfce267db00c5afb8fd5b969c0023422`. Sämtliche Produkt-/Testdateien unverändert belassen. Isoliertes temporäres Chromium-Profil, selbst erstellte minimale lokale Testextension, ausschließlich synthetische FolioLab-Daten. Keine Benutzerprofile, keine Konten oder Berechtigungsänderung an Produkt-/Projektdaten.

## Entscheidender Versuch

Aktuelle Primärdokumentation geprüft:
- https://playwright.dev/docs/chrome-extensions beschreibt Chromium im persistentContext und das für headless Extensions erforderliche `channel:chromium`.
- https://developer.chrome.com/docs/extensions/reference/api/tabs#method-setZoom beschreibt Änderung des echten Tabzoomfaktors.
- https://developer.chrome.com/docs/extensions/reference/api/tabs#method-getZoom beschreibt unabhängigen Readback des aktuellen Tabzoomfaktors.

Die vorhandene Headless-Shell wurde nicht als vollständiges Chromium behandelt. Stattdessen installierte die offizielle gebündelte Playwright1.56.1-CLI die passende vollständige Chromium141.0.7390.37-Distribution build1194. Der erste offizielle CDN-Abruf lieferte403; der im Installer vorgesehene offizielle Microsoft-Mirror lieferte173.9MiB erfolgreich. Keine Kosten, Konten, Verträge oder Billing aktiviert.

Der anschließende erste vollständige Chromiumstart scheiterte bereits vor Extensioninitialisierung und Appnavigation: `process_singleton_posix.cc:292` meldet `socket() failed: Operation not permitted (1)`; Browserprozess endetSIGABRT. Damit fehlen Browserinstanz, `setZoom`, `getZoom`, Layout- und Datenprüfungen vollständig. Die Kommandoausführung erlaubt in diesem Kontext keine hierfür benötigten Unix-Domain-Sockets. Es wurde keine Sandboxschutzregel geändert, keine Eskalation angefordert und kein Browser gepatcht.

## Entscheidung und Wiederaufnahme

Status BLOCKED_BEFORE_BROWSER_START. Konkreter fehlender Eingang: Ausführungsumgebung, in der ein reguläres volles Chromium für sein entbehrliches Profil den ProcessSingleton-Unix-Socket erstellen darf. Der vorhandene Linux-WebKit-/Headless-Shell- oder Fontsimulationslauf ersetzt diesen Eingang nicht. Keine weiteren Download- oder identischen Startschleifen.

Vorbereitet ist der ausführbare Prüfweg `actual-zoom.mjs` samt `zoom-extension/manifest.json` und `background.js`. Er verwendet ausschließlich die offizielle `chrome.tabs.setZoom(tabId,2)` und den separaten Readback `chrome.tabs.getZoom`. Zusätzlich muss DPR von1 auf2 wechseln, bei unverändertem render viewport die innere CSS-Breite halbiert werden, `visualViewport.scale` und CSS-`zoom` bleiben1. Es werden keine DPR-, CSS-font-size-, CSS-zoom- oder CDP-PageScale-Overrides eingesetzt.

Nach gelungenem Fähigkeitstest sind echte innere CSS-Breiten320/390/768/1440 bei Zoom2 vorgesehen (Renderflächen640/780/1536/2880). Alle fünf Reiter erhalten Layout-/Scroll-/Navigationsprüfung und einen Zoomreadback2; ein zusätzlicher Desktop-Reflowfall1440@100→720@200 ist vorgesehen. Der vollständige kanonische IndexedDB-Record einschließlich Revision muss unverändert bleiben. Keine dieser Appprüfungen wurde im gescheiterten Startversuch erreicht.

Maschinenlesbarer Befund: `actual-zoom/report.json`. Rohlog: `actual-zoom.log`. Ursprünglicher Fehlversuch bleibt erhalten. Keine Folgepaketabnahme oder Zähleränderung durch diesen Versuch.
