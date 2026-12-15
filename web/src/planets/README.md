# Planetenerzeugung und Oberfläche

[genesis.js](genesis.js) läuft im Editor. Aus dem Seed und den vorgegebenen Randbedingungen erzeugt `PlanetGenesis` ein Profil. Im Viewer wird das Gelände entlang einer Richtung auf der Kugel ausgewertet.

| Datei | Aufgabe |
| --- | --- |
| [math.js](math.js) | Mathematische Hilfen im Viewer. Der Editor lädt eine [eigene Fassung](../forge/math.js). |
| [regions.js](regions.js) | Großregionen, geologische Provinzen, Landschaftszonen und deren Relief. |
| [environment.js](environment.js) | Ortsfeste Klima- und Abflussfelder als Grundlage für Biome. |
| [materials.js](materials.js) | Optische Materialeigenschaften geologischer Oberflächen. |
| [landscape.js](landscape.js) | Standorte für Vegetation und weitere Landschaftsdetails. |
| [tessellation.js](tessellation.js) | Lokale Verfeinerung des bestehenden Geländes mit Anschluss an gröbere Ränder. |
| [magnetism.js](magnetism.js) | Planetare Magnetfelder. Die Darstellung der Messgrößen findet sich im [Inspektor](../forge/magnetism.js). |

Für Vergleiche bei verschiedenen Kamerahöhen dieselbe Koordinate und denselben Modellstand verwenden. Der [Modelltest](../../tests/model/referenz.cjs) enthält auch Abfragen an den Polen.
