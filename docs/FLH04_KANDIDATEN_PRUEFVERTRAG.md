# #160 / #632 · Bedingter Prüfentwurf für getrennte Drive-Kandidaten

**Inaktiv, nur als synthetischer Test. Keine Architektur- oder Releasefreigabe.**
Basis ist SW645 `72bde2bdc0b8f8cb6bb0d4bf3f7790ca961bfb22`. Die lokale
IndexedDB bleibt maßgeblich. Das Labor kennt weder Sitzung noch Speicherzugriff.

## Offene persönliche Entscheidung

1. Getrennte verschlüsselte Kandidaten in Drive mit **ausdrücklicher manueller
   Konfliktauflösung** zur weiteren Prüfung freigeben. Dabei können mehrere
   Fassungen bestehen bleiben, der Speicherbedarf wächst und bei unklarer
   Vorgeschichte bleibt die Übernahme gesperrt.
2. **Sync zurückstellen.** Bis zur Entscheidung bleibt dies der Zustand.

Auch bei Wahl von 1 bleiben Anbieterprüfung, Geräteprüfung und gesonderte
Produktionsfreigabe offen. Kein automatischer Wechsel zu GCS.

## Warum das Labor kein Überschreiben zulässt

Laut dem vorgegebenen Dokumentationsbefund fehlt für ein gewöhnliches
Binärobjekt im [appDataFolder](https://developers.google.com/workspace/drive/api/guides/appdata)
bei [Drive files.update](https://developers.google.com/workspace/drive/api/reference/rest/v3/files/update)
eine belastbare Zusicherung für atomaren Vergleich und Austausch (CAS).
`version` und `headRevisionId` sind Ausgabewerte. Ein vorheriges Lesen, ein
nicht zugesichertes HTTP `If-Match` oder die Revisionsliste belegen weder
Schreibschutz gegen parallele Änderungen noch eine vollständige Konflikthistorie.
Die [Anlage mit vorab vergebener ID](https://developers.google.com/workspace/drive/api/guides/create-file)
ist eine getrennt zu prüfende Möglichkeit. Die dokumentierte
[GCS-Bedingung ifGenerationMatch](https://docs.cloud.google.com/storage/docs/request-preconditions)
gilt für einen anderen Dienst und Vertrag. Die Quellen wurden für diesen
lokalen Entwurf aus dem Auftrag übernommen und nicht erneut abgerufen.

## Was der Versuch aussagt

`node --test tests/lab/snapshot-candidates.test.mjs` läuft separat vom
regulären Testmuster. Ein Versuch betrachtet genau einen bekannten Vorgänger P
und mögliche Geschwister A und B. Die Namen stehen für Objekt-IDs. Keine
Dateinamen, Zeitstempel oder Reihenfolgen bestimmen einen Gewinner.

* Vor einer ausdrücklich angeforderten Anlage müssen P und seine exakten
  Bytes sichtbar sein. Die ID muss nachweislich frisch sein. Der Versuch
  beschreibt höchstens ein eigenes, unveränderliches Objekt mit den exakt
  vorbereiteten V2-Bytes. Er erzeugt keinen Schreibaufruf. Eine leere Liste
  erlaubt keine Erstanlage.
* Jede vorab vorhandene Bestätigung sperrt einen neuen Plan. Eine brauchbare
  ID bleibt als beobachteter Zweig erhalten und führt auch bei der eigenen ID
  zu `conflict`. Bei unbrauchbarer ID gilt ohne weiteren Konflikt `outcomeUnknown`.
* Danach gibt es nur Beobachtungen. Eine verlorene Antwort, 409 oder eine
  Bestätigung allein lösen weder Wiederholung noch neue ID noch erneute
  Verschlüsselung aus. Ein Listentreffer ersetzt kein direktes Rücklesen.
* Alle beobachteten IDs bleiben innerhalb des Versuchs erhalten. Ein einmal
  sichtbarer Konflikt bleibt bestehen, auch wenn ein Zweig später fehlt.
  Weder eine Auswahl noch ein Merge, ein Löschen, ein Überschreiben oder
  eine lokale Übernahme ist im Vertrag vorgesehen.

| Ergebnis | Bedeutung |
| --- | --- |
| `unsupported` | Standard ohne ausdrückliche Kandidatenanlage, bei CAS-Annahmen, fremdem Inhalt oder anderer Operation. |
| `outcomeUnknown` | Nachweise fehlen, etwa für Sichtbarkeit, Vorgänger, Frische, Zuordnung, Rücklesung oder Replay-Ausschluss. Nur erneut beobachten. |
| `verifiedCandidate` | Bei dieser Beobachtung stimmen ID und unverändert zurückgelesene Bytes exakt mit dem vorbereiteten Kandidaten überein und alle simulierten Prüfungen sind positiv. Keine Aussage über Urheber, Vollständigkeit, neuesten Stand oder erfolgreiche Synchronisierung. |
| `conflict` | Anderer Zweig, ID-Kollision, abweichende Bytes, widersprüchliche Bestätigung oder bestehendes Konfliktveto. Alle Fassungen erhalten. Ein bekannter Widerspruch hat Vorrang vor offenen Nachweisen. |

### Grenzen der Nachweise

Die festen ASCII-Testhüllen nutzen `BACKUP_V2` und `isPasswordBackup` aus
`src/backup-vault.js`. Die Kennung belegt nur das Format. Die Platzhalter
enthalten keine echten Schlüssel oder Nutzdaten. Der exakte Zeichenvergleich
gilt hier für diese ASCII-Hüllen. Die geschlossene Auswahlliste ersetzt keine
Validierung echter Sicherungen.

Aus `src/snapshot-sync.js` dienen der unveränderte Rückvergleich und
`preview.conflicts.take` sowie `.upload` als Referenz. Beide Vetos werden
synthetisch eingespeist. Das Labor ruft weder den an GCS gebundenen
`compareSnapshots` noch `decide` auf und bildet keine Fachregeln nach.
Die Testannahmen zu frischer ID, Sichtbarkeit, authentischer Zuordnung,
Vorgeschichte, Replay und geprüfter Rücklesung sind **keine Providerbelege**.
Sie werden weder aus Drive-Metadaten abgeleitet noch im Snapshot gespeichert.
Es gibt kein neues Datenformat und kein dauerhaftes Gedächtnis. Wenn solche
Nachweise real fehlen, bleibt die entsprechende Operation gesperrt.

## Zwingende Prüfungen nach gesonderter Freigabe

* **Echter Drive-Zugang.** Betreiber, OAuth-Client, erlaubte Herkunft,
  App-Datenbereich und Kontotrennung klären. Entzug, Ablauf und Kontowechsel
  müssen ohne fremde Zuordnung und ohne Änderung lokaler Daten enden.
* **Anlage und Rücklesung.** Vorab-ID mit echten Binärobjekten im App-Datenbereich,
  Kollision, 409, Verbindungsabbruch vor und nach Annahme sowie Prozessabbruch
  prüfen. Am Netzwerkprotokoll genau einen Anlageversuch belegen. Dasselbe
  Objekt direkt rücklesen, vollständige Bytes einschließlich Größenlimit,
  abgebrochener Übertragung und zusätzlicher Bytes prüfen. Vorhandene
  Hüllenprüfung und authentifizierte Wiederherstellung müssen bestehen.
* **Parallelität und Sichtbarkeit.** Zwei reale Geräte vom selben Vorgänger
  aus offline ändern und in beiden Reihenfolgen sowie gleichzeitig verbinden.
  Seitennavigation, verzögerte Sichtbarkeit, fehlende Vorgänger, gleichnamige
  Objekte, veraltete Antworten und erneut angebotene alte Stände prüfen.
  Beide Zweige müssen erreichbar bleiben. Belastbare Bindung an Konto,
  Portfolio, Vorgänger und Frische separat nachweisen. Eine einzelne Liste
  oder ein erfolgreicher Versuch reicht dafür nicht.
* **Neugerät und Wiederanlauf.** Verlust der Antwort mit anschließendem
  Neustart, fehlende lokale Historie, falsches Passwort, beschädigter Inhalt,
  aktive Rücknahme, lokale Zwischenänderung und Abbruch der Auswahl prüfen.
  Ohne belastbare Zuordnung keine Übernahme. Für eine spätere ausdrückliche
  Entscheidung sind eine verifizierte lokale Rückfallsicherung, atomare
  Übernahme und nachgewiesene Wiederherstellung erforderlich. Bis dahin
  müssen lokale Daten und Rücknahmestand unverändert bleiben.
