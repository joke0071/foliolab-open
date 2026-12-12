# Karte 6 · Geldfluss zwischen zwei Xetra-Sitzungen

Lokale Gegenprobe auf `cd6e476` (SW499). Alle Kurse, Konten und Buchungen sind synthetisch. Die VWCE-Referenz enthält genau zwei Xetra-Sitzungen in EUR, Freitag, 27.11.2026 mit 200 und Montag, 30.11.2026 mit 240. Im angezeigten Vergleich starten beide Reihen am Freitag auf 100. Der Referenzindex endet am Montag auf 120.

| Fall am Samstag, 28.11.2026 | Soll und beobachtetes Verhalten |
| --- | --- |
| Externe Eröffnungsgutschrift von 50 EUR am belegten Tagesende | Der Portfoliowert steigt am Samstag von 110 auf 160 EUR. Ein separat datierter synthetischer Kryptokurs belegt den bewerteten Altbestand. Am Montag stehen 176 EUR. Die Verkettung `100 × (110 / 100) × (176 / 160) = 121` berücksichtigt die Gutschrift am Buchungstag genau einmal. Der Abstand zur Referenz beträgt **+1 Prozentpunkt**. Im Diagramm erscheinen nur die gemeinsamen Anker Freitag und Montag. |
| Externe Einzahlung von 50 EUR ohne Samstagsbewertung der gehaltenen Xetra-Position | Die Einzahlung bleibt am 28.11.2026 gebucht. Freitag und Montag haben Einzelbewertungen. Dazwischen meldet FolioLab die unvollständige Geldflussgrenze am Samstag. Diagramm und Renditeabstand bleiben ausgeblendet. |
| Interner EUR-Transfer von 10 EUR zwischen vollständig enthaltenen Konten | Beide zugeordneten Beine tragen das Samstagsdatum. Die Geldkonten zeigen 10 und 10 EUR. Der externe Geldfluss beträgt null. Der Anstieg von 100 auf 126 stammt vollständig aus der synthetischen Position. Der Vergleich endet am gemeinsamen Montag bei 126 zu 120, also **+6 Prozentpunkten**. |

Der bestehende Vertrag akzeptiert für die exakte Rechnung die ausdrücklich belegte Eröffnung zum Tagesende und die vollständige Bewertung der Geldflussgrenze. Für gewöhnliche Einzahlungen ohne Grenzbewertung bleibt die genaue Ausführungszeit offen. Die Kursanker stammen ausschließlich aus den beiden belegten Xetra-Sitzungen. Der Prüffall betrifft ein Wochenende. Bei `PriceReturn` bleibt die Anzeige auf den belegten Zeitraum beziehungsweise die datierte Lücke beschränkt.

[Node-Test](../../tests/ap46-weekend-flow.test.mjs) · [Browserprüfung über Verlauf → Benchmark → Referenz importieren](../../tests/browser-ap46-weekend-flow.mjs)
