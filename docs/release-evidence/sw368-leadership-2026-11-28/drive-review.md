# FLH04 · Unabhängiges Agenten-Hilfsreview am 28.11.2026

Prüfgegenstand: PR #427, Head `84ef0b3746d48f24a7b130ecce80c6409f579463`, Tree `638ec5dc0f4977c8fc4ac08c923c669b8819dfa2`. Reviewrolle: an Entwurf/Implementierung dieses Kandidaten unbeteiligter Agent. **Keine externe Kryptografie-/Fachfreigabe.** Produktcode, Enrollment und Remote-Write wurden nicht geändert oder aktiviert. Prüfzeit: 28.11.2026, 23:31 Uhr, Europe/Vienna.

## Entscheidung

Das Ablaufmodell unterstützt vollständige strukturelle Kettenprüfung in begrenzten Segmenten. 18/18 bestehende Modelltests und 78/78 gezielte Enrollment-/Outbox-/Verifier-Tests bestanden auf dem exakten Head unter Linux/Node v24.22.3. Das ist ein nachvollziehbarer Hilfsbefund für den unveränderten Reviewkandidaten. Es erfüllt weder das externe Reviewgate noch Kryptografie-, aktuelle Autoritäts-, OAuth- oder native Mehrgerätekriterien. **FLH04 bleibt offen.**

GitHub-Abgleich in dieser Sitzung: PR offen, Draft, Head unverändert; eingereichte Reviews `[]`. Die drei gegenüber Basis `f2532984e1ff5e9e310077d6ab8674b3af8f7f84` geänderten Dateien sind Fortsetzungsvertrag, synthetisches Modell und dessen Tests (451 zusätzliche Zeilen), kein Produktionsadapter.

## Bedrohungsmodell und Invarianten

Vertrauenswürdiger App-Realm, Host, Plattform-WebCrypto und kanonischer lokaler Store werden vorausgesetzt. Remote-Speicher darf Zustände verbergen, wiederholen, vertauschen oder widersprüchliche Zweige liefern. Ein Passwort-/Epochensekretinhaber darf lesen, aber keine Writer-/Administratorrechte erhalten. Ausgeschiedene Writer können ältere gültige Frames besitzen. Unterbrechung, Antwortverlust, konkurrierende Tabs, Keyslottausch und Restore dürfen keinen Autoritätswechsel auslösen. Same-Realm-Kompromittierung und vollständiger Geräteklon liegen ausdrücklich außerhalb des Schutzversprechens.

