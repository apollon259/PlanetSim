# Änderungen an PlanetSim

Eine Änderung am Modell sollte sich an einem bekannten Körper oder mit festem Seed nachvollziehen lassen. Bei einer Änderung am Renderer bleiben Modellzeit und Eingabefeld für den Vergleich konstant.

| Betroffener Bereich | Prüfung vor dem Zusammenführen |
| --- | --- |
| Web-Generator oder Build | [Web-Anwendung bauen und Referenzprofile prüfen](web/README.md#tests) |
| Wolken und Atmosphäre | Zusätzlich beide Edge-Tests ausführen. Bei sichtbaren Unterschieden Kamera, Höhe, Sonnenstand, Feld und Schrittweite angeben. |
| Native Körper- und Geländemodelle | [Kernprüfung](native/README.md#prüfungen-selbst-wiederholen) ausführen und Abweichungen in den CSV-Dateien erklären. |
| Kamera, LOD oder HLSL | Bedienprüfung und GPU-Vergleich mit gleicher Fenstergröße und Hardware wiederholen. |

Referenzwerte nur zusammen mit einer begründeten Modelländerung aktualisieren. Bei geänderten Ausgangsbedingungen die Auswirkungen auf bestehende Seeds und gespeicherte Eingriffe dokumentieren.

Quellcode und neue Prüffälle gehören in denselben Änderungsvorschlag. Build-Ausgaben, lokale Caches, Bildschirmaufnahmen und ausführbare Dateien bleiben außerhalb des Git-Verlaufs. Bei neuen Fremdanteilen Herkunft, Version, Lizenz und Verwendungszweck im jeweiligen Projektteil festhalten.

## Automatische Prüfungen

[GitHub Actions](.github/workflows/checks.yml) baut beide Anwendungen bei Änderungen an ihren Quellen und prüft die Web-Referenzwerte. Der manuelle Start unter **Actions → PlanetSim → Run workflow** führt zusätzlich den nativen Selbsttest mit 256 Ausgangszuständen aus. Die interaktiven Kamera- und GPU-Prüfungen laufen lokal.
