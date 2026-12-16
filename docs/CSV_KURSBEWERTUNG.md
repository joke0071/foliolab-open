# CSV-Import und Bewertung

## Datenfluss

1. Der bestehende Dateidialog dekodiert und erkennt die Formate lokal. Der gemeinsame Planer prüft Quellidentität, Gegenbelege, Eröffnungsgrenzen und Abhängigkeiten. Erst die Bestätigung speichert Anbieter, Konten, Buchungen und Undo atomar mit Revisionsprüfung.
2. Das Journal liefert Tagesmengen und FIFO-Lots. Ein zurückgestellter Geldbeleg kann trotz gebuchter Einzahlung einen unbekannten Kontostand hinterlassen. Der Journalteilbetrag bleibt lesbar. Ohne Nachweis bleibt der betroffene Gesamtwert offen. Ein ausgeglichener Bestand verschwindet nur bei belegtem Journalverlauf aus der aktiven Liste.
3. Nach erfolgreichem Speichern liest die App die importierten Positionen aus dem bestätigten Stand. Die Zuordnung nutzt dieselben lokalen Referenzen und Verzeichnisse wie die Positionsanlage. Sie verändert weder Buchungsschlüssel noch vorhandene Lots. Ältere Portfolios erhalten diese Sicht beim Öffnen ohne erzwungene Neuspeicherung. Bereits bestätigte eigene Kursreihen behalten ihre Identität.
4. Bei eingeschalteter Aktualisierung über HTTPS erhalten vorhandene Quellen öffentliche Instrumentenkennungen oder Währungspaare. Der Abruf verwendet feste Zeitfenster. Beträge, Kaufdaten, CSV-Inhalte, Bestände, Wallet-Adressen und Konten sind keine Eingaben der Kursabfragen. Das bestehende Intervall begrenzt automatische Anfragen über einen lokalen Zeitstempel mit Prüfsumme im Marktdaten-Cache. Unterbrochene oder veraltete Antworten ändern den bestätigten Datenstand nicht.
5. Die Leseansicht verbindet belegte Tagesmengen und Kurse. Positionen mit positivem Bestand benötigen einen aktuellen Preis. Für geschlossene Bestände werden nur belegte Haltetage im unterstützten Fenster berücksichtigt. Ein fehlender Tagesschluss oder Referenzkurs bleibt offen. Die bestehende Periodenauswertung verarbeitet nur zulässige Bewertungen und externe Kapitalflüsse. Die Anzeigeinterpolation bleibt davon getrennt.

## Öffentliche Referenzen

`node tools/asset-registry.mjs` erzeugt die sortierte Referenz aus den gemeinsamen öffentlichen Modulen, prüft die Rückauflösung und schreibt JSON auf die Standardausgabe. Der Generator benötigt keine Portfolio-Dateien und keinen Netzzugriff. Neue geprüfte Zuordnungen werden an ihrer gemeinsamen Quelle gepflegt. Die Suche akzeptiert eine WKN nur bei eindeutigem ISIN-Treffer. Abweichende Börsen, Währungen und konkurrierende Notierungen erfordern eine Prüfung unter **Positionen**. Ein Referenzhandelsplatz ist kein Beleg für den tatsächlichen Ausführungsort.

