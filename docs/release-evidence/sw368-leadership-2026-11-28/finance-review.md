# Unabhängiger Finanzreview PR #462 / SW368

Geprüfter Commit: `19f805443dfdaa96276be9bf8a28d8f3c3c89997` (Main, aus PR #462).
Review durch einen an dieser Implementierung unbeteiligten Agenten. Keine Produktdateien geändert. Ausschließlich synthetische Daten und entbehrliche Browserprofile.

## Ergebnis

Kein belegter Fehler in der geprüften Modified-Dietz-Integration. Der Nachweis ist ein technischer unabhängiger Prüfweg; er ersetzt keine externe Sicherheits- oder steuerfachliche Freigabe und keine authentifizierte Produktionsbeobachtung.

- `src/tab-summaries.js:6–30`: Gewinn ist Endwert minus Startwert minus belegte externe Nettobewegungen. Für jeden dargestellten Zeitpunkt wird eine kumulierte Modified-Dietz-Rendite vom gleichen Starttag berechnet. Die implementierte Gewichtung `net - sum(C_i * elapsed_i) / duration` entspricht `sum(C_i * remaining_i / duration)`. Flüsse am Starttag gehören zum Startwert, Flüsse am Endtag erhalten Gewicht null. Die Reihe ist keine TWR und nicht annualisiert.
- `src/tab-summaries.js:8–14` und `src/performance.js:75–89`: Teilportfolio, Modellverlauf, unzureichende Stichtage, fehlender Trackingbeginn, fehlende Cashflows, ungeklärte Verrechnung, nicht zugeordnete historische Käufe sowie Einlieferungen unterdrücken die Angabe. Eine nicht positive Kapitalbasis unterdrückt die Prozentzahl.
- `src/app.js:206–224,657–668`: Einheiten und Zusammenfassungsfilter ändern flüchtigen Ansichtsstatus. Das Gesamtvermögen verwendet weiter die EUR-Bewertung; die Einheitenwahl verändert ausschließlich Gewinn und Diagramm. `Modified Dietz` wird explizit angezeigt.
- `src/tab-summaries.js:33–43`: Interne Transfers werden nicht als externe Ein-/Auszahlungen summiert. Ein unbekannter Betrag erhält keine geschätzte Nullsumme.

## Ausgeführte Prüfungen

1. Vorhandene Tests: `node --test tests/tab-summaries.test.mjs tests/financial-precision.test.mjs tests/p0-performance-boundaries.test.mjs tests/capital-flows.test.mjs` — **17/17 bestanden**.
2. Unabhängiges Tagesgewichtungs-Orakel in `finance-oracle.mjs` — **45 Prüfaussagen bestanden**. Enthält keine Flüsse, Einzahlung, Auszahlung, mehrere Flüsse mit gemischten Vorzeichen, Start-/Endtag-Flüsse, unbekannte Beträge (`null`, `undefined`, Leerstring, Boolean, NaN), fehlenden Trackingbeginn, unvollständige Buchungskette, Teilportfolio/Modell, Nullkapital sowie Unverändertheit der Eingabe. Die erwarteten Werte werden aus verbleibenden Kalendertagen berechnet und nicht aus der Implementierungsformel kopiert.
3. Echter Chromium-Browser auf lokalem HTTP-Server, vier Viewports **320,390,768,1440**: synthetische EUR-Position 170, bestätigte Startbewertung 100, Einzahlung 50 in Periodenmitte, Endbewertung 170. Beobachtet: Gesamtvermögen stets **170 EUR**, Gewinn **20 EUR**, Prozentdarstellung **16 %**, Beschriftung **Modified Dietz**. Anschließend Navigation durch alle fünf Reiter und beide Einheitenwechsel. Vollständiger kanonischer IndexedDB-Datensatz (`raw`, `settings`, `revision` usw.) bleibt exakt gleich. Keine Browserfehler.

## Umgebung und Fehlversuche

Node v24.22.3, Linux, Playwright aus dem vorhandenen primären Runtimepaket, vorhandenes Chromium Headless Shell build 1194 mit explizitem executablePath. Zunächst verlangte das Runtimepaket einen nicht installierten Browserbuild 1234; dieser Lauf startete keinen Browser. Ein separat gestarteter temporärer HTTP-Server war beim nächsten Lauf nicht mehr erreichbar. Der erfolgreiche Wiederholungsversuch startete Server und Browser im selben Shellkontext und beendete den Server anschließend kontrolliert. Diese Umgebungsfehler liefern keinen Produktbefund.

## Grenzen / zusätzliche Abdeckung

Die zwei neuen dauerhaften Unit-Tests in `tests/tab-summaries.test.mjs` decken die neue Funktion nur schmal ab (ein positiver Mittelfluss und Summierung). Das unabhängige Orakel verbreitert die aktuelle Abnahme; bei weiteren Änderungen an Gewichtung oder Quellen sollten insbesondere gemischte Ein-/Auszahlungen und Endtag-Flüsse als dauerhafte Regressionen übernommen werden. Keine Änderung erforderlich, um den hier geprüften Stand freizugeben.

Keine physische Geräteprüfung, kein natives Safari, keine 200-Prozent-Zoomprüfung, kein Produktionslogin und kein Beweis zur historischen SW365→SW366-Aktualisierung durch diesen Review.

# Ergänzung: SW369 / Übersicht-Gewinnwahl

Separater unabhängiger Review des Produktpatches auf Basis `37f5821977c0f8a9a6b592c32d01f865fc4ace0f` in `sw369-candidate`. Geprüfter Produkt-Overlay-Tree: `ea6a519580ec7a382b0828ff2a300f8e4c104c6b` (Basis plus `index.html`, `src/app.js`, `styles.css`; mittels temporärem Gitindex ermittelt, Hauptindex unberührt). SHA256 des exakten binären Produktdiffs: `02f1d1fe063dc851aa2ded632aa1049c2765c81b7f8a2789bde27647943e9e71`. Der Service-Worker-Bump und parallel bearbeitete Testdateien sind nicht Teil dieses geprüften Produkt-Overlays.

Ergebnis: **PASS, kein belegter Fehler im geprüften Finanz-/Darstellungsvertrag**.

- `renderDashboardGain` verwendet die unveränderte `periodGain`-Funktion und exakt `overviewWealth.samples`, die auch an den Übersichts-Chart übergeben werden. Der Überblick berücksichtigt weiterhin den gesamten verfügbaren Zeitraum; ein eigenständiger Verlauf-Zeitraumfilter wird nicht auf die Übersicht übertragen.
- Der neue Clickhandler ändert ausschließlich `dashboardGainUnit` und rendert die Übersicht. Eine Ladefehlersituation lässt diesen Handler keine scheinbar verwertbare Gewinnzahl erzeugen. Der Unavailable-Zweig setzt Wert und Begründung explizit zurück.
- Die mobile Gewinnwahl wird nur in der aktiven Übersicht und unter 720 CSS-Pixeln sichtbar. Desktop behält den bestehenden Veränderungsblock; keine doppelte sichtbare Kennzahl.
- Echter Chromium-Test bei **320/390/768/1440 CSS-Pixeln**, jeweils mit vollständigem und fehlendem externen Cashflow: **8/8 Szenarien bestanden**. Vollständiger Fall: Gesamtvermögen bleibt 170 EUR, Gewinn 20 EUR oder 16 %, Methodentext Modified Dietz, Gewinn-seit-Text der Übersicht entspricht dem Verlauf im Gesamtzeitraum. Fehlender Original-Cashflow zur vorhandenen Einzahlung: beide Gewinnansichten zeigen `–` mit konkretem Grund `Externe Cashflows unvollständig`.
- Wechsel EUR→%→EUR, Verlauf EUR→%, sämtliche Hauptreiter und Größenwechsel erhalten den vollständigen kanonischen IndexedDB-Datensatz inklusive Finanzbytes, Einstellungen und Revision unverändert. Keine Browserfehler.
- Erneute Ausführung der vier bestehenden gezielten Finanztestdateien auf dem Kandidaten: **17/17 bestanden**; `node --check src/app.js` bestanden.

Reproduzierbares Browserexperiment: `finance-browser-sw369.mjs`; strukturiertes Ergebnis mit den SHA256-Hashes aller gelesenen Produktdateien vor und nach dem Versuch: `finance-browser-sw369.json`. Die Hashes stimmen überein. Dieser Review testet keine authentifizierte Produktionsorigin, physische Geräte oder nativen Safari-Zeitfälle. 200-Prozent-Zoom ist ebenfalls nicht Teil dieses Finanzreviews.
