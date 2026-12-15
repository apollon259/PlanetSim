# Native Planetentechnologie · Weg durch den Code

Für die Frage, wie aus einem Seed eine Landschaft wird, ist [evolution.hpp](evolution.hpp) der Einstieg. `BodySpec` beschreibt die Ausgangsbedingungen. `Origin` speichert den Zustand des Körpers in 41 Zeitständen einschließlich des Anfangszustands.

| Bereich | Schnittstelle und Implementierung | Aufgabe |
| --- | --- | --- |
| Körperentwicklung | [evolution.hpp](evolution.hpp) · [evolution.cpp](evolution.cpp) | Körper aus Seed oder vorgegebenen Vergleichsdaten erzeugen und seine zeitliche Entwicklung berechnen. |
| Innenaufbau | [interior.hpp](interior.hpp) · [interior.cpp](interior.cpp) | Eingaben für Magrathea erzeugen und aus dem Radialprofil die Schichtgrenzen bestimmen. |
| Zentralstern | [stellar.hpp](stellar.hpp) · [stellar.cpp](stellar.cpp) | Leuchtkraftentwicklung über VPLanet STELLAR abfragen. |
| Wärmegeschichte | [thermal.hpp](thermal.hpp) · [thermal.cpp](thermal.cpp) | Mantel und Kern, Gezeitenheizung und geodynamische Regime berechnen. |
| Gelände und Untergrund | [planet.hpp](planet.hpp) · [planet.cpp](planet.cpp) | `Field` verwaltet Gelände und regionale Veränderungen. `Crust` bildet den volumetrischen Untergrund ab. |
| Geometrie | [math.hpp](math.hpp) · [lod.hpp](lod.hpp) | Vektorrechnung und distanzabhängige Verfeinerung der Kugeloberfläche. |
| Bildausgabe | [renderer.hpp](renderer.hpp) · [renderer.cpp](renderer.cpp) · [planet.hlsl](../shaders/planet.hlsl) | Kamera, Geometrie, Material und Licht in Direct3D 11 zusammenführen. |
| Externe Programme | [tools.hpp](tools.hpp) · [tools.cpp](tools.cpp) | Fachprogramme starten und Ergebnisse zwischenspeichern. |
| Bedienung | [app.cpp](app.cpp) | Windows-Fenster, Inspektor, Hintergrundberechnung und Kamera. |
| Prüfung | [tests.cpp](tests.cpp) | Vergleichskörper, Population, zeitliche Konsistenz, Geländeänderungen und Übergänge zwischen Detailstufen. |

[Build und Bedienung](../README.md) · [Quellen und Lizenzen](../QUELLEN.md) · [Modellvergleiche](../../docs/vergleich.md)
