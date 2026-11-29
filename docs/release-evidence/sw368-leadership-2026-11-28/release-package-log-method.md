# SW371: vollständige Zuordnung der Release-Paketbelege

Gebunden an Main **bfcf45b738debffb78be35e23e11c8359b134bca**, Tree072f3452275b4fe88ccbe6c890fd84d65bd604ad. Quelle ausschließlich `git show <exakter Commit>:.github/workflows/import.yml` und die dort ausgeführten Skripte/Helfer; der Worktree-HEAD kann wegen Squashmerge abweichen. Keine Browser-/Produkttests erneut ausgeführt.

## Zähleinheit und Umgebung

Der Job `Release package browser acceptance` führt **37 Top-Level-Prozesse** aus:19 Chromium-Prozesse einschließlich Core und18 Cross-Prozesse mit jeweils Firefox und WebKit. Daraus ergeben sich **55 logische Skript×Engine-Suiten =19+18+18**. Die Zahl55 ist weder die Zahl aller Assertions noch die Zahl der Textzeilen mit PASS. Viele Suiten enthalten zahlreiche eigene Fälle; insbesondere Kraken7 Szenarien jeEngine, ETF6Submodule und UI24 importierte Pflichtmodule.

Workflowbasis ist **http://127.0.0.1:4173/**, gebaut aus Checkout-Dateien in `_site`. Trotz historischer Lognamen `production-*`, `LIVE_*` und Skriptkommentare ist das ein **Runner-Paketnachweis**, keine authentifizierte Produktions-App und kein Nachweis echter externer Konten/Originale/physischer Geräte.

## Vorbereiteter Parser

`parse-release-package.py` liest ein Original-Artifact-ZIP und die Gitobjekte eines lokalen Checkouts. Syntax wurde geprüft, die erwarteten37Prozesse/55Suiten und24UI-Importmodule aus dem exakten Commit abgeglichen. Der Parser wurde nach erfolgreichem Jobabschluss am Original-SW371-Artefakt ausgeführt:55/55 vollständige Nachweise, ZIP-CRC/SHA und sämtliche167 Assethashes korrekt. Er startet niemals die App oder Tests.

```sh
python3 parse-release-package.py ORIGINAL-RELEASE-ARTIFACT.zip MATCHING_CHECKOUT --job-success > release-package-verification.json
```

`--job-success` erst nach unabhängig bestätigtem Abschluss des exakten Jobs im Mainlauf46200903445 am genannten Main-SHA verwenden. Ohne diese explizite Herkunftsbestätigung meldet der Parser Belegvollständigkeit bewusst nicht als vollständig; Exitcode2. Ein hochgeladenes Artifact allein beweist keinen erfolgreichen Prozessabschluss, da Upload `if:always()` benutzt. Original-ZIP-SHA256, CRC, Run/Job/Commit/Artifact-ID separat erhalten.

## Erforderliche Endnachweise

- Core: terminale `LIVE acceptance PASS`-Zeile plus `live/report.json` mit exaktem SHA, Cachekennung, loopback-Basis, resultPASS und leerem errors-Array; jede gemeldete Asset-SHA256 wird gegen ihr Gitobjekt verglichen. Kein Erfolg allein aus frühen25er Asset-Fortschrittsmarkern ableiten.
-18 weitere Suiten jeEngine: spezifischen abschließenden Marker des jeweiligen Skripts verlangen, nicht beliebige PASS-Zeile oder Zwischenfortschritt.
- Restore hat keinen einheitlichen Terminalmarker. ProEngine JSON-Nachweise `FLH04ConcurrentImport`, `FLH04ReturnToOriginal` und PostCommit-Varianten complete/vault-read-abort/portfolio-read-abort verlangen. Chromium zusätzlich PostCommit-kill und beide SIGKILL-Stadien before-save/save-complete. Gesamtjob-Erfolg bleibt notwendig, da abschließende Cleanup-Arbeit nach dem letzten Marker liegt.
- UI-Alltag10 schreibt Engine+JSON mit positions/bookings/referencesPASS, Chromium zusätzlich realTouchPASS. Ein beliebiges console.log mit PASS reicht nicht.
- Kraken: jeEngine alle7 Szenarien link/solana/ethereum/bitcoin-bridge, distinct-fee, cross-reference und same-asset-fee verlangen.
- ETF-Gesamtgate: sechs Submodule jeEngine belegen: retirement, AlphaVantage, Marketstack, K2, FX-age, booking-FX.
- UI-Quality: spezifischen abschließenden UI-PASS-Marker jeEngine sowie alle24 `BROWSER_GATE_PASS ./…`-Importmarker verlangen. Frühe Einzelmodule oder einzelne history/axis-PASS-Zeilen schließen das Gate nicht ab.

