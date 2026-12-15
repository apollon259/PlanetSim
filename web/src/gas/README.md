# GasPlanetSim

Gasplaneten besitzen eine eigene Atmosphärenrechnung. Der Bezug für die Höhe ist das Druckniveau von einem Bar.

- [physics.js](physics.js) enthält `GasPhysics3Factory` und `GasSim3WorkerMain`. Hier liegen die Berechnung der vertikalen Struktur, Kondensation und Jetstreams sowie der Wetter-Worker.
- [profile.js](profile.js) stellt über `GasPlanetSim1Core` die Profilerzeugung und das statische Atmosphärenmodell bereit.
- [renderer.js](renderer.js) setzt die Daten der räumlichen Wettersimulation in der Gasplanetenansicht um.

Der [Gasinspektor](../forge/gas-inspector.js) gehört zum Editor. Die [Modellprüfung](../../tests/model/referenz.cjs) vergleicht Typ und Radius zweier erzeugter Jupiterprofile.
