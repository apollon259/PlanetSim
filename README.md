# PlanetSim

PlanetSim ist eine **Simulationsengine für Planeten, Monde und Sterne**. Sie verbindet prozedurale Generierung, zeitabhängige physikalische Modelle und interaktive 3D-Darstellung vom Orbit bis zur Oberfläche.

[Architektur](docs/architektur.md) · [Entwicklungsstand](docs/entwicklung.md) · [Modellvergleiche](docs/vergleich.md) · [Tests](CONTRIBUTING.md#gemeinsamer-prüflauf)

## Komponenten

Das Repository enthält zwei eigenständig ausführbare Anwendungen. Beide verwenden eigene Datenmodelle. Ein gemeinsames Speicherformat gibt es derzeit nicht.

| Anwendung | Schwerpunkt | Technologie |
| --- | --- | --- |
| [PlanetSim Native](native/) | Innerer Aufbau, Wärmehaushalt und geologische Entwicklung von Planeten und Monden | C++17, Direct3D 11, HLSL |
| [PlanetSim Web und Forge3D](web/) | Planetengenerator, 3D-Editor, Gelände, Atmosphäre, Gasplaneten und Sterne | JavaScript, Web Worker, Three.js, WebGL2, GLSL |

## Simulationsmodelle

- **[Geologie](native/src/)** — Masse und Zusammensetzung bestimmen den inneren Aufbau. Die Wärmeentwicklung von Kern und Mantel beeinflusst Tektonik und Vulkanismus. Das Geländemodell erfasst Hebung, Abtragung und Ablagerungen über mehrere Epochen.
- **[Atmosphäre und Wetter](web/src/weather/)** — Das Wettermodell berechnet Wind, Feuchtigkeit und Kondensat. Der Renderer erzeugt daraus volumetrische Wolken. Im Wolkenlabor lassen sich Dichte und Lichtstreuung bei festgehaltenem Wetterzustand untersuchen.
- **[GasPlanetSim](web/src/gas/)** — Die Simulation der oberen Atmosphäre von Gasplaneten umfasst vertikale Druck- und Temperaturprofile, Kondensation und Jetstreams.
- **[StarSim](web/src/stars/)** — Das Sternmodell umfasst die Hauptreihenklassen O bis M. Es berechnet Sternprofile und verfolgt die Entwicklung magnetisch aktiver Regionen und Plasmaströmungen.

## Build und Tests

| | Voraussetzungen | Anleitung |
| --- | --- | --- |
| Native | Windows x64, Visual Studio 2022 mit C++-Werkzeugen, Windows SDK, Python 3.12+ | [Build](native/README.md#build) · [Selbsttests](native/README.md#prüfungen-selbst-wiederholen) |
| Web | Python 3.9+, Browser mit WebGL2 | [Build](web/README.md#lokaler-build) · [Modell- und Browsertests](web/README.md#tests) |

Der [gemeinsame Prüflauf](CONTRIBUTING.md#gemeinsamer-prüflauf) baut beide Anwendungen unter Windows und prüft ihre Referenzwerte. Die [Modellvergleiche](docs/vergleich.md) dokumentieren unter anderem die Radien von sieben Himmelskörpern und den Abgleich der Wärmegeschichte der Erde mit VPLanet.