Die Logs sind Primärbelege pro Skript, da mehrere unkopierte JSON-Dateien im weiteren Cross-Lauf überschrieben werden. `production-ui-chromium.json`/`production-ui-cross.json` und entsprechende Transferkopien ergänzend prüfen. Engineverwechs­lung, fehlende/mehrdeutige ZIPpfade, Tracefehler oder unvollständige Marker führen zur offenen Suite. Grenzfälle des konservativen Fehlermatchings manuell anhand exakter Logstelle beurteilen; keine automatische Umdeutung inPASS.

## Auswertung nach Artifactankunft

Erst Artefaktherkunft/CRC/SHA und exakten erfolgreichen Workflowjob belegen, dann55Zuordnungen kontrollieren. Parserbericht zeigt jede Suite mit Engine, Logpfad, gefundenen Endnachweisen und fehlenden Kriterien. Nicht55/55melden, wenn eine Suite fehlt oder ein Prozess trotz früher Teil-PASS danach scheiterte. Der erfolgreiche Paketnachweis erhöht keine Folgepaketzahl automatisch.


## Reproduktion aus dauerhaft gesicherten Texten

Das Original-Provider-ZIP ist über Artefakt15287033717 referenziert und hat SHA256 `3aa6f4f16239a14434eb56b448a01ea505e4764361c095366610cf4510a1fa12`. Für die Zeit nach dessen Ablauf sind37 originale Logs sowie `sw371-package-evidence/live/report.json` gesichert. Der letztere ist eine ausdrücklich bereinigte Projektion ohne das gesamte Feld `assetResponses`; alle vom Parser verwendeten Felder bleiben unverändert. Das Manifest nennt Original- und gespeicherten Hash pro Datei. Keine Rohnetzheader werden ins Repository übernommen.

Aus diesem Evidenzordner heraus lassen sich die38 Texte nach Hashprüfung in ein neues Prüf-ZIP packen:

```python
import hashlib, json, zipfile
from pathlib import Path
evidence_root = Path("sw371-package-evidence")
manifest = json.loads((evidence_root / "manifest.json").read_text())
with zipfile.ZipFile("retained-evidence.zip", "w", compression=zipfile.ZIP_DEFLATED) as archive:
    for row in manifest["files"]:
        file = evidence_root / row["artifactPath"]
        assert hashlib.sha256(file.read_bytes()).hexdigest() == row["retainedSHA256"]
        archive.write(file, row["artifactPath"])
```

Anschließend denselben Parser auf `retained-evidence.zip` anwenden. Dieses neue ZIP hat einen anderen Hash und ist **kein Original-Provider-ZIP**. Die Root-Auswertung bestätigt, dass die55 Suite-Zuordnungen/Endnachweise der rekonstruierten Texte exakt mit der zuerst am Original-ZIP geprüften Ausgabe übereinstimmen; [Abgleich](sw371-retained-evidence-reproduction.json). Der Original-Jobstatus wurde zusätzlich unabhängig bestätigt; das entsprechende Flag bleibt eine explizite Herkunftsbestätigung, keine automatische Schlussfolgerung aus Textmarkern.