| Prüffeld | Erforderliche Invariante | Befund / verbleibender Nachweis |
| --- | --- | --- |
| Autoritätskette | Gepinnter Root; jede exakte Kante bis Ziel-StateId; Rollen über alle Segmente getrennt | Modell bindet Root/Portfolio/Ziel, Version+1, exakten Vorgänger und historische A-/W-Schlüsselrollen. Echte TBS-/SPKI-/Signatur-, Transition-, Epochen-, Member-/Geräte-ID-Prüfung ist ausdrücklich nicht implementiert. Rotation benötigt beide Signaturen über denselben TBS. |
| Replay / Rollback / Fork | Floors sind StateIds, kein bloßer Höchstzähler; bekannte Geschwister blockieren; historische Kette schafft keine aktuelle Autorität | Floor-Abweichungen werden beidseits Segmentgrenze abgewiesen. Ein bekannter Geschwisterzweig außerhalb der gelieferten linearen Kette ist nicht modelliert (R1). Verborgene neuere Widerrufe benötigen weiterhin unabhängige aktuelle Autoritätsbestätigung. |
| Unterbrechung | Flüchtiger Fortschritt; Prozessende startet Genesis; späte Async-Ergebnisse dürfen keine neue Operation beeinflussen | Reentranz/Abbruch innerhalb synchroner Fixture-Verifikation getestet. Echte asynchrone Unterbrechung ist nicht modelliert (R2). Native Reload-/Profil-/Prozessfälle bleiben eigene Pflichtbelege. |
| Verschlüsselung | E32 vor Überschreiben authentisiert umhüllen; A/W getrennt; Passwort/KEK nicht persistieren; exakte AAD/Grant-/Statebindung | Geschlossener Suite-/Byteentwurf vorhanden. PBKDF2-Parameter, Einmal-KEK/IV-/Klonannahmen, E-Commitment und Komposition sind ungeprüfte Kandidaten. Dummyvektoren enthalten keine gültigen Signaturen/AEAD; keine Kryptoabnahme. |
| Tokenbehandlung | OAuth nur Transportzugang, keine A-/W-Autorität; keine portable Tokenkopie | PR #427 enthält keinen OAuth- oder Tokenadapter. Bestehendes `src/drive-backup.js:14` hält accessToken im flüchtigen Modulzustand; Pref-Allowlist enthält keinen Token. Die dortige Backup-Verbindung ist keine FLH04-Zulassung oder Autoritätsquelle. Reale Widerrufs-/Ablaufabnahme separat. |
| Konflikte / Readback | Originale erhalten; kein Last-Writer-Wins; vollständiger Remote-Readback belegt tatsächlichen gespeicherten Versuch | Modell und lokale Outboxprüfungen decken bekannte lineare Identitäts-/Parentkonflikte ab. `experimental/sync/sync-outbox-storage.js:428` verweigert Bestätigung mangels Remoteherkunft. Reales unabhängiges B-Readback fehlt. |
| Atomare Änderungen | Crypto außerhalb IDB; vollständiges Preimage/CAS in derselben Transaktion; Schlüssel-Lifecycle unvertauschbar | Dokumentierter CR4/CR5-Blocker bleibt: Challenge beweist Besitz eines gelesenen Keys, aber nicht unveränderten Keyslot bis Commit. JSON-/Metadatenvergleich reicht nicht. PR #427 implementiert keine Lösung. |
| Widerruf / Recovery | Alte Rechte nicht reaktivieren; keine A-/W-Identität aus Finanzbackup übernehmen; A-Verlust fail closed | Rollen-/Mitgliedschaftswechsel im Modell begrenzt getestet. Aktuelle Autorität, Epoche/Outboxüberleitung, sichere Beitrittsbestätigung und native Recovery sind ungeprüft. |

## Neue entscheidende Gegenproben und Befunde

### R1 · Modell deckt separat beobachteten Geschwisterzweig nicht ab

Schwere: **Review-/Abdeckungslücke, hoch vor Autorisierungsimplementierung**; keine ausnutzbare Produktionslücke dieses gesperrten Modells behauptet.

Stellen: `tests/fixtures/flh04-authority-continuation.mjs:26` übernimmt nur portfolio/root/purpose/target/floor. `docs/FLH04_AUTHORITY_CONTINUATION_REVIEW.md:57` verlangt Blockade bei beobachteten Geschwistern. Der Test für einen Fork verändert einen Zustand der gelieferten Kette, wodurch die folgende Kante bricht. Er belegt kein bereits außerhalb dieser linearen Kette bekanntes Geschwister.

Entscheidender Versuch: gültige 130er-Kette, Ziel s130, zusätzlich Kontext `observedConflicts:[{version:129,left:'s129',right:'sibling129'}]`; Fixture-Verifier gibt die gültigen synthetischen Zustände zurück. Tatsächlich: erstes Segment `pending`, zweites `verified-chain-only`. Das zusätzliche Kontextfeld wird ignoriert. Das ist mit der begrenzten Modell-API vereinbar, widerlegt aber eine Interpretation als vollständigen Nachweis der Konfliktinvariante.

