# Technische Dokumentation

[PlanetSim](../README.md) · [Architektur](architektur.md) · [Modellvergleiche](vergleich.md) · [Prüfprotokoll](pruefungen.md)

## Vom Modell zum Bild

| Bereich | Berechnung | Ausgabe und Prüfung |
| --- | --- | --- |
| Planetenkörper | [Aufbau und Wärmegeschichte](../native/README.md#vom-ausgangsmaterial-zur-region) | [Referenzkörper](../native/reference/Vergleichskoerper.csv) · [THERMINT](../native/reference/THERMINT-Vergleich.csv) |
| Gelände | [Geologische Entwicklung](../native/src/) · [Web-Regionen](../web/src/planets/) | [Maßstab und LOD](../native/README.md#maßstab-und-lod) · [Zeitvergleich](../native/reference/Zeitvergleich.csv) |
| Atmosphäre | [Wetterfelder](../web/src/weather/) | [Wolkenlabor und Shaderprüfungen](../web/README.md#tests) |
| Gasplaneten | [Atmosphärenmodell](../web/src/gas/) | [Gasinspektor](../web/src/forge/gas-inspector.js) |
| Sterne | [Sternstruktur und Plasma](../web/src/stars/) | [Referenzprofile](../web/tests/model/Referenzwerte.json) |
| Werkzeuge | [Forge3D](../web/src/forge/) | [Viewer und Schnittstellen](../web/src/viewer/) |

## Entwicklung

- [Lokaler Build für Windows](../native/README.md#build) und [WebGL2](../web/README.md#lokaler-build)
- [Prüfablauf und Beiträge](../CONTRIBUTING.md)
- [Architekturentscheidungen](decisions/) und [Quellen der Fachmodelle](../native/QUELLEN.md)
- [Entwicklungsgeschichte](entwicklung.md), [Änderungsprotokoll](../CHANGELOG.md) und [Roadmap](../ROADMAP.md)
