# Entwicklung von PlanetSim

Die frühen Versionsnummern stammen aus dem [archivierten Änderungsprotokoll von Forge3D](https://github.com/apollon259/PlanetSim/blob/dc5675923f3a4697b1e0a7f8d60d0a7c3a92cacb/web/src/forge/index.html.in#L31-L105). Sie bezeichnen interne Arbeitsstände vor der Übernahme in Git. Die datierten Einträge fassen die damaligen Entwicklungs- und Prüfprotokolle zusammen.

## Vom ersten Planeten zum kontinuierlichen Gelände

| Stand | Technische Änderung | Anlass |
| --- | --- | --- |
| 0.4.4–0.4.7 | Seed und Referenzfamilie im Inspektor, Planetengeometrie und Abfrage über Breite und Länge | Derselbe Körper sollte sich im Editor auswählen und an einer definierten Koordinate untersuchen lassen. |
| 0.4.8–0.5.0 | Sechs Würfelflächen auf die Kugel projizieren, Randpunkte gemeinsam berechnen, pro Fläche einen Quadtree führen | Die Auflösung musste in Kameranähe steigen, ohne Spalten zwischen den Flächen zu öffnen. |
| 0.5.1–0.5.4 | Verfeinerung pro Bild begrenzen, verdeckte Bereiche aussortieren, Gelände und Sonnenlicht getrennt behandeln | Ein Flug zur Oberfläche darf nicht die gesamte Kugel in der höchsten Auflösung aufbauen. |
| 0.5.6–0.6.1 | Eigene Arbeitsbereiche für Forge3D und PlanetSim, Höhenanzeige und Systeminspektoren | Editor und Simulation benötigen unterschiedliche Werkzeuge und eine gemeinsame Auswahl. |
| 0.6.2–0.7.0 | Übergabe von Licht, Atmosphäre und Nahgeometrie über Nachrichten | Der eingebettete Viewer hatte einen isolierten Browserkontext. Ein direkter Zugriff aus dem Editor funktionierte dort nicht zuverlässig. |

Für die Entstehung der Landschaft kam eine zweite Hierarchie hinzu. [PlanetRegionField](../web/src/planets/regions.js) teilt den Körper in geologische Großregionen, Provinzen und lokale Landschaftszonen. Die Grenzen des Reliefs hängen unter anderem von Schwerkraft und Krustenfestigkeit ab. Der Quadtree entscheidet separat, wie fein dieses Gelände gerade gezeichnet wird.

## November 2026 · Sternatmosphäre und Simulationszeit

**13. November.** Bei der Auswahl der stärksten magnetischen Regionen konnten sichtbare Strukturen abrupt ihren Platz wechseln. Die [Atmosphärenrechnung](../web/src/stars/weather.js) führt aktive Regionen über mehrere Zeitschritte fort. Damit lassen sich Entstehung, Aufstieg und Abkühlung auf dieselbe Simulationszeit beziehen.

**15. November.** Für Protuberanzen wurden lokale Feldverläufe zu dreidimensionalen Dichtefeldern gebündelt. Der [Plasmashader](../web/src/stars/plasma.glsl) integriert die Emission entlang des Sichtstrahls. Die Felder beruhen auf einem reduzierten Modell. Farbgebung und Helligkeitskontrast sind für die Darstellung verstärkt.

## November 2026 · Wolken und Diagnosewerkzeuge

**23.–24. November.** In schräger Sicht erschienen Wolken als Stapel heller Scheiben. Bei Kamerabewegungen wanderten die Ringe über das Volumen. Eine kleinere Schrittweite schwächte sie ab. Das Problem war auch mit einer glatten Testwolke sichtbar. Damit ließ sich ein Teil des Fehlers unabhängig vom Wetter untersuchen.

Das [Wolkenlabor](../web/src/weather/lab.js) erhielt eine frei bewegliche Kamera, eingefrorene Zeit und getrennte Vergleiche für Dichte und Licht. Die [Anpassung von Meteoros](../web/src/weather/clouds.glsl) nutzt das vorhandene Wetterfeld. So kann man bei derselben Wolke die Formrekonstruktion oder die Lichtstreuung einzeln wechseln.

**26. November.** Für die Bestandsaufnahme wurden die Skriptblöcke von Editor und Viewer getrennt erfasst. Aus dieser Arbeit stammen die [Referenzwerte für zwei Seeds](../web/tests/model/Referenzwerte.json). Der Vergleich machte auch Unterschiede zwischen den beiden Gesteinsmodellen sichtbar.

## Native Planetentechnologie

Der native Zweig verfolgt die Entwicklung eines Körpers vom inneren Aufbau bis zur Oberfläche. [Magrathea](../native/src/interior.cpp) liefert die Schichtgrenzen. Die [Wärmegeschichte](../native/src/thermal.cpp) beeinflusst, wie beweglich die Kruste ist und wie stark Vulkanismus wirkt. Das [Geländemodell](../native/src/planet.cpp) bilanziert die örtlichen Veränderungen.

Auch gespeicherte Eingriffe hängen von der Grundwelt ab. Das Format PTCUT3 ordnet sie der jeweiligen Modellgeneration zu. Für PTCUT1 und PTCUT2 benötigt man den passenden älteren Generator.

## Dezember 2026 · Quellcode und Build

Der Web-Build wurde von einer Folge von Textersetzungen auf getrennte Quelldateien umgestellt. Der erste Neubau ergab denselben Git-Blob wie die bisherige HTML-Fassung. Im nativen Zweig werden die externen Rechenprogramme aus festgelegten Quellständen gebaut. Beim frischen Build fiel eine Abhängigkeit des Magrathea-Tabellenlesers von Windows-Zeilenenden auf. [Details zum Fehler und zur Gegenprobe](vergleich.md).

## Offene Fragen

- Wie lassen sich kleine, runde Wolkenansammlungen durch zusammenhängende Strukturen ersetzen, ohne die vom Wetter vorgegebene Kondensatmenge zu verfälschen?
- Warum lehnt der Forge-Kern die beiden Referenzprofile ab, die der Viewer verarbeiten kann?
- Wie lässt sich der volumetrische Untergrund lokal vernetzen, damit freigelegte Innenwände und Hohlräume sichtbar werden?
- Welche zusätzlichen Prozessdaten braucht der Zeitvergleich, um die Höhenänderung an einem Ort vollständig aufzuschlüsseln?