Kleinster nächster Schritt: Dokumentationsaussage zur Fork-Abdeckung auf Abweichungen innerhalb der gelieferten Kette und explizite Floors begrenzen. Vor Produktionsimplementierung ein separates, unveränderlich gebundenes Konfliktregister samt Originalen, Konfliktauflösungsregeln und finalem CAS qualifizieren. Gegenprobe muss denselben gültigen linearen Pfad bei bekanntem Geschwister blockieren. Modell unbekannter Kontextfelder kann alternativ geschlossen zurückweisen; das allein implementiert keine Konfliktlösung.

Präziser Ersatz für den behaupteten Testumfang in `FLH04_AUTHORITY_CONTINUATION_REVIEW.md:86–89`: „18 Tests prüfen Segmentgrenzen, abweichende Zustände innerhalb der gelieferten linearen Kette und explizite Floors, die modellierten Kontextfelder, Manipulation, Ablehnung, Replay, historische A-/W-Rollentrennung, Mitgliedschaftswechsel über die Grenze, Neustart ab Genesis, synchronen Reentranzabbruch, überlappenden synchronen Segmentaufruf und modellierte Größenbudgets. Nicht abgedeckt sind separat beobachtete Geschwisterzweige, tatsächliche kryptografische Transitionen oder aktuelle Autorität.“ Die Sollinvariante zum Blockieren bekannter Geschwister bleibt bestehen.

### R2 · Async-Abbruchbehauptung hat bislang nur synchronen Reentranzbeleg

Schwere: **Review-/Abdeckungslücke, mittel**; kein derzeitiger Async-Autorisierungsfehler behauptet.

Stellen: Modell `verifySegment` ist synchron, ruft `verifyFixture` ohne Await (`:77`) auf; bestehender Abbruchtest cancelt reentrant innerhalb dieses Aufrufs. Die spätere Sollinvariante in Dokumentzeilen 49–56 nennt dagegen späte Async-Rückgaben, Reload, neue Operation und Abbruchlatenz.

Entscheidender Versuch: derselbe gültige erste Zustand mit `async object => fixtureState`. Tatsächlich `rejected`, da das Promise keine Writerliste besitzt. Der Kandidat nimmt folglich keinen Async-Verifier an. Das ist fail closed, belegt aber nicht Verhalten während ausstehender WebCrypto-Arbeit.

Kleinster nächster Schritt: explizit dokumentieren, dass der aktuelle Test nur synchronen Reentranzabbruch prüft. Vor Async-Wireimplementierung deterministische Deferred-Promise-Gegenproben festlegen: cancel während sign/verify, zwei konkurrierende Segmente, neu erzeugte Operation, Completion in umgekehrter Reihenfolge, mutierte Quellbytes während Await. Alter Rücklauf darf weder Fortschritt noch Capability noch Commit erzeugen. Kein Kryptocode vor dem weiterhin erforderlichen externen Review.

Die Async-Aussage in Dokumentzeilen 49–56 ist eine Anforderung an den späteren Verifier, kein Nachweis des aktuellen Modells. Korrekturzusatz im Reproduktionsabschnitt: „Das Fixture-Modell ist synchron; der Abbruchtest ruft cancel reentrant während des Fixture-Callbacks auf. Ein Promise als Verifierrückgabe wird als ungültiger Zustand verworfen. Asynchroner WebCrypto-Abbruch, späte Completion nach Reload/Operationswechsel und native Abbruchlatenz sind damit nicht geprüft.“

### R3 · Aktueller unabhängiger Head und Keyslot-Lifecycle bleiben konkrete Entwurfseingänge

Schwere: **bereits dokumentierte Freigabeblocker, hoch**, durch #427 unverändert.

Eine validierte komplette Kette kann eine vom Server verborgene neuere Widerrufsversion nicht erkennen. Ein Hashpin aus derselben Cloudantwort löst das nicht. Erforderlich ist ein konkret benannter unabhängiger Bestätigungsweg, gebunden an aktuelle Operation, Portfolio/Root/Ziel-StateId und Mitgliedschaft, samt Verhalten bei Widerspruch/Unverfügbarkeit. Daneben benötigt CR4/CR5 einen exklusiven Lifecycle-/Keyslot-/Commitvertrag mit nativen Racebelegen. Beides ist keine bloße Beschaffung eines zweiten Geräts und wird nicht durch positive Modelltests erfüllt.

