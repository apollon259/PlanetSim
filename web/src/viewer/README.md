# PlanetSim-Viewer

Über die [Vorlage](index.html.in) werden die Fachmodelle geladen. [main.js](main.js) verbindet die Modelle mit Kamera, Renderablauf und Werkzeugen. Hier wird auch das [Wolkenlabor](../weather/lab.js) eingebunden. [main.css](main.css) und [embedded.css](embedded.css) steuern die Darstellung im eingebetteten Fenster.

## Verbindung zu Forge3D

[contract.js](contract.js) meldet dem Editor, welches System für welche Daten zuständig ist. Die Schnittstellen sind nach Aufgabe getrennt.

| Schnittstelle | Zuständigkeit |
| --- | --- |
| [surface.js](surface.js) | Zustand der Planetenoberfläche |
| [terrain.js](terrain.js) | Nahgeometrie, Tessellation und Drahtgitteransicht |
| [atmosphere.js](atmosphere.js) | Einstellungen der Atmosphäre im Editor |
| [lighting.js](lighting.js) | Beleuchtung und Sonnenstand |

Die eigentliche Berechnung der Atmosphäre steht in [weather/atmosphere.js](../weather/atmosphere.js). Für eine Änderung der Beleuchtungsparameter im Editor ist dagegen [lighting.js](lighting.js) der Einstiegspunkt.
