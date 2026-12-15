# Architektur

PlanetSim hat zwei ausführbare Einstiegspunkte. Die Anwendungen untersuchen verwandte Fragen mit unterschiedlichen Zustandsmodellen. Die Diagramme zeigen die Datenwege innerhalb der jeweiligen Anwendung. Es gibt derzeit kein gemeinsames Speicherformat.

## Native Berechnung

```mermaid
flowchart LR
    A[Seed und Zusammensetzung] --> B[Magrathea]
    A --> C[VPLanet STELLAR]
    B --> D[Schichtgrenzen und Schwere]
    C --> E[Einstrahlung und Temperatur]
    D --> F[Wärmegeschichte]
    E --> F
    F --> G[Krustenregime und Vulkanismus]
    G --> H[Relief und Schichtfolge]
    H --> I[Geländeatlas und lokale Details]
    I --> J[Direct3D 11]
```

[app.cpp](../native/src/app.cpp) steuert die Berechnung im Hintergrund. [tools.cpp](../native/src/tools.cpp) startet die beiden Fachprogramme, übergibt Eingabedateien und hält Ergebnisse in einem lokalen Cache. [evolution.cpp](../native/src/evolution.cpp) und [thermal.cpp](../native/src/thermal.cpp) verbinden Körperparameter und zeitliche Entwicklung.

**Zeitvergleich.** Für eine gewählte Epoche wird die Entwicklung bis zu diesem Schritt wiederholt. Dadurch muss der Renderer pro Bild keine geologischen Zeiträume durchrechnen. Die globale Prozessrechnung nutzt 224 × 113 Rasterpositionen. Die lokale Darstellung ergänzt analytische Formen und Materialdetails. Eine Kamerahöhe von wenigen Zentimetern bedeutet daher keine zentimetergenaue globale Geologiesimulation.

**Übergang zum Bild.** [lod.hpp](../native/src/lod.hpp) verwaltet die Verfeinerung auf sechs Kugelflächen. [renderer.cpp](../native/src/renderer.cpp) übergibt kamerabezogene Koordinaten an den [HLSL-Shader](../native/shaders/planet.hlsl). Kleine lokale Höhenunterschiede bleiben so auch bei großen Planetenradien darstellbar.

## Web-Anwendung

```mermaid
flowchart TD
    F[Forge3D und Inspektoren] <--> V[PlanetSim Viewer]
    P[PlanetGenesis] --> V
    V --> R[Regionen und Gelände]
    V --> W[Wetter-Worker]
    W --> A[Kondensat und Wind]
    A --> C[Volumetrische Wolken]
    R --> B[WebGL2]
    C --> B
    V --> G[GasPlanetSim]
    V --> S[StarSim]
    G --> B
    S --> B
```

| Aufgabe | Einstieg in den Quellcode |
| --- | --- |
| Szene, Auswahl und Simulationszeit | [Editor](../web/src/forge/editor.js) · [Zeitsteuerung](../web/src/forge/time.js) · [Viewer](../web/src/viewer/main.js) |
| Ausgangswerte, Klima und Gelände | [PlanetGenesis](../web/src/planets/genesis.js) · [Regionen](../web/src/planets/regions.js) · [Nahgeometrie](../web/src/planets/tessellation.js) |
| Wetter und sichtbare Wolken | [Simulation](../web/src/weather/simulation.js) · [Adapter](../web/src/weather/adapter.js) · [Atmosphäre](../web/src/weather/atmosphere.js) · [Shader](../web/src/weather/clouds.glsl) |
| Gasplaneten | [Physik und Jets](../web/src/gas/physics.js) · [Profil](../web/src/gas/profile.js) · [Renderer](../web/src/gas/renderer.js) |
| Sterne | [Parameter](../web/src/stars/physics.js) · [Struktur](../web/src/stars/structure.js) · [Magnetfeld](../web/src/stars/magnetism.js) · [Plasmavolumen](../web/src/stars/weather.js) |

**Wetter und Darstellung.** Zwei zeitlich benachbarte Wetterzustände liefern unter anderem Kondensat, Konvektion und Wind. Der Adapter übergibt die Felder an den Renderer. Das [Wolkenlabor](../web/src/weather/lab.js) kann die Zeit anhalten und ein glattes Dichtefeld einsetzen. Wenn sich bei festem Feld helle Ringe mit der Kamera bewegen, lassen sich Abtastung und Beleuchtung isoliert untersuchen.