## Reproduktion und Umgebungsgrenze

Ausführung im isolierten Detached-Worktree auf genanntem Head:

```sh
node --test tests/flh04-authority-continuation.test.mjs
node --test tests/sync-enrollment-boundaries.test.mjs tests/sync-outbox-storage.test.mjs tests/sync-outbox-attempt.test.mjs tests/sync-frame-verifier.test.mjs
```

Ergebnis 18/18 + 78/78, keine Skips, keine Fehler. Node-Tests verwenden synthetische Zustände und Testdoubles; keine realen OAuth-Anfragen, Remote-Schreibvorgänge, echten Signaturen des neuen Bytevertrags, Browser-/Geräte-/OS-Ereignisse. Keine Finanzoriginale oder Secrets verwendet. Vollständige übrige Manifestdateien/CR1–CR8 wurden hier nicht als externer Kryptoaudit zertifiziert; insbesondere keine Aussage über die kryptografische Angemessenheit der Suiteparameter.

Die neuen R1/R2-Gegenproben sind im eigenständigen Skript `drive-counterexamples.mjs` gesichert. Ausführung: `REVIEW_ROOT=/absoluter/pfad/zum/geprüften/worktree node drive-counterexamples.mjs`. Wenn das Skript in `docs/release-evidence` gespeichert wird, ist der Repository-Root die Voreinstellung. R1 liefert `verified-chain-only`, der Kontrollfall mit abweichendem Floor `rejected`; R2 liefert `rejected`, während das Promise erst nach Rückkehr fertig wird. Assertions sichern die beobachtete Modellgrenze, keine gewünschte spätere Autorisierungssemantik.

## Präziser verbleibender Freigabeeingang und Reihenfolge

1. Dokumentierte fachlich geeignete externe Person/Organisation, Datum und überprüfbare Unabhängigkeit, exakter neuer gemeinsamer Commit/Tree/Manifest, CR1–CR8-Befunde und Erledigung/Nachprüfung, eng benannter Freigabeumfang. `FLH04_CRYPTO_REVIEW_ENTRY_2026-11-13.md:59–77` schließt eigene KI-/Agentenfreigabe ausdrücklich aus. Das vorliegende Hilfsreview erfüllt diesen Punkt nicht.
2. Konkrete aktuelle Autoritätsbestätigung, Keyslot-/Lifecycle-/CAS-Vertrag und qualifiziertes Lebenszyklus-/Ressourcenlimit einschließlich Wartungs-/Verlustpfad. Eine größere Zahl als 128 ersetzt diese Entscheidungen nicht.
3. Erst nach einschlägiger Freigabe gesperrte Wire-/Signatur-/Umhüllungsteile implementieren; echte Positiv-/Negativvektoren und native Persistenz-/Reopen-/Race-/Zustimmungs-/Abort-/Antwortverlustprüfungen am endgültigen Head.
4. Bereits autorisierte OAuth-Origin, nutzbarer Projektzugang und zwei getrennte geeignete Geräte. A schreibt; B liest unabhängig echte Remote-Bytes/Datei-/Revisionskennung/Hash und vergleicht gegen den Schreibbeleg. Danach konkurrierender Konflikt, Unterbrechung/Wiederanlauf und Widerruf mit unverändertem lokalem Bestand. Ein lokaler Receipt bestätigt keine Remoteherkunft.

Es wurden keine Reviewer kontaktiert oder eingeladen. Ohne neuen externen Befund, konkret qualifiziertem Autoritäts-/Keyslotentwurf oder geeigneten Gerätezugang wird derselbe Such-/Reviewstatus nicht erneut abgerufen. Paketstand durch dieses Hilfsreview unverändert.
