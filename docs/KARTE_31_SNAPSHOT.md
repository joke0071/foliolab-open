# Karte 31 · Verschlüsselte Momentaufnahmen

**Status SW552 · isolierter Prüfpfad.** Der Release hat keine aktive Sitzung
(`reviewSession=null`), keinen Anmeldedialog und keinen Cloud-Schreibzugriff für Sync.
Die bestehende Google-Drive-Sicherung legt einzelne Dateien an und bleibt unverändert.
Ihr Zugriffstoken wird nicht für den neuen Speicher verwendet.

## Abgleich

Der Prüfpfad verwendet ein einzelnes Objekt in einem gesonderten Google-Cloud-Storage-Bucket.
Das Protokoll stützt sich auf die [Voraussetzungen für Anfragen](https://cloud.google.com/storage/docs/request-preconditions)
sowie [objects.get](https://cloud.google.com/storage/docs/json_api/v1/objects/get)
und [objects.insert](https://cloud.google.com/storage/docs/json_api/v1/objects/insert).

1. Beide Geräte benötigen ein lokales Backup-Passwort. Die Datenschlüssel dürfen
   verschieden sein. Vor dem Vergleich muss dasselbe Passwort die frisch erzeugte
   lokale Sicherung und gegebenenfalls die vorhandene Cloud-Sicherung öffnen.
   Die verschlüsselte Nutzlast bindet den Bucket. Konfiguration und Zugangsdaten
   bleiben lokal. Die Portfolioübernahme nutzt die bestehende Importprüfung
   einschließlich der portablen Import-Rücknahme.
2. Die App liest die aktuelle Generation als exakte Zeichenfolge, lädt die
   verschlüsselten Bytes mit entsprechender Generationsbedingung und prüft die
   aktuelle Generation erneut. Jede bestehende Version erfordert eine ausdrückliche
   Entscheidung. Die Positionsanzahl ist eine Orientierung und kein Gleichheitsbeweis.
3. Beim ersten Anlegen gilt `ifGenerationMatch=0`. „Lokal erzwingen“ schreibt
   ausschließlich mit `ifGenerationMatch` der angezeigten Generation. Ein
   konkurrierender Schreibvorgang führt zu HTTP 412. Jede Entscheidung ist
   einmalig. Nach Abbruch oder unsicherer Antwort zuerst neu lesen. Nur ein
   frischer Abgleich von Generation und Bytes bestätigt den Upload.
4. Vor der Übernahme prüft die App den lokalen Stand, speichert die verschlüsselte
   Rückfallsicherung in einer separaten IndexedDB-Transaktion mit strikter
   Dauerhaftigkeit und wartet auf deren Abschluss. Sie prüft danach die Cloud-
   und lokale Revision erneut. Der Portfolio-Commit verwendet die lokale
   Revisionssperre. Das ist keine verteilte Transaktion. Eine spätere Cloud-Änderung
   kann beim nächsten Vergleich sichtbar werden. Es gibt keine automatische
   Zusammenführung, Hintergrundübertragung oder Offline-Warteschlange.
5. Bis zu drei Rückfallsicherungen verbleiben im lokalen Portfoliospeicher.
   Heruntergeladene Dateien lassen sich über den vorhandenen verschlüsselten
   Backup-Import öffnen. Das zum Zeitpunkt der Sicherung gültige Passwort ist
   erforderlich. „Alle Daten löschen“ entfernt auch diese Kopien. Die Kopien
   schützen nicht gegen das Löschen des Browserspeichers.

## Nachweisgrenze

`node --test tests/snapshot-sync.test.mjs` prüft den Transportvertrag und die
Abbruchbedingungen. Bei lokalem HTTP-Server auf Port 4173 prüft
`node tests/browser-snapshot-sync.mjs` zwei getrennte Browserkontexte mit echten
lokalen Tresoren und IndexedDB. Nur der Test bindet die synthetische Sitzung
und einen simulierten Objektspeicher ein. Für die beiden weiteren Engines
`SNAPSHOT_ENGINES=firefox,webkit` setzen.

Vor einer Aktivierung fehlen die konkrete kontrollierte Sitzungsanbindung und
das unabhängige Sicherheitsreview des freizugebenden Stands. Zu prüfen sind
insbesondere Zugriff nur auf den vorgesehenen Speicher, Token-Lebensdauer,
Widerruf je Gerät, Rotation und Schutz vor Wiedereinspielen alter gültiger
Sicherungen durch einen berechtigten Schreiber. Die Generationsbedingung allein
verhindert solche Angriffe nicht. Ein autorisierter Test auf zwei echten Geräten
muss außerdem Origin, CORS, Rechte, Speicherort, Kosten, verspätete Antworten,
Entzug des Zugriffs und Wiederherstellung nach Ausfall bestätigen. Die
synthetischen Prüfungen ersetzen keine dieser Abnahmen.
