# PlanetSim

PlanetSim untersucht, wie aus den Ausgangsbedingungen eines Himmelskörpers eine Landschaft entsteht. Wie verändert sich das Relief, wenn der Mantel abkühlt? Was bleibt von einem Lavastrom nach einem späteren Einschlag übrig? Wie lässt sich derselbe Ort vom Orbit bis knapp über dem Boden darstellen?

[Entwicklungsgeschichte](docs/entwicklung.md) · [Architektur](docs/architektur.md) · [Modellvergleiche](docs/vergleich.md)

## Zwei Entwicklungsstränge

| Bereich | Schwerpunkt | Technik |
| --- | --- | --- |
| [Planetentechnologie](native/) | Innerer Aufbau, Wärmegeschichte, Tektonik, Vulkanismus, Abfluss und Sedimente. Die Zeitleiste zeigt denselben Ort in verschiedenen Epochen. | C++17, C, Direct3D 11, HLSL, Windows x64 |
| [PlanetSim und Forge3D](web/) | Planetenprofile, Gelände, Gasplaneten, Sternphysik, Wetter und volumetrische Wolken. Der Editor verbindet die Modelle mit Inspektoren und dem Wolkenlabor. | JavaScript, Web Worker, Three.js, WebGL2, GLSL |

Beide Anwendungen werden getrennt gebaut. Ein Seed ist innerhalb eines Modellstands reproduzierbar. Zwischen den beiden Generatoren bezeichnet dieselbe Zahl unterschiedliche Welten.

## Ein Ort in drei Epochen

Im nativen Modell lässt sich eine Region über ihre geologische Geschichte verfolgen. Für Seed `1098232` liegt der Messpunkt bei 7,7085° S und 115,3110° W. Die Höhe bezieht sich auf den mittleren Radius der Welt.

| Alter | Höhe | Befund am Messpunkt |
| ---: | ---: | --- |
| 459 Mio. Jahre | −2.441 m | Keine lokale Ablagerung im Schichtprofil |
| 481 Mio. Jahre | −472 m | Rund 1.902 m Lava wurden abgelagert |
| 875 Mio. Jahre | −3.706 m | Die Bilanz enthält zusätzlich 463 m Auswurfmaterial |

Die Höhe sinkt im letzten Abschnitt trotz zusätzlicher Ablagerung. Um diese Entwicklung zu erklären, muss man auch die Bewegung des Untergrunds und den Aushub betrachten. Der [Messdatensatz](native/reference/Zeitvergleich.csv) allein trennt diese Beiträge noch nicht vollständig auf. Die Berechnung steht in [planet.cpp](native/src/planet.cpp).

## Einstieg in die Entwicklung

- [Nativer Build und Selbsttests](native/README.md#build) · [Fachprogramme und Datenquellen](native/QUELLEN.md)
- [Web-Build und Browsertests](web/README.md) · [Wolkenlabor](web/src/weather/lab.js)
- [Offene technische Fragen](docs/entwicklung.md#offene-fragen) · [Änderungen prüfen](CONTRIBUTING.md)

Der Hauptzweig enthält Quellcode, Build-Werkzeuge und Referenzdaten. Ausführbare Fassungen sind für separate Releases vorgesehen.
