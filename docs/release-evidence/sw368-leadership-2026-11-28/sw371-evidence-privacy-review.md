# Datenschutzreview der SW371-Textbelege

Geprüft wurden exakt 37 `production*.log` (zusammen 113.757 Bytes) und `live/report.json` (113.036 Bytes) aus Originalartefakt `15287033717`, insgesamt 38 Dateien/226.793 Bytes. Kein separater Artefaktdownload; vorhandenes Original-ZIP gelesen. Dateiweise Hashes im gleichnamigen JSON-Review.

In diesen Texten wurden keine tatsächlichen Zugangsdaten, privaten Original-Konto-/Walletzuordnungen oder Mailadressen identifiziert. Die 168 zunächst auffälligen Base58-Formtreffer sind sämtlich exakt die verifizierte Main-Commitkennung: einmal das SHA-Feld, 167-mal der Release-Prüfparameter. Es sind keine daraus abgeleiteten Walletadressen.

`live/report.json` enthält 167 rohe Antwort-Metadatensätze unter `assetResponses`, ausschließlich für die lokale Runnerorigin. Deshalb wird dieser Report **vor Veröffentlichung durch Root** ausdrücklich bereinigt: das gesamte `assetResponses`-Feld wird entfernt; `assetHashes`, Prüfgruppen, Scans und Resultat bleiben erhalten. Im Manifest werden Original- und Projektionshash, beide Größen sowie die konkrete Transformation getrennt ausgewiesen. Die 37 geprüften Logs bleiben bytegleich. Das Original-ZIP bleibt temporär lokal beziehungsweise im ursprünglichen CI-Artefakt und wird nicht in Git veröffentlicht.

Die öffentlich vorgesehene Projektion darf nicht als byteidentisches Original bezeichnet werden. Root prüft vor Upload den tatsächlichen Diff und die Hashes. Dieser Review bestätigt den geprüften Ausgangsbestand und bewertet die geplante vollständige Entfernung der Rohantwort-Metadaten; er behauptet nicht, dass diese Transformation bereits ausgeführt wurde. Keine Liveauth- oder Paketabnahme aus dem Datenschutzreview abgeleitet.
