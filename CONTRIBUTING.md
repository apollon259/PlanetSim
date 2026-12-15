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

## Gemeinsamer Prüflauf

Im Stammverzeichnis unter Windows mit den [nativen Build-Werkzeugen](native/README.md#build), Python 3.12 und Node.js 24 ausführen.

```powershell
python tools/check.py
```

Der Befehl baut beide Anwendungen, vergleicht die Web-Referenzwerte und startet den nativen Selbsttest mit 256 Ausgangszuständen. Mit `--target web` oder `--target native` lässt sich ein Bereich auswählen. `--browser` ergänzt die beiden Edge-Tests und installiert deren Abhängigkeiten über `npm ci`. Interaktive Kamera- und GPU-Prüfungen laufen separat.

Der [optionale GitHub-Workflow](.github/workflows/checks.yml) verwendet dieselben Befehle. Er lässt sich bei verfügbarem Windows-Runner manuell über **Actions → PlanetSim → Run workflow** starten.
