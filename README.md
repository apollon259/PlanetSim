# PlanetSim

**Interaktive Planetensimulation · privates Entwicklungsprojekt**

Mit PlanetSim entwickle ich eine Anwendung, in der ich eigene Planeten erzeugen und vom Orbit bis zur Oberfläche erkunden kann. Mich interessiert, wie prozedurale Geometrie, Simulation und Darstellung zusammenspielen und wie sich Fehler an ihren Schnittstellen reproduzieren lassen.

**[Browserfassung herunterladen](https://raw.githubusercontent.com/apollon259/PlanetSim/main/outputs/StarSim_Zeit_und_Plasma.html)** · **[Entwicklungsstand und technische Entscheidungen](ENTWICKLUNG.md)**

## Ausprobieren

Die HTML-Datei über den Downloadlink speichern, lokal in einem Browser mit WebGL2 öffnen und im Menü **Ansicht → PlanetSim Viewer** auswählen. Unter **Ansicht → Wolkenlabor** lässt sich ein vorbereitetes Wetterfeld mit freier Kamera untersuchen. Dort sind Wolkenform, Beleuchtung und Deckkraft separat vergleichbar. Die Browserfassung braucht keinen Server.

## Was bereits läuft

- **Planetengenerierung und Gelände:** Ein Planetenprofil und ein Seed bestimmen den Körper. Die Geländegeometrie wird abhängig von der Kameradistanz verfeinert.
- **Wetter und Zeitsteuerung:** Web Worker berechnen Wetterfelder im Hintergrund. Der Renderer verwendet unter anderem Kondensat und Wind für volumetrische Wolken.
- **Entwicklungswerkzeuge:** Forge3D, PlanetSim-Inspektoren und Wolkenlabor zeigen Modellwerte und machen einzelne Teile der Darstellung vergleichbar.

## Ein Beispiel aus der Entwicklung

Bei Kamerabewegungen entstanden sichtbare Streifen auf dichten Wolken. Dazu kam ein zweites Problem: Kleine Wolken wirkten wie gleichförmige Punkte. Im Wolkenlabor lassen sich Wetter und Sonnenstand einfrieren und beide Probleme getrennt untersuchen. Verfahren für Wolkenränder und Lichtstreuung wurden aus dem Vulkan-Projekt Meteoros an den vorhandenen WebGL-Renderer angepasst. Dichte Wolken zeigen in den Vergleichsszenen deutlich weniger Ringe. Einzelne Konturen und zu runde Formen bleiben sichtbar. [Meteoros-Quellcode](https://github.com/AmanSachan1/Meteoros)

## Technik und Quellcode

Die Browserfassung verwendet **JavaScript, Three.js r160, WebGL2 und GLSL**. Unter [work/](work/) liegen Shader, der Wetteradapter, das Wolkenlabor und der Python-Build. Die native C++-Portierung ist ein separater Entwicklungsstrang. Erste Teile der Gesteinsplanetenerzeugung werden dort gegen die Browserfassung verglichen.

Die Fremdanteile umfassen [Three.js](licenses/Three.js-MIT.txt) und [adaptierte Meteoros-Verfahren](work/Meteoros-LICENSE.txt). Für beide liegen die MIT-Lizenzhinweise bei.
