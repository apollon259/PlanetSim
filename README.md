# Planet & Space Simulation

**Simulationsengine für Planeten, Monde und Sterne**

PlanetSim erzeugt Himmelskörper aus physikalischen Ausgangsbedingungen und einem Seed. Die Engine berechnet ihre Entwicklung und stellt die Ergebnisse in einer interaktiven 3D-Ansicht dar. Der Detailgrad des Geländes reicht von der globalen Topografie bis zur lokalen Oberfläche.

[Dokumentation](docs/) · [Architektur](docs/architektur.md) · [Roadmap](ROADMAP.md) · [Änderungen](CHANGELOG.md) · [Prüfungen](docs/pruefungen.md)

## Anwendungen

Die Engine wird in zwei lauffähigen Anwendungen mit eigenen Datenmodellen entwickelt. Ein Seed ist innerhalb eines Modellstands reproduzierbar. Zwischen den Anwendungen ist er nicht übertragbar.

| | Simulation und Darstellung | Einstieg |
| --- | --- | --- |
| **[PlanetSim Native](native/)** | Innerer Aufbau, Wärmegeschichte und geologische Entwicklung von Gesteinsplaneten und Monden. Zeitvergleich und lokale Schichtprofile. | [C++17 und HLSL](native/src/) · [Windows-Build](native/README.md#build) |
| **[PlanetSim Web](web/)** | Planetengenerator und 3D-Viewer mit Forge3D, Wetter, GasPlanetSim und StarSim. Inspektoren für Modellzustände und ein separates Wolkenlabor. | [JavaScript und GLSL](web/src/) · [WebGL2-Build](web/README.md#lokaler-build) |

## Simulationsbereiche

- **[Geologie](native/src/)** — Der innere Aufbau bestimmt die Randbedingungen der Wärmeentwicklung. Das Geländemodell verfolgt unter anderem Vulkanismus, Einschläge, Erosion und Sedimenttransport über 41 Zeitstände.
- **[Atmosphäre und Wetter](web/src/weather/)** — Das Wettermodell liefert Wind und Kondensat. Die Darstellung rekonstruiert daraus volumetrische Wolken und berechnet die Lichtstreuung entlang des Sichtstrahls.
- **[Gasplaneten](web/src/gas/)** — Die obere Atmosphäre wird über Druck, Temperatur, Kondensation und Jetstreams beschrieben. Als Höhenreferenz dient das Ein-Bar-Niveau.
- **[Sterne](web/src/stars/)** — Sternprofile der Hauptreihe O bis M verbinden Masse, Alter und Metallizität mit Sternstruktur, magnetischer Aktivität und zeitabhängigen Plasmavolumen.

## Modellprüfung

Die [Vergleichsrechnungen](docs/vergleich.md) zeigen, wie stark die berechneten Radien von sieben bekannten Himmelskörpern von ihren Referenzwerten abweichen. Für die Wärmegeschichte der Erde wird zusätzlich der Verlauf über 4,5 Milliarden Jahre mit VPLanet verglichen.

[Modellgrenzen](native/README.md#modellgrenzen-und-skalierung) · [Fachprogramme und Daten](native/QUELLEN.md) · [Entwicklung und Tests](CONTRIBUTING.md) · [Offene Aufgaben](https://github.com/apollon259/PlanetSim/issues)
