# Geräte- und Safari-Fähigkeitstest – 28.11.2026

Geprüfte Umgebung: Linux, isolierter Projektworkspace. Bezug: Main `19f805443dfdaa96276be9bf8a28d8f3c3c89997` (SW368). Untersuchung nach fünf einschlägigen Primärquellen abgeschlossen; keine Reservierung oder Zeitreihe gestartet, kein Konto erstellt, keine Berechtigung/Billing aktiviert.

## Tatsächlicher Befund

- `uname -s`: Linux. `command -v adb`, `android`, `studio`, `gcloud`: kein Treffer. `/dev/bus/usb` existiert nicht. Keine lokale physische Android-Anbindung nachgewiesen.
- Das vom Integrator beobachtete Browserinventar enthält Chrome, initial keine Tabs; ein Projektzugang zu einem Gerätepool oder eine Reservierung ist daraus nicht belegt. Keine geeignete native Safari-Umgebung vorhanden.
- Diese Grenzen beweisen keine generelle Unverfügbarkeit der Dienste. Sie verhindern jetzt die konkrete native Messreihe, den physischen A/B-Transfer und einen eingerichteten Safari-Zeitfall.

## Aktuelle Primärquellen und Entscheidung

| Quelle (Abruf 28.11.2026) | Belastbare Aussage | Konsequenz |
| --- | --- | --- |
| https://developer.samsung.com/remote-test-lab | Samsung bewirbt reale Galaxy-Geräte und kostenlosen Einstieg; öffentliche Seite enthält Sign in. | Kein Beleg für vorhandenes Konto, freie Credits, Reservierung oder sichere Offline-Steuerung. Keine Messreihe starten. |
| https://developer.android.com/studio/run/android-device-streaming (Stand 13.11.2026) | Physische Geräte, ADB über SSL, Spark-Testmöglichkeit; Projektwahl zeigt Restquota. Reservierung und Verlängerung sind beschrieben; nach Ende wird das Gerät zurückgesetzt. | Vor jeder Nutzung vorhandenes Projekt, Rechte, Plan und Restminuten prüfen. PWA/Standalone und Offline-Steuerweg am reservierten Gerät unbestätigt. Factory Reset ist kein OS-Eviction-Beleg. |
| https://firebase.google.com/docs/test-lab/usage-quotas-pricing (Stand 18.11.2026) | Streaming: Spark 30 kostenlose Minuten je Projekt/Monat; Blaze 30 Minuten plus kostenpflichtiger Mehrverbrauch. Quota ist projektbezogen. Budgetwarnungen begrenzen keine Kosten. | Öffentliches Maximum ist kein Restkontingent. Nur vorhandene, nachweislich kostenlose Projektquota verwenden; keine Billing- oder Tarifänderung. |
| https://firebase.google.com/docs/test-lab/migrate-faq (Stand 18.11.2026) | Test Lab bis 30.09.2027; Android Device Streaming bleibt. Developer Device Platform benötigt aktiviertes Billing. | Die allgemein kostenlose Spark-Angabe gestattet keine Billing-Aktivierung. Ohne kontospezifische Einordnung kein Wechsel zur Developer Device Platform. |
| https://webkit.org/tracking-prevention/ | Script-Speicher einschließlich IDB/SW/Cache unterliegt dem Siebentagefall ohne Websiteinteraktion; Klick/Tap/Tastatur zählt, Scrollen nicht. Home-Screen-Webapps besitzen eine Ausnahme und von Safari isolierte Daten. | Browser und installierte Webapp getrennt beobachten. Native persistente Profile, reale Tage und Interaktionsprotokoll erforderlich. Linux-WebKit/Uhrverstellung ersetzen das nicht. |

## Kleinster entscheidender Versuch bei neuem Zugang

