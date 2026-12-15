# Forge3D · Editor

Die [Vorlage](index.html.in) legt Oberfläche und Ladereihenfolge fest. [editor.css](editor.css) gestaltet die Arbeitsbereiche. [bootstrap.js](bootstrap.js) startet den eingebetteten Viewer.

| Dateien | Aufgabe |
| --- | --- |
| [math.js](math.js) und [core.js](core.js) | Mathematische Hilfen und der im Editor verwendete Planetenkern. Der [Profilvergleich](../../tests/model/referenz.cjs) führt diesen Kern getrennt vom Viewer aus. |
| [editor.js](editor.js) | Szene, Auswahl, Kamera, Editor-Renderer und Planet Builder. Zur Profilerzeugung nutzt der Editor [PlanetGenesis](../planets/genesis.js). |
| [time.js](time.js) | Gemeinsame Zeitsteuerung über `ForgeTimeControl`. |
| [weather-inspector.js](weather-inspector.js) und [gas-inspector.js](gas-inspector.js) | Bedienelemente für Wetter und Gasplaneten. |
| [magnetism.js](magnetism.js) und [magnetism.css](magnetism.css) | Inspektor für das planetare Magnetfeld und seine Karten. |
| [stability.js](stability.js) | Historischer Statusbericht aus P2.7g. Die aktuellen Prüfungen stehen unter [tests](../../tests/). |

Bei Fehlern in der Übergabe an die Simulation auch die [Gegenseite im Viewer](../viewer/) prüfen.
