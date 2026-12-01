# AP48.ON · Positions- und Konto-Onboarding

**Status: Geplant – Implementierung ausstehend.** Planungsfreigabe vom 1. Dezember 2026. Diese Änderung veröffentlicht ausschließlich den Arbeitsauftrag und die Bestandsprüfung. Produktcode, Cacheversion und bestehende Release-Abnahmen werden nicht geändert.

## 1. Einordnung und geprüfter Stand

Arbeitsbasis ist [Main `40eb88f0c9564e763a0a535e87df3bf98dc60c7d`](https://github.com/joke0071/foliolab-open/tree/40eb88f0c9564e763a0a535e87df3bf98dc60c7d), unverändert gegenüber dem Referenzstand des Auftrags. `sw.js` enthält `foliolab-open-v449`. [#506](https://github.com/joke0071/foliolab-open/pull/506) ist seit 1. Dezember, 20:26 MEZ, gemergt; #505, #504, #503 und #499–502 sind ebenfalls integriert. Die einzige offene PR [#427](https://github.com/joke0071/foliolab-open/pull/427) zielt auf einen separaten FLH04-Zweig und liefert dieses Onboarding nicht.

**Einreihung:** AP48.ON ist ein neues, begrenztes Unterpaket von AP48/Q03, keine zusätzliche AP50-Familie und keine Wiederöffnung des freigegebenen Kerns. Die Kennung war in den vorhandenen Dokumenten nicht belegt. Es folgt auf die integrierte Portfolioanalyse/Jahresauswertung und wird als nächstes geplantes UI-Paket vor bedingten Produktideen wie Benchmark, Presets und Score geführt. Diese Reihenfolge innerhalb der UI-Arbeit setzt keine unabhängigen fachlichen Pakete außer Kraft. Die bereits geplante Leerzustands-Textpflege bleibt eine Vorleistung; überschneidende Einstiegsvorgaben gehören ausschließlich AP48.ON.

| Paket / Stand | Beziehung und konkrete Konsequenz |
|---|---|
| AP04, AP05 / SW440 | Vorhandene Import-/Beleg- und FIFO-/Replay-Pfade weiterverwenden. Keine neue Import- oder Rechenstrecke. |
| AP06 / SW441, AP42 / U01–U05 | Direkte Buchungsaktionen, Revisionsschutz und vorhandene Rücknahmen erhalten. Allgemeines objektübergreifendes Undo bleibt AP42; dieses Paket verspricht kein neues Undo für komplette Kontoanlagen. |
| AP07 / SW443 | Fachliche Vorleistung: Eröffnung, Cutoff, UNKNOWN, Journalhistorie und Leerzustände. Bestehende Beweisfälle als Regression verwenden, keine neue Abnahme der gesamten AP07-Familie behaupten. |
| SW442 / #499, SW444–445 / #501–502, historische SW439–446-UI-Stände | Bestehende M3-Navigation, Header, responsive Aktionsleisten und Leerzustandsbedingungen erhalten. SW-Nummern sind Release-Referenzen, keine neuen Aufgaben-IDs. Maßgeblich sind die aktuellen Fundstellen, nicht ein Rückbau auf einen Zwischenstand. |
| SW447 / #504 | Dialograhmen, Fokus-Rückgabe, Scrollsperre, Verwerf- und Schreibschutz wiederverwenden. Kein zweites Dialogsystem. |
| AP43 / PA03 / E04.T, SW448–449 | Ertrags-/FIFO-Jahresauswertung dient als Gegenprobe für gleichbleibende Buchungen und Kostenbasis. X04 wird durch vereinfachte Eingaben nicht erfüllt. |
| AP44 | Scanner, Netzwerk-/Tokenidentität und vorhandene Wallet-Abdeckung weiterverwenden. Keine neuen Chains, Börsen-Syncs oder implizite Kaufhistorie. |
| AP45, AP47 | CAS, Wiederherstellung und Offline-Verhalten schützen. Kein neues Speicherformat, kein Gerätesync; externe Nachweise bleiben dort. |
| AP46 | Suchdaten, bestätigte Notierungen und FX-Grenzen wiederverwenden. Fehlende Suchabdeckung wird nicht durch dieses UI-Paket behoben; keine zusätzlichen bezahlten Dienste. |
| AP48 / Leerzustände | Textkorrekturen bleiben bestehen. Die Regel „+ Anbieter und + Konto unverändert“ wird ersetzt. Überlappende Button-Labels, Sichtbarkeit und Ziele werden einmal nach der Matrix unten umgesetzt; keine parallelen Abnahmen derselben Änderung. |
| AP48 / PA01–PA04, Q04 | Gelieferte Analysen bleiben erhalten; optionale Presets, Diagnoseexport, Planung und Score werden nicht hineingezogen. |
| AP49 / Q06 | Vorhandene Release-Prüfstrecke bei einer späteren Implementierung nutzen. Diese Dokumentationsänderung braucht keinen Produktrelease. |

## 2. Bestandsbefunde und technische Abhängigkeiten

Fundstellen beziehen sich auf den oben fixierten Commit; Links in dieser Datei folgen dem jeweils betrachteten Repository-Stand.

| Befund | Fundstelle | Folgerung für AP48.ON |
|---|---|---|
| Anbieter/Konto stehen vor Instrument und Bestand. Neue Konten sind bereits vorbelegt; nur ein explizit gespeichertes letztes Konto darf bestehende Anbieter vorauswählen. | [asset-wizard.js](../src/asset-wizard.js), `renderOne`, `open`, `defaultAcc` | Anordnung und Darstellung ändern; bestehende Entwurfs- und Auswahlregeln erhalten. Kontext als ausdrückliche Konto-ID übergeben, nicht aus Namen erraten. |
| Guthaben blendet bereits Suche/ISIN aus; bei neuen Giro-/Sparkonten gibt es einen Namen und eine sichtbare Währung. Krypto zeigt dagegen noch Börsennotierungsdetails. | `simpleCashSetup`, `renderOne`; [cash-account-ux.test.mjs](../tests/cash-account-ux.test.mjs) | Guthabenvereinfachung erweitern, nicht neu bauen; sachfremde Krypto-Felder entfernen. Konto und Guthabenposition bleiben getrennte interne Objekte. |
| Die lokale Suche filtert nach zuvor gewählter Art. Externe Ergebnisse erhalten aktuell `kind` aus der Formularauswahl; `securityType` des öffentlichen Diensts wird nicht als belastbare Klassifizierung verarbeitet. | `updateResults`, `externalSearch`; [public-instruments-client.js](../src/public-instruments-client.js), [security-discovery.js](../src/security-discovery.js) | Suche über Wertpapierarten braucht Ergebnisnormalisierung. Fehlende ISIN/Währung/Art nicht aus Ticker, Konto oder Namen bestätigen. Unklare Art explizit auswählen lassen. |
| Öffentlicher Suchdienst ist optional konfiguriert; Listing-Suche nutzt lokale Referenzen oder einen eigenen Alpha-Vantage-Zugang. | `queryPublicInstruments`, `discoverSecurityListings` | Offline-Manuelleingabe jederzeit anbieten. Keine universelle kostenlose API-Verfügbarkeit versprechen. Walletadressen nicht an Instrumentensuche weiterreichen. |
| Der Wertpapierkatalog speichert Referenzdaten in eigener IndexedDB; keine Bestände oder Journalereignisse. | [security-catalog.js](../src/security-catalog.js), `saveSecurityDirectory`; [instrument-catalog.js](../src/instrument-catalog.js) | UI nach `#moreSources` verschieben, Speicherformat und vorhandene Kataloge erhalten. Katalog- und Portfolio-Transaktion nicht vermischen. |
| Positionsanlage erstellt einen vollständigen Klonentwurf. Kauf → `buy`; Wertpapier/Krypto ohne Walletverknüpfung als Anfangsbestand → `deliver_in`; Guthaben → `deposit` mit Eröffnungsdaten oder bei vorhandener Quelle `transfer`. Nullbestand und verknüpfte Wallets haben eigene Pfade. | [asset-wizard-core.js](../src/asset-wizard-core.js), `buildAssetWizardDraft`; [transactions.js](../src/transactions.js) | Nicht jedes Anlegen als Kauf/Einzahlung behandeln. Unbekannte Basis erhalten. Nullbestand nicht als belegte Null-Kostenbasis deuten. Vorhandene Buchungsgrenzen nutzen. |
| Erstkontenanlage speichert heute den Anbieter und öffnet anschließend den Kontodialog. Abbruch im zweiten Schritt kann einen absichtlich zuvor gespeicherten Anbieter zurücklassen. | [app.js](../src/app.js), `openProvider`, `openAccount` (Zeilen 1678–1767) | Den neuen gemeinsamen Erstkontendialog erst als Ganzes speichern. Separates „+ Anbieter“ nach vorhandener Einrichtung bleibt eine eigenständige zulässige Aktion. |
| Portfolio wird als Ganzes mit erwarteter Revision innerhalb einer IndexedDB-`readwrite`-Transaktion gespeichert; Abschluss erst bei `oncomplete`. `save` lädt bei Fehler den gespeicherten Stand neu. | [atomic-storage.js](../src/atomic-storage.js), `commitPortfolioRecord`; [browser-portfolio-storage.js](../src/browser-portfolio-storage.js), `save`; `app.js:save` | Kein neues Speichersystem. Entwurf bis zum Commit getrennt halten; Quota-/CAS-/Anzeige-Fehler und Wiederholung unterscheiden. Allgemeine Speicherprüfung ersetzt nicht den späteren neuen UI-Integrationstest. |
| „+ Buchung“ öffnet bei fehlenden nicht-verknüpften Positionen direkt den Wizard. Das betrifft auch ein gefülltes Portfolio nur mit verknüpften Wallets. | `app.js:openBooking` (Zeilen 3001–3003) | Den notwendigen Positionsschritt erklären und die beabsichtigte Buchung erhalten. Kein Anfangsbestand plus zweite gleichartige Buchung. |
| Scanner existiert getrennt mit Identitäts-, Ergebnis- und Zielprüfung. Der sichtbare Header-Shortcut ist bei 0 Positionen versteckt; Ersatz liegt im Wizard unabhängig von dessen Art. | `app.js:openWalletImport`, `renderPositionHead`; `asset-wizard.js:wizardScanWallet` | Gemeinsamen Scanner aus Krypto und dem bestehenden Shortcut öffnen. Konto-/Providerkontext nur übernehmen, wenn kompatibel; niemals still ein neues Wallet unter einem geratenen Konto anlegen. |

## 3. Verbindlicher Zielvertrag

### Positionsarten und Eingaben

- **Wertpapiere · Guthaben · Krypto**, zusätzlich **Sonstiges**: eine kompakte Auswahl im vorhandenen Positionsdialog. Keine neue allgemeine Vorschaltseite „Suche / Import / Scan“. Generischer Einstieg darf wie bisher Wertpapiere anbieten; bekannte Konto-/Aktionskontexte dürfen passend vorbelegen. Ein Depot enthält mehrere Instrumentklassen, daher ETF/Aktie/Fonds nicht aus dem Kontotyp ableiten.
- **Wertpapiere:** Suche nach Name/ISIN/Ticker und jederzeit „Manuell erfassen“. Gewähltes Instrument als kompakte Zusammenfassung mit „Bearbeiten“. Belegte Art, Identität, Notierung und Kurswährung übernehmen; fehlende oder widersprüchliche Angaben gezielt öffnen. Fonds und bisher unterstützte sonstige Instrumente erreichbar lassen. Keine Pflicht-Börsennotierung für bloße Bestandserfassung erfinden; unbestätigte Kursversorgung bleibt erkennbar.
- **Guthaben:** Betrag, Währung, Stichtag, Bank/Konto; keine ISIN, Suche oder Stückzahl. Kontotyp und vorhandene Konditionen bei Bedarf. Festgeld-Auswahl muss Fälligkeit/Laufzeit sichtbar erreichbar machen, ohne eine neue Zinsprognose zu behaupten. Ein bestehender Kontostand darf nicht nochmals als Einzahlung angelegt werden. Eine ausdrücklich gewählte interne Quelle nutzt den vorhandenen Transferpfad; bei vorhandenen geeigneten Guthabenquellen die Herkunftsauswahl auffindbar zeigen. Bei nicht unterstützter Währungs-/Quellenkombination keine Ersatz-Einzahlung erzeugen.
- **Krypto:** Coin-Suche, „Manuell erfassen“ und klar getrennt „Wallet scannen“. Börsenkonto versus eigene Wallet bleibt eine bewusste Auswahl. Coin-ID beziehungsweise Netzwerk/Contract statt bloß gleichem Symbol zur Identität verwenden. Scan zeigt unterstütztes Netzwerk, öffentliche Adresse, auswählbare Ergebnisse und Ziel. Keine Annahme historischer Anschaffungskosten. Bestehende Hinweise zum öffentlichen Adressabruf und Schutz vor privaten Schlüsseln erhalten.
- **Sonstiges:** Bezeichnung, passende Mengen-/Wertangaben und vorhandene erweiterte Funktionen einschließlich wirtschaftlicher Zuordnung, Verbindlichkeit und Doppelzählungsschutz.

### Bestand, Verwahrort und Speicherung

- „Anfangsbestand erfassen“ und „Kauf erfassen“ ausdrücklich unterscheiden. Tatsächlicher Kaufpreis bleibt beim Kauf Pflicht, auch nach Suchtreffer. Unbekannter Einstand bleibt unbekannt; aktueller Kurs, historischer Eröffnungsmarktwert und Anschaffungskosten bleiben getrennt. Bestehende Auswahl der Eröffnungsgrenze und gegebenenfalls Uhrzeit erhalten. Heutiger Standardstichtag darf nicht nachträglich als historische Anschaffung gelten.
- Guthaben bleibt Konto plus Guthabenposition im Modell. Keine Migration nur zur Oberflächenvereinfachung. Zins-/Fälligkeitsänderungen erzeugen weder Buchung noch Bestand. Bei bereits vorhandener Position auf eine passende bestehende Buchungs-/Bestandsaktion führen; journalgeführte Mengen nicht direkt überschreiben.
- Instrument zuerst, Verwahrort darunter als **„Anbieter · Konto · Kontowährung — Bearbeiten“**. Bestehende Konten kombiniert auswählen; neue Anbieter/Konten inline entwerfen. Vor dem Speichern sichtbar nennen, welche Objekte neu entstehen. Kein unsichtbares Standarddepot. Exakte Konto-/Provider-IDs und vorhandenen Dublettenschutz weiterverwenden; ähnliche Namen nicht automatisch verschmelzen.
- Konto- und Kurswährung intern getrennt erhalten. Gleiche Werte dürfen kompakt mit klarer Bedeutung zusammengefasst werden. Abweichende/fehlende Werte und notwendiges FX ausdrücklich zeigen. EUR ist eine sichtbare Vorgabe, kein Beleg. Kein FX=1 oder historischer Kurs aus heutigen Daten als Ersatz.
- Anbieter, Konto und Position samt nötiger Buchung einmal gemeinsam speichern. Fehler, Abbruch, Tabkonflikt und Wiederholung hinterlassen keine unbeabsichtigten Teilobjekte. Während des Speicherns Mehrfachauslösung sperren; Erfolg erst nach dauerhaftem Commit. Nach erfolgreichem Commit mit Darstellungsfehler keine erneute Finanzmutation anbieten.
- Fehlende Pflichtangaben beim Speicherversuch konkret erklären, eingeklappte betroffene Felder öffnen und das erste ungültige Feld fokussieren. Kein unerklärlich deaktivierter Button nur wegen noch leerer Felder. „Position speichern“, „Konto speichern“ und „Buchung speichern“ müssen die tatsächlich abgeschlossene Aktion benennen; Erfolgstexte entsprechend angleichen.
- Bestehende Modal-/Verwerflogik und Fokus-Rückgabe verwenden. Kategorie-, Konto-, Such- und Quellenwechsel dürfen Eingaben nicht unbemerkt löschen. Bei Wechsel nach „Quellen“ Entwurf kontrolliert erhalten und Rückkehr ermöglichen oder vor Verwerfen ausdrücklich warnen; kein persistenter Entwurfsdienst notwendig.

### Gemeinsame Kontoanlage und Katalog

Bei **0 Anbietern** nur „+ Konto oder Depot einrichten“: ein gemeinsamer Dialog mit Anbieter-Autocomplete, Kontoart, vorgeschlagenem Namen und sichtbarer Währung. Keine Checkbox, um den bereits beauftragten Kontoschritt erst einzuschalten. Anbieter erst gemeinsam mit Konto speichern. Bei **mindestens einem Anbieter** „+ Konto“ primär, „+ Anbieter“ sekundär; auch im Kontodialog neuen Anbieter inline ergänzen können. Typvorschläge aus `onboarding-suggestions.js` verwenden, frei editierbar und ohne Onlineabfrage.

**Mehr → Quellen existiert bereits** (`#moreSources`, `dataSourcesPanel`, `section-views.js`). Dort eigener kompakter Abschnitt „Wertpapierkatalog“ mit Aktion „Katalog importieren (CSV/TXT)“, Quelle, Stand und bestehenden Prüfungen. Katalogdaten bleiben getrennt von Buchungs-CSV, historischen Kurs-CSV und Backup. Im Positionsformular nur „Wertpapierkatalog verwalten“ bei leerer/erfolgloser Suche. Keine neue Hauptnavigation und keine unverlangte Erweiterung der Lösch-/Updatefunktionen.

## 4. Button- und Einstiegsmatrix

Primär/sekundär bezeichnen vorhandene Theme-Varianten, keine festen Farben. Ein Plus als SVG wird nicht zusätzlich als Textzeichen verdoppelt. Zugänglicher Name und Tooltip enthalten die vollständige Aktion. Kein zusätzlicher globaler Plus-Button.

| Ansicht / Zustand | Ist auf 40eb88f0 | Geplanter Text / Gewichtung / Platzierung | Ziel und Vorbelegung | Fundstelle |
|---|---|---|---|---|
| Übersicht ohne Positionen und Buchungen, ggf. bereits Konten | Willkommen mit „+ Erste Anlage“ | „+ Erste Position“, primär an gleicher Stelle | „Position hinzufügen“; vorhandene Konten zur Auswahl, expliziter gültiger Kontext sichtbar | `index.html:#dashboardAddAsset`, `app.js:renderDashboard` |
| Übersicht mit Portfoliodaten | Schnellaktionen „+ Anlage“ | „+ Position“, primär an gleicher Stelle | Gleicher Positionsdialog; keine neue Kontozuordnung aus einem bloßen Dashboard-Filter | dieselben Fundstellen |
| Übersicht leer/gefüllt | „CSV importieren“, tonal | Text/Platzierung und sekundäre Gewichtung erhalten | Bestehender Buchungs-/Bestandsimport, kein Katalogimport | `data-action=start-csv-import` |
| Positionen vollständig leer | „+ Anlage“ wird in Startkarte verschoben | „+ Position“, primär in Startkarte; kein zusätzlicher identischer CTA im Header | „Position hinzufügen“ mit drei Kategorien und Sonstiges | `#addWizard`, `renderPositionHead`, `renderPositions` |
| Positionen gefüllt | „+ Anlage“ in Aktionsleiste | „+ Position“, primär an bestehender Stelle | Gleicher Dialog; nur explizit gespeichertes/gewähltes Konto vorbelegen | dieselben Fundstellen |
| Positionen gefüllt, Filter ohne Treffer | Leere Trefferliste, Aktionsleiste bleibt | „+ Position“ bleibt; keine „erste Position“-Karte erzeugen | Generischer Einstieg, sofern Filter keinen eindeutigen Kontokontext vorgibt | `renderPositions` |
| Konto-/Depotansicht über „Positionen →“, auch Konto ohne Positionen | `view-account` setzt Kontofilter; Wizard erhält heute keine Konto-ID | Vorhandenes „+ Position“ wiederverwenden, keine Zusatzaktion pro Kontokarte | Konto-ID und Anbieter sichtbar übernehmen; bei Guthaben ohne Bestand Kategorie Guthaben, bei Wallet/Exchange Krypto; keine Bestandsdublette | `handleActions:view-account`, `#addWizard`, `assetWizard.open` |
| Einzelpositionsdetail | Bearbeiten und bestehende Buchungs-/Detailaktionen | Vorhandene Fachaktionen erhalten; keinen allgemeinen Hinzufügen-Button ergänzen | Bearbeitung bleibt „Position bearbeiten“; vorhandene Position für Buchung verwenden | `openPosition`, `position-detail-ui.js` |
| Positions-Aktionsleiste bei vorhandenem Bestand | „Wallet“, Titel „Wallet hinzufügen“ | „Wallet scannen“, sekundär an bestehender Stelle | Scanner mit Titel „Wallet scannen“; kompatiblen expliziten Kontokontext übernehmen, sonst auswählen | `#addWallet`, `openWalletImport` |
| Positionsformular, Kategorie Krypto, leer oder gefüllt | Scan am Ende nur bei 0 Positionen, unabhängig von Art | „Wallet scannen“, sekundär direkt beim Krypto-Einstieg | Derselbe Scanner, keine automatische Coin-Suche über eine Adresse; Entwurfswechsel absichern | `wizardScanWallet` |
| Wertpapier-/Krypto-Auswahl | Manuelle Felder immer sichtbar | „Manuell erfassen“, gut erreichbare Textaktion neben/unter Suche; „Bearbeiten“ an Trefferzusammenfassung | Typabhängige Stammdaten; fehlende Pflichtdaten automatisch offen | `renderOne`, `wizardMatches` |
| Buchungen leer/gefüllt, einschließlich Filter ohne Treffer | CSV sekundär, Buchung primär | „CSV importieren“ primär; „+ Buchung“ sekundär in derselben Aktionsgruppe; Kurztext CSV nur mit vollständigem zugänglichem Namen | Bestehender CSV-Dialog beziehungsweise „Buchung hinzufügen“; Filterleere erzeugt kein neues Onboarding | `#openCSVImport`, `#addBooking`, `renderBookings` |
| „+ Buchung“, keine buchbare Position, auch nur verknüpfte Wallets | Unerklärter Wechsel zu Positionsdialog | Button bleibt „+ Buchung“; notwendiger Positionsschritt im Dialog sichtbar erklären | „Position für Buchung hinzufügen“ im bestehenden Ablauf; Buchungsabsicht/Typ erhalten. Genau eine beabsichtigte Buchung, kein zusätzlicher Anfangsbestand. Abbruch speichert nichts | `openBooking`, `buildAssetWizardDraft` |
| Verlauf ohne Daten | Eigener „CSV importieren“-Button in Startkarte | Entfernen, kein Ersatz-CTA | Reine Auswertung; vorhandene Navigation zu Positionen/Buchungen genügt | `renderHistory` |
| Verlauf mit Daten oder leerem Zeitraum | Auswertung/Zeitraumwahl | Keine neuen Erfassungsbuttons; Hinweise auf Datenlücken erhalten | Bestehende Auswertung | `renderHistory` |
| Mehr → Konten, 0 Anbieter | „+ Anbieter“ und „+ Konto“, Konto führt über Anbieter-Modal | Nur „+ Konto oder Depot einrichten“, primär in Startkarte | „Konto oder Depot einrichten“, kombinierter Entwurf; Typ/Name/Währung sichtbar vorgeschlagen | `#accountActions`, `renderSettings`, `openAccount` |
| Mehr → Konten, Anbieter vorhanden, aber 0 Konten | Beide Aktionen | „+ Konto“ primär, „+ Anbieter“ sekundär in vorhandener Aktionsgruppe | „Konto hinzufügen“; genau ein Anbieter oder ausdrücklich gewählter Kontext vorgewählt, sonst Auswahl | `#addAccount`, `#addProvider`, `openAccount` |
| Mehr → Konten, Konten vorhanden, mit/ohne Positionen | Beide Aktionen und Kontobearbeitung | Dieselbe Gewichtung; Bearbeiten erhalten | Bestehenden Anbieter wählen oder inline neu; kein automatischer Guthabenbestand allein durch Kontoanlage | dieselben Fundstellen |
| Separates „+ Anbieter“ bei ≥1 Anbieter | „Anbieter hinzufügen“ | Text und eigener Dialog bleiben; sekundäre Aktion | Absichtliche reine Anbieteranlage bleibt erlaubt, ohne automatisch erzeugtes Konto | `openProvider` |
| Mehr → Quellen, ohne/mit Katalog | Kein eigener Katalogbereich | „Katalog importieren (CSV/TXT)“ im Abschnitt „Wertpapierkatalog“, lokale Abschnittsaktion | Bestehender Dateiparser/-picker; nur Suchdaten, keine Position/Kontovorbelegung | `#moreSources`, `security-catalog.js` |
| Wertpapiersuche ohne Treffer/Katalog | Ausklappbarer vollständiger Import im Wizard | Nur „Wertpapierkatalog verwalten“, dezenter Link | Mehr → Quellen → Wertpapierkatalog; Entwurf/Rückkehr schützen | `wizardCatalogTools`, `section-views.js` |

Die Startkarten von Übersicht, Positionen und Konten haben unterschiedliche Voraussetzungen: Übersicht verwendet Positionen **oder Buchungen**, Positionen die Gesamtzahl der Positionen, Konten die Anbieterzahl. Diese Unterschiede bleiben fachlich erhalten. Filter, Archive, fehlende Bewertungen und reine Nullbestände sind keine Einladung, vorhandene Objekte nochmals anzulegen.

## 5. Teilaufgaben und Reihenfolge

Alle folgenden Aufgaben sind **offen**. Die Analyse dieser Datei ist keine Implementierungsabnahme.

| ID | Aufgabe | Ergebnis / Abnahmekriterium |
|---|---|---|
| AP48.ON.1 | Aktuellen Stand bei Implementierungsbeginn erneut abgleichen; gemeinsame Einstiegskontexte und Matrix verdrahten | Jede vorhandene Hinzufügen-Aktion genau einem Ablauf zugeordnet; Konto-/Provider-ID, Positionsart und Buchungsabsicht ausdrücklich übergeben. Neue/nebenläufige PRs berücksichtigt. |
| AP48.ON.2 | Gemeinsamen Anbieter-/Kontoentwurf und atomaren Abschluss verwenden | 0 Anbieter, Anbieter ohne Konto und Konto ohne Position funktionieren ohne Modal-Kette. Abbruch/Validierung/Quota/CAS ohne Teilobjekte; reine Anbieteraktion bleibt absichtlich separat. |
| AP48.ON.3 | Positionsarten, kompakte Verwahrortauswahl und kontextabhängige Felder | Guthaben ohne Wertpapierfelder, Krypto ohne ISIN/Notierungsdetails. Keine ausgeblendeten unerfüllbaren Pflichtfelder. Vorbelegungen sichtbar und bearbeitbar. |
| AP48.ON.4 | Suche vor manuellen Stammdaten, Trefferzusammenfassung und gezielte Ergänzung | Art/Identität/Notierung/Währung nur aus belastbaren Feldern; unbekannt bleibt sichtbar. Offline, keine Treffer, 429/Fehler und verspätete Antwort nach Kategorie-/Querywechsel funktionieren ohne Datenüberschreibung. |
| AP48.ON.5 | Buchungs- und Krypto-Einstiege konsolidieren | Scanner bei leerem/gefülltem Portfolio erreichbar, ohne neue Netzwerkabdeckung. Buchung ohne bestehende buchbare Position bewahrt Absicht und erzeugt keine doppelte Eröffnung/Kaufbuchung. |
| AP48.ON.6 | Katalogoberfläche nach Quellen verlagern | Vorhandene Kataloge bleiben nutzbar; Import schreibt keine Finanzdaten. Entwurfswechsel/Fokus-Rückkehr geschützt; Katalog, Kurs-CSV, Buchungs-CSV und Backup unterscheidbar. |
| AP48.ON.7 | Labels, Titel, zugängliche Namen und Aktionsgewichtung nach Matrix vereinheitlichen | „Position(en)“ im betroffenen Erfassungsumfang; keine globale Ersetzung von „Anlageklasse“ oder historischen Dokumenten. Bestehende M3-Varianten verwenden. Alte Leerzustandsaufgabe nur einmal abnehmen. |
| AP48.ON.8 | Neue Abläufe am gemeinsamen Implementierungsstand abnehmen | Fach-/Speicher-/Browserfälle unten grün; bestehende Pflichtstrecke erhalten. Produktrelease und zugehörigen Auslieferungsnachweis erst nach Implementierung separat dokumentieren. |

Reihenfolge: ON.1 → ON.2/ON.3 → ON.4/ON.5/ON.6 → ON.7 → ON.8. Die vorhandene Leerzustands-Textpflege kann vorgezogen werden, sofern sie keine von ON.1/ON.2 abhängige Kontoaktion vorwegnimmt. Zusätzliche Wizard-Seiten sind kein eigener Liefergegenstand; zuerst mit einem kompakten Formular arbeiten und nur bei nachgewiesenem Bedarf aufteilen.

## 6. Geplante Akzeptanzfälle

- [ ] Leeres Portfolio, Anbieter ohne Konto, Konto ohne Positionen, mehrere Konten, reine Guthaben, nur verknüpfte Wallets und gefilterte leere Ansicht öffnen jeweils den richtigen Einstieg. Generische Aufrufe wählen nicht den ersten beliebigen Anbieter. Expliziter Depotkontext bleibt erhalten.
- [ ] Anfangsbestand mit unbekannter Basis bleibt UNKNOWN. Kauf erzeugt den vorhandenen korrekten Journal-/FIFO-Effekt einschließlich Gebühren; ein Suchtreffer ersetzt keinen Kaufpreis. AP07-Eröffnungsgrenze und die SW449-Jahresüberleitung liefern am gleichen Fixture unveränderte Ergebnisse.
- [ ] Guthaben: EUR, Fremdwährung mit/ohne belegtes FX, Nullbestand, vorhandenes Guthaben und interner Transfer. Ein EUR-Transfer von 25 aus vorhandenem Guthaben 100 ergibt 75 + 25 und keinen zusätzlichen Außenfluss. Konditionen verändern keine Finanzdaten.
- [ ] Gleiche Position im gleichen Konto wird nicht doppelt angelegt. Gleiches Instrument in zwei Depots bleibt möglich. Ähnliche Anbieter-/Kontonamen und gleiche Coin-Symbole führen nicht zu stiller Zusammenführung.
- [ ] Suche: vollständiger Treffer, fehlende Währung/ISIN/Art, widersprüchliche Notierung, manuelle Eingabe, Offline, Suchausfall und verspätete Antwort. Nur belegte Daten übernehmen; vorhandene Eingaben nicht unbemerkt verwerfen.
- [ ] Scanner und manuelle Kryptoanlage bleiben getrennt; Netzwerk/Adresse/Ziel prüfen. Keine unterstellten Anschaffungen. Bestehende Wallet-Dubletten-/Token-/DeFi-Prüfungen weiter wirksam.
- [ ] Katalogimport in Quellen überlebt Reload und steht in der Positionssuche bereit. Portfolio-Revision, Positionen und Journal bleiben unverändert. Wechsel aus einem begonnenen Entwurf verliert keine Eingaben ohne Verwerfentscheidung.
- [ ] Abbruch vor Speicherung, Validierungsfehler, Quota-Fehler, Tabkonflikt, Doppelklick und Wiederholung nach gespeichertem Stand: keine unbeabsichtigten Anbieter/Konten, keine Doppelbuchung. Nach fehlgeschlagener Persistenz stimmt sichtbares Modell mit dauerhaftem Stand überein.
- [ ] 320 px und Desktop, 200 % Zoom, Tastatur, sichtbarer Fokus, zugängliche Namen und Fehlermeldungen; relevante ausgeklappte Pflichtfelder erreichbar. Nach Modalwechsel/Schließen Fokus sinnvoll zurück. Bestehende Headergeometrie und gefüllte Ansichten außerhalb des expliziten Onboarding-Umfangs unverändert.
- [ ] Normaler Offline-Neustart und Backup/Restore des erzeugten Portfolios erhalten IDs, exakte Mengen, Buchungen und offene Werte. Bestehende Pflicht-CI am gemeinsamen Implementierungsstand; kein Live-/Gerätenachweis aus lokalen synthetischen Tests ableiten.

## 7. Tatsächlich ausgeführte Bestandsprüfung

**Ergebnis: 52/52 Node-Tests und 5/5 Chromium-Prüfskripte bestanden.** Ausgeführt am 1. Dezember 2026 auf unverändertem `40eb88f0`, Node 24.22.3, Playwright 1.56.1, Chromium Headless Shell 1194; Axe 4.10.3 im Guthaben-UI-Lauf. Die Browser-/Axe-Versionen entsprechen den im Repository installierten CI-Vorgaben; die lokale Node-Version unterscheidet sich von CI-Node 22. Kein Main-/Release-CI-Lauf, kein Firefox-/WebKit- oder physischer Gerätenachweis.

| Prüfung | Tatsächlich belegter Umfang | Ergebnis |
|---|---|---|
| 10 Node-Testdateien, 52 Einzeltests | Wizard-Entwurf, Anfangsbestand/Kauf/Dubletten, Guthaben und explizites FX, Offline-Anbietervorschläge, Kataloge und Suchdaten, AP07-Journalhistorie, SW449-Jahresüberleitung | 52 bestanden, 0 fehlgeschlagen/übersprungen |
| `browser-atomic-storage.mjs` | Zwei konkurrierende Writes: genau einer erfolgreich; veraltete Revision abgelehnt; ungültige Daten und simuliertes Quota-Problem verändern den gespeicherten Stand nicht; Tombstone und Migration | PASS |
| `browser-asset-wizard.mjs` | Bestehender Einseiten-Wizard, Anbieter/Konto mit Position, unbekannte Eröffnungsbasis, echte Kaufbuchung und exakte Kostenbasis, optionale Angaben, sieben Breiten 320–1440 px | PASS; vorhandene Legacy-Fixture, kein Ersatz für neue IndexedDB-Onboarding-Abnahme |
| `browser-security-catalog.mjs` | 6.001 synthetische Xetra-Zeilen und Nasdaq-TXT, fehlende Kurswährung bleibt leer, Persistenz/Reload, keine erzeugten Positionen, sieben Breiten | PASS; vorhandene Legacy-Portfolio-Fixture und echte Katalog-IndexedDB |
| `browser-ap07-entry-states.mjs` mit `AP07_WIDTHS=320,390,1280` | Bestehende leere/gefüllte Haupttabs, Headergeometrie, Startkarten, Wallet-Einstieg, Filter und Altlink | PASS an allen drei Breiten; bestätigt bewusst die bisherigen Texte |
| `browser-cash-account-ux.mjs` | Frische IndexedDB, getrennte Konto-/Guthabenobjekte und exakte Beträge, nur Konditionen ändern, 0/1/2 Konten, lesende Revision, Fokus, sieben Breiten 320–1440 px, Axe, Backup und Wiederherstellung in frischem Browserkontext | PASS |

Reproduktion im Checkout des genannten Commits, nach Installation von `playwright@1.56.1` und `axe-core@4.10.3` und lokalem Server auf Port 4173:

```sh
node --test tests/asset-wizard-core.test.mjs tests/account-opening.test.mjs tests/onboarding-suggestions.test.mjs tests/cash-account-ux.test.mjs tests/security-catalog.test.mjs tests/instrument-catalog.test.mjs tests/public-instruments-client.test.mjs tests/universal-security-discovery.test.mjs tests/ap07-journal-history.test.mjs tests/annual-attribution.test.mjs
node tests/browser-atomic-storage.mjs
node tests/browser-asset-wizard.mjs
node tests/browser-security-catalog.mjs
AP07_WIDTHS=320,390,1280 node tests/browser-ap07-entry-states.mjs
node tests/browser-cash-account-ux.mjs
```

Die Läufe nutzten synthetische Daten und isolierte Browserkontexte, keine persönlichen Portfolios oder Produktiv-Schreibzugriffe. Vorläufe scheiterten vor der Fachprüfung an nicht vorhandenen Browserdateien beziehungsweise einem nicht erreichbaren lokalen Server. Mit der Repository-Playwright-Version, vorhandenem Headless-Browser und Server im selben Prozesskontext liefen alle fünf Skripte vollständig durch. Produkt- und Testdateien wurden dafür nicht geändert. Die Ergebnisse qualifizieren die wiederzuverwendenden Pfade, nicht die noch ungebaute neue Oberfläche. 200-%-Zoom, neue Dialogübergänge und neue Entwurfs-/Fehlerfälle bleiben explizite spätere Akzeptanztests.

## 8. Konkrete Roadmap-Ersetzungen und Grenzen

1. AP48/Q03 um AP48.ON als nächstes geplantes UI-Unterpaket ergänzen und diese Datei verlinken; keine neue konkurrierende Aufgabenfamilie.
2. In „AP48 · Einheitliche Leerzustände und Aktionsgewichtung“ die Konten-Button-Zeile ersetzen: 0 Anbieter → gemeinsame Einrichtung; ≥1 Anbieter → Konto primär, Anbieter sekundär.
3. Die bisherigen Textvorgaben erhalten. Für überlappende Einstiegstitel/-labels gilt die Matrix dieser Datei. „Gefüllte Ansichten unverändert“ bleibt für die reine Textpflege bestehen; die hier ausdrücklich genannten gefüllten Erfassungseinstiege sind deren begrenzte Erweiterung.
4. Die bisherige Beschränkung auf unveränderte IDs/Event-Anbindungen/CSS-Zuordnung bleibt für die reine Leerzustandskorrektur gültig. AP48.ON darf notwendige Kontextübergaben, Markup und Event-Anbindungen planen, verwendet aber bestehende Fachaktionen und M3-Komponenten. Keine allgemeine Neugestaltung.
5. Den konsolidierten Arbeitsplan um genau eine Zeile AP48.ON ergänzen und die Leerzustandszeile auf verbleibende Texte begrenzen. Historische Abnahmen und Zähler nicht erhöhen.

**Offene Punkte:** Ob eine zusätzliche Formularseite tatsächlich nötig ist, bleibt eine anhand der kompakten Umsetzung zu begründende Layoutentscheidung. Die genannten Finanz-/Speicher-/Identitätsgrenzen sind dagegen verbindlich und keine optionalen Produktentscheidungen. Neue Suchanbieter, Börsen-APIs, Importformate, Chains, ein universelles Undo und Änderungen an Eröffnungs-/Renditemethoden sind außerhalb dieses Pakets.