1. **Konto und Zeit:** vorhandene autorisierte Sitzung, eindeutiges Projekt, Plan, Restquota, tatsächliche Geräte-ID und Reservierungsdauer belegen. Abbruch bei erforderlicher Kontoerstellung, Tarif-/Billing-Aktivierung, Rechteausweitung oder nicht belegtem kostenlosem Kontingent.
2. **Steuerbarkeit vor Offline:** am entbehrlichen Gerät klären, ob ADB-/Laborsteuerkanal unabhängig vom Internetzugang des Geräts funktioniert und wie die Wiederverbindung zulässig ausgelöst wird. Kein Netzwerk abschalten, bevor dies belegt ist. Abbruch bei Steuerverlust ohne gesicherten Wiederherstellungsweg.
3. **PWA/Prozess:** regulär installieren, Standalone-Modus und Package/Prozess identifizieren, kontrolliertes Prozessende nachweisen, isolierten Offline-Neustart und Wiederverbindung einmal prüfen. Fixture-Summen vor/nachher identisch. Jeder fehlende Pflichtpunkt verwirft den Kandidaten für die 30 Starts.
4. **Messreihe:** identische 10.000er-Fixture und bekannte Referenz/Kandidat; je fünf Kalt/Warm/Offline, insgesamt 30 Starts. Ausgewogene Reihenfolge, identische Gerätebedingungen und Messendpunkt, Einzelwerte, Median/Streuung, Prozess-/Netzzustand und Finanzbestand dokumentieren.
5. **Recovery:** zweites getrenntes physisches Gerät B, verschlüsselte Datei von A über kontrollierten Transfer, normaler Restore-Dialog, kanonischer Bestand inklusive Revisionen/Historie/Summen und Prozessneustart prüfen. Erlaubtes reales OS-Bereinigungsereignis ist separat mit Auslöser/Systembefund/Auswirkung zu beobachten. Manuelles Löschen, Laborreset oder DB-Testcode erfüllt es nicht.
6. **Safari:** erst nach Erhalt eines nativen dauerhaften Profils Ausgangsbestand+Backup erfassen, Browser und Home-Screen-Fall getrennt festhalten, reale Nutzungs-/Interaktionstage protokollieren und spätere Speicher-/Recoverybeobachtung sichern. Ohne eingerichtetes Profil gibt es keinen laufenden Zeitversuch.

## Blockerregister

| Paket | Fehlendes Kriterium / vorhandene Evidenz | Hypothese und entscheidender Versuch | Ergebnis / Abbruch / Trigger |
| --- | --- | --- | --- |
| #177/#256 | Physische 30-Start-Messung; AVD-Vorprüfung ist bereits vorhanden. | Vorhandenes kostenloses Remote-Kontingent könnte Gerät A tragen; zunächst Kontoquota und PWA/Offline-Steuerfähigkeit prüfen. | Heute kein physischer Endpunkt oder Kontingent nachgewiesen. Kandidat endet vor Messung. Trigger: bereits autorisierte Reservierung mit kostenlosen Minuten und erfülltem Fähigkeitstest. |
| #44/#254 | Physisches A/B und reales OS-Speicherbereinigungsereignis. | Gerät A aus Performance plus getrenntes B könnte Transfer erlauben; erst nichtdestruktiver Restore, Eviction getrennt. | Kein A/B verfügbar; kein OS-Ereignis beobachtet. Trigger: zwei geeignete physische Geräte; für Eviction geeignetes Gerät/belegbares Ereignis. |
| #298 | Native persistente Safari-Zeitreihe. | Erhaltenes Profil würde realen Zeitfall ermöglichen. | Linux ersetzt Profil nicht. Nicht eingerichtet, nicht laufend. Trigger: bereits autorisiertes dauerhaftes natives Profil. |

Paketstand durch diese Untersuchung unverändert. Eine Methodenvorbereitung ist keine Geräteabnahme.


## Präzisierung der Safari-Zählung

Der aktuelle WebKit-Überblick nennt sieben Tage ohne Interaktion und die Ausnahme samt Speicherisolation für Home-Screen-Webapps. Der verlinkte ursprüngliche [WebKit-Auslieferungsbeleg vom 24.03.2020](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/) präzisiert die Zählung als sieben **Safari-Nutzungstage** ohne Interaktion auf der Website. Daher ist ein bloßes Warten über sieben Kalendertage kein vollständiges Versuchsprotokoll: reale Nutzungstage des Browsers und das Ausbleiben von Klick/Tap/Tastatureingaben auf FolioLab sind gesondert zu dokumentieren. Der spätere tatsächliche Speicherzustand und Recovery bleiben beobachtungspflichtig. Eine installierte Home-Screen-Webapp darf nicht als derselbe Browserfall ausgegeben werden. Kein Profil und kein Zeitversuch wurden hier eingerichtet.
