# Entwicklung von PlanetSim

## Vom Wetterfeld zum sichtbaren Volumen

Das Wettermodell liefert Daten über die Atmosphäre. [Der Wetteradapter](work/planet_cloud_weather.js) bereitet unter anderem Kondensat, Wind und Wolkenhöhen für den Renderer auf. [Der Wolkenshader](work/planet_clouds.glsl) rekonstruiert daraus Dichte und berechnet Licht und Schatten. Dadurch lässt sich die Darstellung verändern, während dasselbe Wetter weiterläuft.

**Fehler eingrenzen.** Kamerafahrten über dichte Wolken zeigten Ringe, die scheinbar über die Wolke wanderten. Im [Wolkenlabor](work/cloud_lab.js) lässt sich das an einer glatten Dichteverteilung isolieren. Ein Vergleich bei festem Sonnenstand und eingefrorenem Wetter hält die Ausgangsdaten konstant.

**Vorhandene Technik einsetzen.** Der Meteoros-Port übernimmt Ansätze für unregelmäßige Ränder und Lichtstreuung. Die PlanetSim-Integration verbindet diese mit den vorhandenen Kondensatfeldern. Für den Vergleich stehen im Labor auch die frühere Darstellung und einzelne Teile des neuen Renderers zur Verfügung.

**Ergebnis und offene Arbeit.** Die Ringe fielen bei dichten Wolken in der Vergleichsansicht erheblich schwächer aus. Am Rand dünner Wolken bleiben Artefakte sichtbar. Die Dichteverteilung erzeugt noch zu viele runde Einzelstrukturen. Darstellung und Laufzeit sind deshalb Themen der weiteren Entwicklung. Die native C++-Arbeit umfasst bislang Teilbereiche der Gesteinsplanetenerzeugung und numerische Vergleiche mit dem Browsermodell.

## Browserfassung bauen

Im Stammverzeichnis mit Python 3 ausführen:

```text
python work/patch_time_plasma.py
```

Der Build nimmt [die bestehende HTML-Basis](outputs/StarSim_Plasma_Korrigiert.html), wendet die Quelländerungen aus `work/` an und schreibt `outputs/StarSim_Zeit_und_Plasma.html`. Der extrahierte Viewer entsteht als `work/star_time_viewer.html`.

## Wolkenrenderer prüfen

Die Tests verwenden Node.js, Playwright und Microsoft Edge. Die Befehle werden aus dem Repository-Stammverzeichnis ausgeführt.

```text
npm ci --prefix work/browser-check
node work/browser-check/planet-clouds.cjs
node work/browser-check/cloud-lab.cjs
```

Der erste Test prüft unter anderem die Dichteinterpolation, eingefrorene Zeit, Lichtintegration und Übergabe vom Wetter-Worker an WebGL. Der zweite öffnet das Wolkenlabor in der gelieferten HTML, wechselt die Darstellungsvarianten und überprüft die Übergabe an den PlanetSim-Viewer.
