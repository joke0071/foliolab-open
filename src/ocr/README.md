## Historisches OCR-Verzeichnis

Seit [SW649](https://github.com/joke0071/foliolab-open/pull/749) enthält dieses Verzeichnis nur [LICENSE](LICENSE), [NOTICE.txt](NOTICE.txt) und diese README. Die vier Laufzeitdateien (5.067.970 Bytes), der Loader und der separate Cache wurden entfernt. FolioLab führt keine lokale Texterkennung mehr aus.

Die gemeinsame geschützte OpenAI-Schnittstelle für Screenshots ist noch deaktiviert. Manuelle Eingabe, CSV-Import und Wiederherstellung bleiben verfügbar. Den geplanten Ablauf und die offenen Prüfungen beschreibt die [Roadmap](../../docs/KONSOLIDIERTE_ROADMAP.md#geplante-bildanalyse).

### Herkunft der früheren Dateien

* [Tesseract.js-core 6.1.2](https://github.com/naptha/tesseract.js-core/tree/3d12e9b2d4e0e9e64bd0793e2c55b2d8f6404884) lieferte die unveränderten Dateien `tesseract-core-lstm.js` und `tesseract-core-lstm.wasm`. Beide stimmen mit dem [npm-Archiv](https://registry.npmjs.org/tesseract.js-core/-/tesseract.js-core-6.1.2.tgz) überein (Integrität `sha512-pv4GjmramjdObhDyR1q85Td8X60Puu/lGQn7Kw2id05LLgHhAcWgnz6xSdMCSxBMWjQDmMyDXPTC2aqADdpiow==`).
* Das deutsche Modell war eine Ganzzahlkonvertierung von [tessdata_best](https://github.com/tesseract-ocr/tessdata_best/tree/e12c65a915945e4c28e237a9b52bc4a8f39a0cec). Das Ergebnis ist bytegleich mit der entpackten Datei `4.0.0_best_int/deu.traineddata.gz` aus [@tesseract.js-data/deu 1.0.0](https://registry.npmjs.org/@tesseract.js-data/deu/-/deu-1.0.0.tgz) (Integrität `sha512-3ter1p2gFAiCd5CMC+PodZ9YY2UDomkKj+ytlKeeZqOUmhLx1SDnYPf5zog0g5MBbxYveW+8omI3PUflqHfZ4Q==`).
* Für Core, Tesseract und Sprachmodell gilt Apache-2.0. Bei Weitergabe die [Lizenz](LICENSE) und die [Hinweise zu Konvertierung und eingebundenen Bibliotheken](NOTICE.txt) beilegen.
