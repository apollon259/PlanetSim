# StarSim

Die [Viewervorlage](../viewer/index.html.in) lädt die Sternmodelle vor der Darstellung. Für einen konkreten Stern beginnt der Weg bei `StarSimEngine.generate`.

| Datei | Aufgabe |
| --- | --- |
| [physics.js](physics.js) | Sternprofile aus Seed, Masse, Alter und Metallizität. |
| [structure.js](structure.js) | Radiales Strukturmodell mit hydrostatischem Gleichgewicht, Energieerzeugung und Energietransport. |
| [magnetism.js](magnetism.js) | Entwicklung des Magnetfelds. Die Vorlage verwendet dieselbe Quelle als Skript und als Worker-Quelltext. |
| [weather.js](weather.js) | Lokale Magnetfeldverläufe, räumliche Dichtefelder und zeitliche Entwicklung aktiver Regionen. |
| [plasma.glsl](plasma.glsl) | Abtastung des Plasmavolumens entlang eines Sichtstrahls. |
| [renderer.js](renderer.js) | Verbindet die Sternansicht mit den Modellzuständen und bindet Wetter- und Shadercode ein. |

Der [Profiltest](../../tests/model/referenz.cjs) prüft Masse, Radius und effektive Temperatur für zwei Seeds je Spektralklasse. Die Form einer Protuberanz oder ihre zeitliche Entwicklung lässt sich aus diesem Test allein nicht beurteilen.
