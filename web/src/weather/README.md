# Wetter, Atmosphäre und Wolkenlabor

| Schritt | Quellcode | Aufgabe |
| --- | --- | --- |
| 1 | [simulation.js](simulation.js) | Wetterzustände aus dem Planetenprofil und den örtlichen Bedingungen berechnen. |
| 2 | [adapter.js](adapter.js) | `packCloudSnapshot` bereitet Kondensat und Wind im Worker auf. Die Polpunkte werden über die Längengrade hinweg gemeinsam genutzt. |
| 3 | [atmosphere.js](atmosphere.js) | Worker und Renderer verbinden und Wetterzustände als Texturen für WebGL bereitstellen. |
| 4 | [clouds.glsl](clouds.glsl) | Dichte rekonstruieren, Wolkenränder formen und Licht entlang des Sichtstrahls integrieren. |
| 5 | [lab.js](lab.js) | Kamera, Zeit, Testfelder und Vergleichsansichten des Wolkenlabors steuern. |

Der [Build](../../tools/build.py) fügt Adapter und Shader in das Atmosphärenskript ein. Das Labor wird in [viewer/main.js](../viewer/main.js) eingebunden.

**Fehler eingrenzen.** Bei wandernden Streifen zuerst ein glattes Dichtefeld bei festem Sonnenstand prüfen. Danach dieselbe Kamerafahrt im eingefrorenen Wetterfeld wiederholen. Zeigt bereits das glatte Feld die Streifen, lassen sich Abtastung und Lichtintegration untersuchen, ohne den Wetterzustand zu ändern.

[Numerische Prüfungen](../../tests/browser/planet-clouds.cjs) · [Labor und Ansichtswechsel](../../tests/browser/cloud-lab.cjs)
