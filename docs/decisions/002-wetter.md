# ADR 002 · Wetter und Darstellung

**Status** · Im Einsatz

Ein wandernder Ring in einer Wolke kann durch zeitliche Änderungen der Dichte oder durch die Abtastung entlang des Kamerastrahls entstehen. Eine einzelne Aufnahme trennt beide Ursachen nicht.

Der [Adapter](../../web/src/weather/adapter.js) übergibt Kondensat und Wind aus dem Worker. Der [Renderer](../../web/src/weather/atmosphere.js) verarbeitet benachbarte Zustände und wertet die [Lichtstreuung](../../web/src/weather/clouds.glsl) aus. Im [Labor](../../web/src/weather/lab.js) kann dieselbe Kamerafahrt zuerst mit einem glatten Testfeld und anschließend mit eingefrorenem Wetter wiederholt werden.

Diese Grenze erlaubt einen Wechsel der Form- oder Lichtberechnung bei unveränderten Wetterdaten. Das Ergebnis hängt weiterhin von Auflösung und Interpolation der Eingangsfelder ab. Siehe [Issue 5](https://github.com/apollon259/PlanetSim/issues/5).
