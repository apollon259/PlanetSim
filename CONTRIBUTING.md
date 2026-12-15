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

## Codequalität

Im Stammverzeichnis mit Node.js 24 und Python 3.12 ausführen.

```sh
npm ci --ignore-scripts
npm run check
python tools/repository.py
```

Der erste Prüfschritt kombiniert Prettier und ESLint. `npm run format` formatiert eigene Web-Skripte und Tests. Eingebettete Shader und Code in Zeichenketten bleiben erhalten. Die [bekannten ESLint-Befunde](docs/pruefungen.md#bekannte-befunde) sind einzeln nach Regel und Datei erfasst. Der zweite Schritt prüft relative Markdown-Links und die Erreichbarkeit der Web-Quellen im Build. Neue Dateien vor dieser Prüfung mit Git vormerken.

Für C++ gilt die [.clang-format](.clang-format) im Stammverzeichnis. Mit clang-format 19 in PowerShell prüfen.

```powershell
$files = Get-ChildItem native/src -File -Recurse -Include *.cpp,*.hpp
clang-format --dry-run --Werror $files.FullName
```

Der [GitHub-Workflow](.github/workflows/checks.yml) prüft Pull Requests und lässt sich manuell starten. Der manuelle Lauf umfasst zusätzlich die Edge-Tests und den nativen Selbsttest. Die lokale Prüfung funktioniert unabhängig von der Verfügbarkeit der GitHub-Runner.

## Arbeitsweise

1. Einen reproduzierbaren [Fehlerbericht](https://github.com/apollon259/PlanetSim/issues/new/choose) oder eine technische Aufgabe mit Prüfkriterien anlegen. Den passenden [Meilenstein](ROADMAP.md) zuordnen.
2. Für eine zusammenhängende Änderung einen kurzen Branch wie `fix/worker-sources` erstellen. Die Prüfungen für den betroffenen Bereich ausführen.
3. Im Pull Request das Issue verlinken, die erhaltenen Ergebnisse angeben und Grenzen der Prüfung benennen.
4. Bei einer dauerhaften Architekturentscheidung Kontext, Entscheidung und Folgen in [docs/decisions](docs/decisions/) festhalten. Sichtbare Änderungen im [Änderungsprotokoll](CHANGELOG.md) ergänzen.