| Xetra in EUR | WKN | ISIN |
| --- | --- | --- |
| [VWCE](https://live.deutsche-boerse.com/en/etf/vanguard-ftse-all-world-ucits-etf-usd-accumulating) | A2PKXG | IE00BK5BQT80 |
| [XDEM](https://live.deutsche-boerse.com/etf/xtrackers-msci-world-momentum-ucits-etf-1c) | A1103G | IE00BL25JP72 |
| [XDEQ](https://live.deutsche-boerse.com/en/etf/xtrackers-msci-world-quality-ucits-etf-1c) | A1103D | IE00BL25JL35 |
| [5MVL](https://live.deutsche-boerse.com/en/etf/ishares-edge-msci-em-value-factor-ucits-etf-usd-acc/price-history/price-history-bid-ask) | A2JJAQ | IE00BG0SKF03 |

[IS3N](https://live.deutsche-boerse.com/en/etf/ishares-core-msci-em-imi-ucits-etf-usd-acc?mic=XETR) gehört zu IE00BKM4GZ66 und A111X9. Die Zuordnung zu 5MVL bleibt auch bei einem fehlerhaften lokalen Verzeichnis gesperrt. Die Identitätsprüfung schaltet keine zusätzliche Kursquelle frei.

Die Krypto-Referenz nutzt den bestehenden Katalog und eigenständige IDs für [Lido Staked Ether](https://www.coingecko.com/en/coins/lido-staked-ether), [BENQI Liquid Staked AVAX](https://www.coingecko.com/en/coins/benqi-liquid-staked-avax) und [Sonic](https://www.coingecko.com/en/coins/sonic). Bei Sonic genügt ein einzelnes S ohne bestätigten Namen oder ID nicht. Zusätzliche öffentliche Einträge sind [Algorand](https://www.coingecko.com/en/coins/algorand) und [VeChain](https://www.coingecko.com/en/coins/vechain). Die App leitet keinen Preis durch Gleichsetzen mit einem anderen Token ab. Bei einer unbekannten Kennung kommt nur ein eindeutiger Katalogtreffer mit passendem Namen oder bereits gewählter ID infrage. Die App ruft dafür den öffentlichen Katalog ab und sucht lokal.

## Abdeckung und Grenzen

- Für ETFs gelten die bestehenden Freigaben und konfigurierten Quellen. Fehlt eine geeignete Quelle, können eigene lokale Kurse verwendet werden. Die [Yahoo-Nutzungsbedingungen](https://legal.yahoo.com/us/en/yahoo/terms/otos/index.html) verlangen für eine automatisierte Erhebung eine vorherige ausdrückliche Erlaubnis. Es gibt hier keinen zusätzlichen Yahoo-Abruf und keinen neuen Proxy.
- Krypto-Preise kommen über den vorhandenen CoinGecko-Zugang. Der automatische Verlauf verwendet das 365-Tage-Fenster und berücksichtigt für den Vortag nur den UTC-Mitternachtspunkt. Fehlende ältere Kurse erfordern eine zulässige lokale Kursreihe. Der aktuelle Kurs kann von einem Tagesabschluss abweichen.
- Fremdwährungsguthaben und bestätigte lokale Wertpapierkurse in Fremdwährung verwenden je Währung gemeinsam die vorhandene [Frankfurter-Schnittstelle](https://frankfurter.dev/v1/). Historische Umrechnungen der automatischen Reihe erfordern ein passendes Referenzdatum. Auch ohne zugehöriges Fremdwährungskonto erhält eine lokale Kursreihe nur Umrechnungen mit passendem Referenzdatum. Eine aktuelle Umrechnung ergänzt keine fehlende Abrechnung im Journal. Der automatische Abruf von Wertpapierkursen bleibt auf bestätigte EUR-Notierungen beschränkt.
- Die bestehenden Anbieter-Caches und Kontingente bleiben erhalten. Ergänzende Reihen gelten für die Sitzung. Die [CoinGecko-Lizenzhinweise](https://support.coingecko.com/articles/1043089972-what-are-the-differences-between-commercial-and-custom-licenses) gewähren keine pauschale dauerhafte Speicherung für alle Zugangsarten. Die App übernimmt keine Einwilligung zur dauerhaften Ablage. Der bestehende lokale Kursimport und die ausdrückliche Rechtebestätigung bleiben verfügbar.
- Die Regressionsproben verwenden erfundene Buchungen und simulierte Kursantworten. Sie prüfen Identität, Kontostand, Tageswerte, Fehler und Undo. Sie belegen keine Verfügbarkeit, Lizenz oder vollständige Kursabdeckung eines konkreten Anbieterzugangs.

## Tagesrechnung für importierte Bestände

Die Zeitachse reicht vom ersten belegten Tag bis zum heutigen UTC-Datum. Sie verwendet die vorhandene Mengenhistorie und die FIFO-Lots an den Buchungstagen. Ein Tag ohne Bewegung übernimmt den belegten Einstand. Für den Marktwert braucht er weiterhin eigene Kurs- und Wechselkursbelege. Vollständig geschlossene Positionen liefern keine künstliche Nullkurve, wenn die offenen Positionen unbewertet sind.

In **Verlauf** zeigt die bestehende Abdeckungsansicht für das gewählte Ende die gebuchten Nettozuflüsse seit Beginn, den FIFO-Einstand der Anlagen und den Buchgewinn. Interne Umbuchungen liefern keine neuen Einzahlungen. Eine unbewertete Außenbewegung lässt die Kapitalsumme offen. Fehlende Kosten einzelner Lots verhindern die vollständige Gewinnangabe, lassen aber einen unabhängig belegten Marktwert bestehen. Der Anteil einer Position setzt einen belegten positiven Portfoliowert voraus.

Die Tageswerte werden aus dem lokalen Journal und den zulässigen Kursreihen neu aufgebaut. Die App verwendet ihren bestehenden Anzeigecache, der auch Tageswechsel, Kursreihen und FX-Belege berücksichtigt. Sie schreibt dafür weder eine zweite Buchungshistorie noch ungeprüfte Anbieterwerte in ein Backup. Die bereits vorhandene Renditerechnung und die lokalen Benchmarks arbeiten auf ihrem jeweiligen belegten Zeitraum. Automatische Vollreihen für Benchmarks bleiben an die bestehenden Rechte- und Abdeckungsnachweise gebunden.
