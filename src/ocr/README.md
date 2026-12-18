## Lokale Texterkennung

Erst bei der Bildauswahl lädt FolioLab die vier Laufzeitdateien von derselben Installation (5.067.970 Byte unkomprimiert, ca. 4,83 MiB). Der eigene Worker `read-image.js` steht unter der [Projektlizenz](../../LICENSE). Bilder, erkannter Text und Dateinamen werden nicht im Service-Worker-Cache gespeichert. Nach erfolgreichem Laden mit aktivem Service Worker funktioniert die Erkennung auch offline, solange die Dateien im aktuellen Cache verfügbar sind. Ohne Dateien, Worker oder WebAssembly bleiben Bildansicht und manuelle Eingabe verfügbar.

### Herkunft und Weitergabe

* [Tesseract.js-core 6.1.2](https://github.com/naptha/tesseract.js-core/tree/3d12e9b2d4e0e9e64bd0793e2c55b2d8f6404884) liefert die unveränderten Dateien `tesseract-core-lstm.js` und `tesseract-core-lstm.wasm`. Beide stimmen mit dem [npm-Archiv](https://registry.npmjs.org/tesseract.js-core/-/tesseract.js-core-6.1.2.tgz) überein (Integrität `sha512-pv4GjmramjdObhDyR1q85Td8X60Puu/lGQn7Kw2id05LLgHhAcWgnz6xSdMCSxBMWjQDmMyDXPTC2aqADdpiow==`).
* Das deutsche Modell ist eine Ganzzahlkonvertierung von [tessdata_best](https://github.com/tesseract-ocr/tessdata_best/tree/e12c65a915945e4c28e237a9b52bc4a8f39a0cec). Das Ergebnis ist bytegleich mit der entpackten Datei `4.0.0_best_int/deu.traineddata.gz` aus [@tesseract.js-data/deu 1.0.0](https://registry.npmjs.org/@tesseract.js-data/deu/-/deu-1.0.0.tgz) (Integrität `sha512-3ter1p2gFAiCd5CMC+PodZ9YY2UDomkKj+ytlKeeZqOUmhLx1SDnYPf5zog0g5MBbxYveW+8omI3PUflqHfZ4Q==`).
* Für Core, Tesseract und Sprachmodell gilt Apache-2.0. Bei Weitergabe die [Lizenz](LICENSE) und die [Hinweise zu Konvertierung und eingebundenen Bibliotheken](NOTICE.txt) beilegen.

### Reproduktion des Modells

Im leeren Arbeitsverzeichnis mit Tesseract 5.5.0 ausführen. Die Konvertierung verändert die Arbeitskopie.

```sh
curl -fLO https://raw.githubusercontent.com/tesseract-ocr/tessdata_best/e12c65a915945e4c28e237a9b52bc4a8f39a0cec/deu.traineddata
echo '8407331d6aa0229dc927685c01a7938fc5a641d1a9524f74838cdac599f0d06e  deu.traineddata' | sha256sum -c - &&
  combine_tessdata -c deu.traineddata
```

Die Prüfsummen der drei ausgelieferten Fremddateien prüft `node --test tests/setup-ocr-assets.test.mjs` im Projektverzeichnis.
