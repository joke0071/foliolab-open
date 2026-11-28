# CMC-Adapter · unabhängiges begrenztes Hilfsreview

29.11.2026, 00:14 Uhr Europe/Vienna. Gegenstand: ausschließlich `sentiment-preparation/`, kein Produktrelease, keine App-/Workeranbindung. Prüfer: an der Erstellung dieses vorbereiteten Adapters unbeteiligter Agent. Anschließende Korrektur im Vorbereitungscode durch denselben Agenten; deshalb keine Behauptung einer weiteren unabhängigen Nachprüfung der eigenen Korrektur. Keine Lizenz-/Fachfreigabe, keine tatsächlichen CMC-Requests, Konten oder Secrets.

## Entscheidendes Ergebnis

**Befund bestätigt und isoliert korrigiert:** `read()` las `now` vor dem asynchronen `verifyAuthorization`. Ein verzögerter Prüfer konnte einen inzwischen abgelaufenen Grant liefern; ein frischer Cachewert wurde trotzdem als `fresh` ausgegeben. Reproduktion vor Korrektur: Uhr START, validUntil START+10ms, Prüfer wartet auf Deferred-Promise, Uhr auf START+11ms, Promise freigeben. Tatsächliches Ergebnis: `fresh`, Wert 42. Scope: fehlerhafte Zeit-/Berechtigungsgrenze im unverbundenen Vorbereitungscode, keine beobachtete produktive Offenlegung.

Korrektur: Zeit nach Prüfer-/Cache-Await neu lesen; Ablauf vor Provideraufruf erneut prüfen; vor Cache-Schreiben Datenfristen erneut prüfen; vor jeder Wertausgabe Berechtigungsprüfer erneut aufrufen und danach aktuelle Zeit, Datenalter, Cachefrist sowie Freshness auswerten. Nach Ablauf oder Widerruf keine Wertausgabe. Ein während Infrastrukturverzögerung nicht mehr frischer Wert wird nicht als frisch ausgegeben; keine zusätzliche Abrufschleife.

Neue Regressionen: Deferred-Promise in initialem Prüfer, Cache-Read, Cache-Write und abschließendem Prüfer; alle laufen über Ablaufgrenze und müssen `disabled` ohne Wert liefern. Kontrollfälle widerrufen den Grant während Cache-Read bzw. überschreiten Freshness während finalem Prüfer (`disabled` bzw. `unavailable`). Vorhandene 15 Tests plus zwei neue Tests bestehen: **17/17, keine Fehler/Skips**, Linux Node v24.22.3. Details und erneuerte SHA-256-/Bytebelege in `sentiment-preparation/verification.json`, Testausgabe in `test-results.log`.

## Weitere gezielte Prüfung und Grenzen

- Key nur im festen serverseitigen Requestheader; Endpunkt fest, `redirect:'error'`. Die vorhandenen Negativtests prüfen feste URL, Redirectoption, Ausgabefelder und Secretfehlerunterdrückung. Kein tatsächlicher Redirect/Providerkontakt ausgeführt.
- Default deny und unvollständige/boolean-only Grants sperren vor Cache-/Key-/Netzzugriff. Synthetische Grants belegen ausschließlich Vertragsschema, keine echte Autorisierung oder Lizenz.
- Fehlerausgabe enthält feste Gründe und keine injizierten Secretfehler. Die Öffentlichkeit der Attribution hängt weiterhin am vertrauenswürdigen Originalprüfer; der Adapter ist kein Inhaltsscanner für dessen Ausgabe.
- Infrastrukturzeitlimits, zuverlässiger gemeinsamer Cache, verteilte Koordination sowie reale Zugangs-/Rechte-/Parserbelege bleiben Integrationsgates.
- Wichtige Grenze jetzt explizit in README: Ausgabesperre ist kein Beweis physischer Cachelöschung. Ein bereits laufendes asynchrones `cache.set` kann nach zwischenzeitlichem Ablauf/Widerruf fertig werden; der Adapter sperrt danach die Ausgabe. Der spätere Cachehost braucht eigene echte Löschfristen und gegebenenfalls atomaren Berechtigungs-/TTL-Abgleich. Diese Vorbereitung beansprucht dafür keinen Freigabenachweis.

Keine Produktdatei, SW-Nummer, laufende Produkt-CI oder Providerfreigabe geändert. Paket #405 und Gesamtstand 18/29 unverändert.
