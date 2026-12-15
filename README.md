# PlanetSim

**PlanetSim ist eine Engine in Entwicklung, die Planeten, Monde und Sterne prozedural erzeugt, ihre Entwicklung simuliert und sie in Echtzeit darstellt.** Sie soll als wiederverwendbare technische Grundlage für Weltraumspiele und interaktive Simulationen dienen.

[Architektur](docs/architektur.md) · [Entwicklungsgeschichte](docs/entwicklung.md) · [Modellvergleiche](docs/vergleich.md) · [Build und Tests](CONTRIBUTING.md)

## Was die Engine leisten soll

Ein Flug aus dem Orbit bis zur Oberfläche soll eine zusammenhängende Welt zeigen. Aus der Ferne sind Kontinente, Gebirge und Wettersysteme erkennbar. Beim Anflug werden Täler und einzelne Wolken sichtbar. Am Boden soll die Engine für denselben Ort Auskunft über Höhe, Gestein, Schichtfolge und Wetter geben können.

Die zentrale Idee ist, dass **Simulation, Darstellung und spätere Spielsysteme dieselben Daten nutzen**. Wenn ein Vulkan eine Region verändert, soll die Lava im Gelände sichtbar sein, als Ablagerung im Untergrund erhalten bleiben und sich von einer Anwendung über die Engine abfragen lassen.

## Wie eine Welt entsteht

**Ausgangsbedingungen.** Ein Seed macht eine Welt innerhalb eines Modellstands reproduzierbar. Masse, Zusammensetzung, Alter, Umlaufbahn und Zentralstern bestimmen die Bedingungen, unter denen sie sich entwickelt. So können zwei Gesteinsplaneten derselben Klasse sehr unterschiedliche Landschaften und Atmosphären besitzen.

**Wechselwirkungen.** Im nativen Modell beeinflusst die Wärmegeschichte des Mantels die Beweglichkeit der Kruste und den Vulkanismus. In der Web-Anwendung bestimmen unter anderem Temperatur, Druck und Feuchtigkeit, wo Wolken entstehen. Wind transportiert das Kondensat, aus dem der Renderer das sichtbare Volumen berechnet.

**Zeit und Maßstab.** Sternaktivität und Wetter verändern sich mit der Simulationszeit. Die geologische Entwicklung lässt sich über einzelne Epochen verfolgen. Beim Zoomen verfeinert der Renderer das Gelände in Kameranähe. Damit können langsame Prozesse und schnelle Kamerabewegungen mit unterschiedlichen Zeitschritten arbeiten.

## Was heute im Repository steckt

PlanetSim wird in zwei eigenständig ausführbaren Anwendungen entwickelt. Sie haben unterschiedliche Schwerpunkte und jeweils ein eigenes Datenmodell. Die Zusammenführung zu einer gemeinsamen Engine steht noch aus.

| Entwicklungsbereich | Heutiger Funktionsumfang | Technik |
| --- | --- | --- |
| [Native Planetentechnologie](native/) | Gesteinsplaneten, Supererden, Wasser- und Eiswelten sowie Monde. Berechnet Innenaufbau, Wärmehaushalt, geologische Entwicklung und lokale Schichtfolgen. | C++17, Direct3D 11, HLSL |
| [PlanetSim und Forge3D](web/) | Planetengenerator, 3D-Editor, Gelände, Atmosphäre, Wetter und volumetrische Wolken. Inspektoren und Wolkenlabor machen Modellzustände direkt untersuchbar. | JavaScript, Web Worker, Three.js, WebGL2, GLSL |
| [GasPlanetSim](web/src/gas/) | Berechnet die obere Atmosphäre von Gasplaneten mit Druckprofilen, Kondensation und Jetstreams. | JavaScript, WebGL2 |
| [StarSim](web/src/stars/) | Modelliert Hauptreihensterne der Klassen O bis M mit Rotation, Magnetfeldern, zeitabhängigen aktiven Regionen und dreidimensionalen Plasmaströmen. | JavaScript, GLSL |

GasPlanetSim und StarSim sind Teil der Web-Anwendung. Ein gemeinsames Speicherformat für Web und C++ gibt es bislang nicht.

## Entwicklung und Überprüfung

PlanetSim verwendet vereinfachte physikalische Modelle. Wie gut sie bestimmte Größen wiedergeben, lässt sich an [Vergleichsrechnungen für sieben Himmelskörper](docs/vergleich.md) und am [Abgleich der Wärmegeschichte mit VPLanet](native/reference/THERMINT-Vergleich.csv) nachvollziehen.

- [Native Anwendung bauen](native/README.md#build) · [Wissenschaftliche Modelle und Datenquellen](native/QUELLEN.md)
- [Web-Anwendung bauen](web/README.md#lokaler-build) · [Wetter und Wolken prüfen](web/README.md#tests)
- [Offene technische Fragen](docs/entwicklung.md#offene-fragen) · [Gemeinsamer Prüflauf](CONTRIBUTING.md#gemeinsamer-prüflauf)
