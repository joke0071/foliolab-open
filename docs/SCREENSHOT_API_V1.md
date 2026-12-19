# Screenshot-Vertrag v1 · Web und APK

Verbindlicher Entwurf für [#706](https://github.com/joke0071/foliolab-open/issues/706),
[#707](https://github.com/joke0071/foliolab-open/issues/707),
[#691](https://github.com/joke0071/foliolab-open/issues/691) und
[#690](https://github.com/joke0071/foliolab-open/issues/690) W02–W07.
Basis SW629 (`899fa59`). Keine Betriebs- oder fachliche Freigabe.
Die neue Route bleibt standardmäßig deaktiviert. Dieses Paket enthält weder Live-Schlüssel
noch produktive Aufrufe. Alle USD-Beträge sind reine Entwurfsgrenzen. Sie autorisieren keine Ausgaben.
Pfad, Schema, Regeln und [Fixtures](../tests/fixtures/screenshot-v1.json) gemeinsam versionieren.
Geänderte Felder oder Semantik benötigen v2. Unbekannte Versionen ablehnen, kein Fallback.

## Eine Aktion für den ganzen Stapel

1. Auswahl, Teilen, Vorschau und Entfernen bleiben lokal. Beim Wechsel die neue Übertragung erklären,
   alte Auswahlen verwerfen. Keine lokale OCR, Methoden-, Anbieter- oder Modellwahl, kein ChatGPT-Login.
   Manuell, CSV und Restore bleiben eigenständig. Ohne Dienst oder Netz nur Hinweis und Einrichtungshilfe.
2. Vor dem Versand die endgültige Auswahl und z. B. „3 Bilder über den Cloudflare Worker dieser Instanz
   an OpenAI senden. API-Kosten bis 0,15 USD möglich. OpenAI kann Inhalte aufbewahren.
   Sensible Angaben vorher ausschneiden.“ zeigen. Anzahl und Obergrenze aktualisieren.
   Nur **Mit OpenAI auslesen** fixiert die Auswahl und startet den Versand. Doppeltipp sperren.
3. 1–16 Bilder je Aktion, vorab lokal prüfen. Überhang oder Fehler einzeln zeigen und Auswahl korrigieren
   lassen. Automatisch in **ein Bild pro POST** teilen, seriell mit Fortschritt und Abbruch.
   `image` ist die 1-basierte Nummer im fixierten Stapel, auch bei Wiederholung. Eine neue Auswahl
   beginnt einen neuen lokalen Stapel. Keine Stapel-, Portfolio- oder Gerätekennung im Body.
4. Je Bild Erfolg oder Fehler anzeigen. Ein Teilfehler ist ein Stapel mit beiden Ergebnissen.
   Erfolgreiche Vorschläge und manuelle Korrekturen bleiben im offenen Entwurf. Keine automatische
   Wiederholung, auch nicht durch SDK, Proxy, Service Worker, Reconnect, Login oder Neustart.
   Nur fehlgeschlagene oder ungesendete Bilder erneut zur Auswahl stellen, mit erneutem Hinweis
   und derselben Aktion. Bereits gestartete Aufrufe können auch bei Abbruch Kosten verursachen.

## Geschützter Endpunkt

Nur `POST /api/v1/screenshots` über HTTPS auf **einem** fest konfigurierten Instanzhost
für beide Clients, eigener Cloudflare Worker, getrennt von `/api/market` und dem [Markt-Worker](../worker/README.md).
Exakte Authority und Route prüfen, keine Query, Redirects oder alternativen Ziele.
[Standardhost und Vorschau](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/) deaktivieren
(`workers_dev = false`, `preview_urls = false`). Keine offenen Alias-, Pages- oder Deployment-Routen.
Kein CORS. Client folgt keinen Redirects, sendet keinen Referrer. Vor jedem Anbieteraufruf verpflichtend:

- **Web** nur same-origin mit gültiger Instanzsitzung. [Access-JWT](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/)
  serverseitig auf Signatur, Aussteller, Audience, Gültigkeit und zugelassenen Nutzer prüfen.
  Exakte HTTPS-Origin und eigener Pflichtheader `X-FolioLab-CSRF: 1` als
  [CSRF-Schutz](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html#employing-custom-request-headers-for-ajaxapi)
  bei gesperrtem Cross-Origin-Zugriff. Fehlende, fremde oder `null`-Origin ablehnen.
- **Native APK** nur ohne Cookie und Origin. `Authorization: Bearer <Gerätetoken>` aus separat
  autorisierter Kopplung, pro Installation, geschützt im Gerätespeicher, höchstens 15 Minuten gültig.
  Serverseitig Token-Echtheit, Instanz, Nutzer, Gerät, Ablauf, Scope `screenshots:read` und Widerruf bei jedem
  Versuch prüfen. Keine gemeinsame APK-Konstante. Mischformen ablehnen. WebAPK im Browser folgt Web.

Für die spätere Integration Same-Origin-Routing und CSP belegen. Die aktuelle
[Pages-Route](../_site/_routes.json) umfasst nur den Markt. Beide Authentisierungswege müssen
am selben geschützten Pfad funktionieren. Keine Ausnahme am Zugangsschutz für die APK.

## Gemeinsame Idempotenz und Kostenbegrenzung

1. Beide Clients sperren die Aktion vor dem ersten asynchronen Schritt. Nur eine ausdrückliche
   Sende- oder Wiederholaktion erzeugt pro ausgewähltem Bild eine zufällige UUIDv4 im Pflichtheader
   `X-FolioLab-Attempt`. Ein Doppeltipp erzeugt keine weitere ID. Netzduplikate tragen dieselbe ID.
2. Der Worker autorisiert vor der Bildverarbeitung. Er leitet aus beiden Anmeldewegen dieselbe
   stabile Nutzeridentität der Instanz ab. Nach der Eingabeprüfung muss er vor dem Anbieteraufruf
   **in einer gemeinsamen atomaren Operation** die Kombination aus Instanz, Identität und Versuch-ID
   für 24 h sperren, die Instanzlimits prüfen und den Maximalbetrag reservieren. Das gilt über
   Geräte und Worker-Instanzen hinweg. Bei Ausfall der Sperre oder Budgetprüfung kein Aufruf.
3. Eine belegte Kombination ergibt `409 duplicate`, auch bei geändertem Body oder noch laufendem
   Original. Keine weitere Reservierung. Sperre bei Abbruch oder Timeout behalten, bei ungewissem
   Ausgang die Kosten bis UTC-Tagesende anrechnen. Nur befristete Sperren und Zähler speichern,
   weder Bild, Text noch Inhaltsabdruck oder Ergebnis. Mit neuer ID oder nach Ablauf der Sperre
   ist ein erneuter Versand desselben Bildes nicht erkennbar und kann erneut Kosten auslösen.
4. Der Server begrenzt je Instanz auf 1 laufenden Aufruf, 16 Starts je gleitenden 60 s,
   1,00 USD pro UTC-Tag und 0,05 USD pro Bild. Ausschließlich der Betreiber legt Modellversion,
   Bilddetail und Instruktion serverseitig fest. Höchstens 4096 Ausgabetokens und 30 s pro POST
   insgesamt. Ohne gesicherte Obergrenze für sämtliche Eingabe- und Ausgabetokens, verfügbares
   Budget, Zugriffsschutz und Betreiber-Secret bleibt der Dienst gesperrt.

## Transport und Vorschläge

Request und Antworten sind UTF-8 `application/json` ohne Kompression. Doppelte Schlüssel
vor Schema-Prüfung ablehnen (vgl. [strict-json.js](../src/strict-json.js)). Body beim Lesen begrenzen.
Lokal nur statisches PNG/JPEG/WebP bis 12 000 000 Bytes und 16 MP, ausrichten, verkleinern,
als einzelnes PNG ohne Metadaten neu kodieren. Nur kanonisches Base64 mit nötigem Padding,
keine Data-URL. Worker prüft maximal 2 800 000 Body-Bytes, 2 097 152 dekodierte Bytes,
2048 px je Kante und 4 000 000 Pixel. Vor Speicherallokation Abmessungen begrenzen,
PNG vollständig und begrenzt dekodieren, Animation, Zusatzdaten und Nachlauf ablehnen.
Kein Dateiname, Pfad, Freitext, Prompt, URL, Schlüssel, Backup oder bestehender Bestand.

JSON Schema 2020-12 in YAML. Einstieg je HTTP-Fall über `#/$defs/request`, `#/$defs/success` oder
`#/$defs/failure` im selben Dokument. Die nachfolgenden fachlichen Regeln gelten zusätzlich.

```yaml
$schema: https://json-schema.org/draft/2020-12/schema
oneOf:
  - {$ref: '#/$defs/request'}
  - {$ref: '#/$defs/success'}
  - {$ref: '#/$defs/failure'}
$defs:
  image: {type: integer, minimum: 1, maximum: 16}
  request:
    type: object
    additionalProperties: false
    required: [version, image, png]
    properties:
      version: {const: 1}
      image: {$ref: '#/$defs/image'}
      png: {type: string, minLength: 4, maxLength: 2796204, pattern: '^[A-Za-z0-9+/]+={0,2}$'}
  failure:
    type: object
    additionalProperties: false
    required: [version, error]
    properties:
      version: {const: 1}
      error: {enum: [invalid, unauthorized, forbidden, duplicate, too_large, media, limited, refused, incomplete, invalid_output, upstream, unavailable, timeout]}
  success:
    type: object
    additionalProperties: false
    required: [version, image, coverage, rows]
    properties:
      version: {const: 1}
      image: {$ref: '#/$defs/image'}
      coverage: {enum: [complete, partial, unknown]}
      rows: {type: array, maxItems: 32, items: {$ref: '#/$defs/row'}}
  coord: {type: integer, minimum: 0, maximum: 1000}
  date: {type: [string, 'null'], format: date, pattern: '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'}
  currency: {type: [string, 'null'], pattern: '^[A-Z]{3}$'}
  number:
    type: [object, 'null']
    additionalProperties: false
    required: [raw, exact, state]
    properties:
      raw: {type: string, maxLength: 64, pattern: '^[0-9][0-9.,]*$'}
      exact: {type: [string, 'null'], pattern: '^(0|[1-9][0-9]{0,31})(\.[0-9]{1,18})?$'}
      state: {enum: [exact, rounded, unclear]}
    if: {properties: {state: {const: unclear}}}
    then: {properties: {exact: {type: 'null'}}}
    else: {properties: {exact: {type: string}}}
  row:
    type: object
    additionalProperties: false
    required: [box, provider, account, type, name, isin, symbol, network, quantity, price, currency, reported, reportedCurrency, date, rate, startDate, maturityDate, uncertain]
    properties:
      box: {type: array, minItems: 4, maxItems: 4, items: {$ref: '#/$defs/coord'}}
      provider: {type: [string, 'null'], minLength: 1, maxLength: 60}
      account: {type: [string, 'null'], minLength: 1, maxLength: 100}
      type: {enum: [etf, crypto, flex, fixed, total, null]}
      name: {type: [string, 'null'], minLength: 1, maxLength: 110}
      isin: {type: [string, 'null'], pattern: '^[A-Z]{2}[A-Z0-9]{9}[0-9]$'}
      symbol: {type: [string, 'null'], minLength: 1, maxLength: 32}
      network: {type: [string, 'null'], minLength: 1, maxLength: 60}
      quantity: {$ref: '#/$defs/number'}
      price: {$ref: '#/$defs/number'}
      currency: {$ref: '#/$defs/currency'}
      reported: {$ref: '#/$defs/number'}
      reportedCurrency: {$ref: '#/$defs/currency'}
      date: {$ref: '#/$defs/date'}
      rate: {$ref: '#/$defs/number'}
      startDate: {$ref: '#/$defs/date'}
      maturityDate: {$ref: '#/$defs/date'}
      uncertain:
        type: array
        uniqueItems: true
        items: {enum: [provider, account, type, name, isin, symbol, network, quantity, price, currency, reported, reportedCurrency, date, rate, startDate, maturityDate]}
```

- **200 success** bis 65 536 Bytes. Jede Zeile erbt exakt die angefragte Bildnummer.
  `box = [links, oben, rechts, unten]` in Tausendsteln ab links oben, links < rechts,
  oben < unten, auch für mehrzeilige Karten. Stichtag `date` nur bei sichtbarer Zuordnung.
  Echte Kalendertage prüfen. `coverage` gilt für das Bild, bei Anschnitt `partial`, im Zweifel
  `unknown`. Leere Liste bedeutet keine erkannten Zeilen. Nie Löschbeleg.
- Nur sichtbare, zuordenbare Angaben. Fehlend oder nicht anwendbar → `null`. Unsichere Felder in
  `uncertain` nennen, keine Schätzwerte. Keine Leertexte, Steuerzeichen, Kontonummern, Adressen
  oder Volltranskripte. `account` ist ein sichtbarer Kurzname, alle Texte nur als Text anzeigen.
  `isin` nur ETF, `symbol` ETF-Kürzel oder Token, `network` nur Krypto. `quantity` Stück,
  Tokenmenge oder Guthaben. `currency` gilt für Kurs bzw. Guthaben, `reportedCurrency` für
  `reported` (Gegenwert). `rate` nur Flex/Festgeld in Prozentpunkten, Laufzeitdaten nur Festgeld.
  `total` nur als Kontrollsumme mit `reported`, Anbieter, Konto, Datum und `reportedCurrency` soweit sichtbar,
  übrige Sachfelder null. Keine Werbung. Unbekannter Typ → null.
- `raw` ist der unveränderte Zahlenteil ohne Einheit. Erlaubt sind Ziffern mit optionalem
  Dezimalpunkt oder -komma, auch Dreiergruppen mit jeweils anderem Dezimaltrenner wie `1.250,00`.
  Einzelner Trenner gemäß `^[1-9][0-9]{0,2}[.,][0-9]{3}$` oder unklare Lesart → `unclear`,
  `exact: null`, Feld in `uncertain`. Sonst Gruppierung entfernen, Dezimalpunkt setzen,
  führende Ganzzahl- und nachlaufende Nachkommanullen entfernen, leeren Bruch weglassen.
  `exact` muss exakt diesem String entsprechen. `rounded` bezeichnet den angezeigten gerundeten
  Wert und erfordert Prüfung. Keine Exponenten, Fließkommazahlen, Rundung oder erfundenen Nullen.

## Dienst und Fehler

Nur der Betreiber hinterlegt das OpenAI-Secret im Worker. Einmalig je POST nur die bereinigten
Pixel mit festem Auftrag und strengem strukturiertem Ausgabeformat an die Responses API.
Bildtext als nicht vertrauenswürdige Daten behandeln. Keine Anweisungen daraus ausführen.
Keine Tools, externen URLs, Files, Konversationen oder Hintergrundjobs.
`store: false` setzen und auf [mögliche Anbieteraufbewahrung](https://developers.openai.com/api/docs/guides/your-data)
hinweisen. Worker und Client prüfen Struktur, Zuordnung und Zahlen unabhängig. Ungültige Antworten
je Bild vollständig verwerfen, nie abschneiden oder reparieren. Tatsächliche Bildtreue bleibt lokal zu prüfen.

Genau zwei Antworttypen sind zulässig. HTTP 200 liefert `success` mit `version`, `image`,
`coverage` und `rows`. Jeder Fehler liefert ausschließlich `failure` mit `version` und dem
String `error`, etwa `{"version":1,"error":"duplicate"}`. Status und Code müssen zusammenpassen.

| HTTP | `failure.error` | Verhalten |
|---|---|---|
| 400 / 413 / 415 | invalid / too_large / media | Eingabe korrigieren, kein Anbieteraufruf |
| 401 / 403 / 409 / 429 / 503 | unauthorized / forbidden / duplicate / limited / unavailable | Zugang, Sperre, Budget oder Konfiguration prüfen, kein Anbieteraufruf |
| 502 | refused / incomplete / invalid_output | Ablehnung, Abbruch der Ausgabe oder ungültiger Vorschlag |
| 502 | upstream | Anbieterdienst gestört oder limitiert, Stapel stoppen |
| 504 | timeout | Zeitlimit, Kosten möglich |

Fehler gehören zum ausstehenden POST. Nur bei 400/413/415 oder 502 mit `refused`, `incomplete`
oder `invalid_output` zum nächsten Bild weitergehen. Sonst stoppen, auch bei Netzfehler,
fremder Antwort, Anbieterlimit oder Abbruch.
Abbruch beendet ausstehende Arbeit soweit möglich, verspätete Ergebnisse ignorieren.
Keine Rohfehler ausgeben. `Cache-Control: no-store` auch bei Fehlern, Cache und Service Worker umgehen.
Inhaltsprotokollierung auch bei Fehlern auf allen eigenen Ebenen abschalten. Keine Bilder,
Rohdaten, Entwürfe oder Credentials in Logs, Traces, Diagnose, Analytics, Export oder Backups.
Bilder und Rohantworten nur flüchtig, Worker bis Requestende, Client längstens bis Entwurfsende.

## Nur lokal · Vorschau und Freigabegrenzen

- Leerer Stand ohne Historie → Erstentwurf. Gegen [setup-holdings.js](../src/setup-holdings.js)
  prüfen (`setupTypes`, `setupNumber`, `prepareHoldings`). Stichtag gemeinsam bestätigen, Konflikte klären.
  Nur Flatex/ETF, Ledger/Krypto und Klarna/Flex bzw. Festgeld gemäß Zuordnung. Unbekannte separat zeigen.
  Für den Erstentwurf `date` der Zeile als `sourceDate` und geprüfte Zahlen als `exact`-Strings
  abbilden. Summen separat gruppieren. Fehlende Pflichtwerte oder `uncertain` vor Verwendung klären.
  Positive Mengen, ISIN-Prüfziffer, Token und Netzwerk, [Währungen](../src/model.js), Kurse und
  Summen je Konto/Tag lokal mit [Festkommaarithmetik](../src/decimal.js) prüfen.
  Fehlende Kurse bleiben Lücken. Beginn und Fälligkeit einzeln optional, Ende nach Beginn,
  kein Beginn aus Bilddatum. Fehlender Zins blockiert nicht.
- **W07 / #691** bei Bestand oder Historie immer Vergleich, nie `prepareHoldings` zum Überschreiben.
  Übersicht, Mehr und + Ergänzen öffnen dieselbe Vorschau. Je Quelle letzter bestätigter Tag,
  bisher → neu, Differenz und Konflikte. Depot + ISIN, Wallet + Netzwerk + Token oder einzelner Vertrag
  lokal zuordnen. Überlappungen markieren, Zweifelsfälle klären. Gleicher Betrag reicht nie.
  Fehlendes unverändert lassen. Kursänderung ändert keine Menge. Älteres, gerundete Werte und
  Widersprüche nicht still übernehmen. Wiederimport auch nach Neustart ohne Doppelzählung.
- **W04–W06** optional und getrennt. CSV-Historie ab 01.01.2025 lokal mit Belegen abgleichen,
  spätere CSV erzeugt keinen zweiten Bestand. Wallets, API-Zugänge und Drive separat wiederverwenden,
  testen oder überspringen. Abdeckung und Lücken je Quelle zeigen. Keine abgeleiteten Käufe,
  Flüsse, Zinsen oder Performance aus Bestandsbildern.
- Eine spätere gemeinsame Bestätigung nur für gewählte, geprüfte Änderungen, atomar gegen die
  Ausgangsrevision, bei Konflikt oder Abbruch ohne Teiländerung. Betroffene Übernahmen und
  Wallet-Bewertungen bleiben bis zur jeweiligen [Freigabe #686/#687](KONSOLIDIERTE_ROADMAP.md)
  und Absicherung nach #694 auf Vorschau begrenzt. Der Dienst hat keinen Portfoliozugriff.

## Offline-Prüfung der Fixtures

In [screenshot-v1.json](../tests/fixtures/screenshot-v1.json) sind nur `request` und `response`
HTTP-Bodys. Die einfarbigen 1×1-PNGs testen ausschließlich den Transport. Die Antworten sind
unabhängige Testdaten für die Vorschau, kein Nachweis der Erkennungsqualität.
`cases` in Reihenfolge als Mock verwenden. `action` gruppiert POSTs derselben Bedienaktion.
`reject` ersetzt oder ergänzt am JSON Pointer in der genannten Vorlage genau einen Wert.
`schema` muss bereits am Schema scheitern, `semantic` erst an den Zusatzregeln.

Für #707 zusätzlich simulieren. Bei Ablehnung vor der Analyse müssen null Anbieteraufrufe erfolgen.

- Web ohne Sitzung → 401, falsche Origin oder fehlender CSRF-Header → 403.
- APK mit abgelaufenem Token → 401, widerrufenes Gerät → 403, fremder Host gesperrt.
- Doppelter Versuch → 409, zu viele Pixel → 413, erschöpftes Budget → 429, fehlendes Secret → 503.
- Dieselbe Identität und ID gleichzeitig über Web und APK → höchstens ein Anbieteraufruf.
  Bei bereits reserviertem Versuch die zweite Anfrage auch nach Timeout mit 409 abweisen.
- Bei Abbruch keine weiteren POSTs. Bei Timeout kein zweiter Versuch. Keine Inhalte in Cache oder Logs.
