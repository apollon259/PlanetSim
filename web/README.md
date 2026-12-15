# PlanetSim für WebGL2

[Weg durch die Web-Quellen](src/) · [Architektur](../docs/architektur.md)

Forge3D verwaltet Szene, Auswahl und Inspektoren. Der eingebettete Viewer berechnet und zeichnet die ausgewählte Welt. Beide laufen in eigenen Dokumenten. Die Reihenfolge der Skripte ergibt sich aus den Vorlagen für [Forge3D](src/forge/index.html.in) und [Viewer](src/viewer/index.html.in).

## Lokaler Build

Aus diesem Verzeichnis mit Python ab 3.9 ausführen.

```sh
python tools/build.py
```

Die lokale Datei `dist/PlanetSim.html` in einem WebGL2-Browser öffnen. Über **Ansicht → PlanetSim Viewer** zur Simulation wechseln. **Ansicht → Wolkenlabor** startet mit einem vorbereiteten Feld. Ein Webserver ist dafür entbehrlich.

Der [Build](tools/build.py) setzt die mit doppelten geschweiften Klammern markierten Quelldateien ein. Er baut zuerst den Viewer und bettet ihn als Base64 in die Editor-Vorlage ein. Einige JavaScript- und GLSL-Dateien sind Fragmente, die im Kontext des umgebenden Skripts kompiliert werden. Zum Beispiel bindet [atmosphere.js](src/weather/atmosphere.js) den [Wolkenshader](src/weather/clouds.glsl) ein. Änderungen gehören nach `src/`. Ein erneuter Build überschreibt nur die lokale Ausgabe.

## Tests

Nach dem Build vergleicht Node.js die generierten Profile mit den [Referenzwerten](tests/model/Referenzwerte.json). Die Browserprüfungen benötigen zusätzlich Microsoft Edge und Playwright. Lokal geprüft unter Windows mit Node.js 24.

```sh
node tests/model/referenz.cjs
npm ci --prefix tests/browser
node tests/browser/planet-clouds.cjs
node tests/browser/cloud-lab.cjs
```

| Prüfung | Was ein erfolgreicher Lauf belegt |
| --- | --- |
| [Modellvergleich](tests/model/referenz.cjs) | Reproduzierbare Ergebnisse für zwei Seeds, vier Geländepunkte, zwei Gasprofile und 14 Sternprofile. Die bekannte Ablehnung beider Testprofile im Forge-Kern ist im Vergleich enthalten. |
| [Wetter und Shader](tests/browser/planet-clouds.cjs) | Numerische Prüfungen der Dichte, des Lichts und der zeitlichen Interpolation sowie Übergabe eines laufenden Wetterfelds an WebGL2. |
| [Wolkenlabor](tests/browser/cloud-lab.cjs) | Wechsel zwischen Labor, Editor und Viewer, eingefrorene Zeit und Übernahme der Einstellungen. Vergleichsbilder landen lokal in `artifacts/`. |

Beide Browsertests verwenden SwiftShader. Sie messen keine Bildrate auf einer Grafikkarte. Die visuelle Beurteilung der Wolkenformen bleibt ein eigener Arbeitsschritt.

## Fremdcode

Die bestehenden Three.js-Einbindungen der beiden Dokumente liegen separat in [vendor/three](vendor/three/). Für die Wolkendarstellung wurden Verfahren aus [Meteoros](https://github.com/AmanSachan1/Meteoros/blob/63d1e22a05ea9cc01d95a8d32a0bd48e90eb2368/src/CloudScapes/shaders/cloudRayMarch.comp) angepasst. Lizenzhinweise zu [Three.js](licenses/Three.js-MIT.txt) und [Meteoros](licenses/Meteoros-LICENSE.txt).
