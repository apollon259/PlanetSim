# PlanetSim

**PlanetSim ist eine Simulationsengine für Planeten, Monde und Sterne.** Aus einem Satz von Ausgangsbedingungen erzeugt sie individuelle Himmelskörper, berechnet ihre Entwicklung und macht sie in einer frei navigierbaren 3D-Ansicht untersuchbar.

[Architektur](docs/architektur.md) · [Entwicklungsgeschichte](docs/entwicklung.md) · [Modellvergleiche](docs/vergleich.md) · [Tests](CONTRIBUTING.md)

## Warum ich PlanetSim entwickle

Mich interessiert, wie aus wenigen Ausgangsbedingungen eine Welt mit einer eigenen Geschichte entsteht. Zwei Planeten können heute eine ähnliche Masse haben und trotzdem ganz unterschiedliche Oberflächen besitzen. Welche Rolle spielen dabei ihr innerer Aufbau, ihre Wärmegeschichte und die Energie, die sie von ihrem Stern erhalten?

Mit PlanetSim möchte ich solchen Zusammenhängen vom Orbit bis hinunter zu einem einzelnen Ort nachgehen. Was ich in der 3D-Ansicht sehe, soll sich anhand der berechneten Zustände erklären lassen. Wenn ich die Kamera bewege, ändert sich die Perspektive. Wenn ich die Simulationszeit vorstelle, kann sich die Welt selbst verändern.

## Wie die Systeme zusammenspielen

| Frage | Weg durch die Simulation |
| --- | --- |
| Wie verändert sich die Kruste eines Planeten? | Aus Masse und Zusammensetzung ergibt sich der [innere Aufbau](native/src/interior.cpp). Die [Wärmeentwicklung](native/src/thermal.cpp) beeinflusst die Beweglichkeit der Kruste und den Vulkanismus. Das [Geländemodell](native/src/planet.cpp) erfasst Hebung, Abtragung und Ablagerungen. |
| Wo entstehen Wolken und wie bewegen sie sich? | Das [Wettermodell](web/src/weather/simulation.js) berechnet Feuchtigkeit, Wind und Kondensat. Der [Renderer](web/src/weather/atmosphere.js) rekonstruiert daraus ein Volumen. Im [Wolkenlabor](web/src/weather/lab.js) lässt sich dasselbe Wetterfeld bei angehaltener Zeit aus verschiedenen Höhen untersuchen. |
| Warum unterscheiden sich zwei Sterne derselben Klasse? | [Masse, Alter und chemische Zusammensetzung](web/src/stars/physics.js) bestimmen das Sternprofil mit. [Magnetisch aktive Regionen](web/src/stars/magnetism.js) und [Plasmaströmungen](web/src/stars/weather.js) entwickeln sich mit der Simulationszeit. |

## Entwicklungsstand

Die Engine entsteht in zwei lauffähigen Anwendungen. Sie haben eigene Datenmodelle und Entwicklungswerkzeuge. Die Zusammenführung beider Ansätze ist noch offen.

### [Native Planetentechnologie](native/) · C++17 und Direct3D 11

Der Schwerpunkt liegt auf der Entstehung und geologischen Entwicklung von Gesteinsplaneten, Supererden, Wasser- und Eiswelten sowie Monden. Eine Zeitleiste erlaubt es, dieselbe Region in verschiedenen Epochen zu untersuchen und die erhaltenen Gesteinsschichten abzufragen.

[Quellcode erkunden](native/src/) · [Unter Windows bauen](native/README.md#build) · [Fachprogramme und Datenquellen](native/QUELLEN.md)

### [PlanetSim und Forge3D](web/) · JavaScript und WebGL2

Der Editor verbindet den Planetengenerator mit dem 3D-Viewer und seinen Inspektoren. Zu dieser Anwendung gehören auch [GasPlanetSim](web/src/gas/), [StarSim](web/src/stars/) und das [Wolkenlabor](web/src/weather/).

[Quellcode erkunden](web/src/) · [Lokal bauen](web/README.md#lokaler-build) · [Browserprüfungen](web/README.md#tests)

## Wie belastbar sind die Ergebnisse?

PlanetSim verwendet vereinfachte physikalische Modelle. Für den Innenaufbau vergleichen die Tests die berechneten Radien mit den Messwerten von sieben Himmelskörpern. Für die Wärmegeschichte der Erde dient VPLanet als unabhängiger Rechenlauf mit verwandten Modellannahmen. Die [Ergebnisse und ihre Grenzen](docs/vergleich.md) sowie [offene Entwicklungsfragen](docs/entwicklung.md#offene-fragen) sind dokumentiert.
