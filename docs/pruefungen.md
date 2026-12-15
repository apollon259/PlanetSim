# Prüfprotokoll · Dezember 2026

Geprüft wurde die Neuorganisation des Repositorys unter Windows x64. Der Ausgangsstand ist [dc56759](https://github.com/apollon259/PlanetSim/commit/dc5675923f3a4697b1e0a7f8d60d0a7c3a92cacb). Diese Angaben dokumentieren einen lokalen Prüflauf. Sie sind kein fortlaufender CI-Status.

| Bereich | Ergebnis | Grenze der Aussage |
| --- | --- | --- |
| JavaScript | 35 Skriptblöcke der beiden HTML-Dokumente im Vergleich zum Ausgangsstand äquivalent | Der Vergleich normalisiert Positionen, leere Anweisungen, Eigenschaftsnamen und die Klammerung gleichartiger logischer Operatoren. Zur Laufzeit erzeugter Code braucht zusätzliche Tests. |
| Profile | Zwei Seeds, zwei Gasprofile und 14 Sternprofile wie im Referenzstand | Die beiden bekannten Altersfehler des Forge-Kerns sind Teil der Referenz. |
| Wetter | WebGL-Prüfung mit laufendem Wetter-Worker, stabiler Pause und identischen Zeitwerten bei wechselnder Geschwindigkeit bestanden | Edge mit SwiftShader. Keine Messung der Leistung auf realer GPU. |
| Wolkenlabor | Ansichtswechsel, Testfeld, Schrittweite, Deckkraft und angehaltene Zeit bestanden | Die Tests bewerten die visuelle Natürlichkeit der Wolken nicht. |
| Native Anwendung | 88 Prüfungen einschließlich 256 Ausgangszuständen | Der [Vergleich mit Referenzkörpern](vergleich.md) dokumentiert die Grenzen des Modells. |

## Erneut prüfen

Die [Entwicklungsanleitung](../CONTRIBUTING.md) enthält Voraussetzungen und Befehle. Für den Vergleich vor und nach einer reinen Formatierung zunächst beide Webstände mit dem jeweiligen Build-Skript erzeugen. Danach die beiden lokalen Dateipfade übergeben.

```sh
node tools/compare-web.mjs vorher.html nachher.html
```

Der [Syntaxvergleich](../tools/compare-web.mjs) prüft Skripte und enthaltene Zeichenketten. Eine Formatierung hatte zunächst die Suche des Wetter-Workers nach einem Quelltextmarker unterbrochen. Der Browsertest deckte das trotz gleicher Syntaxbäume auf. Der [Modelltest](../web/tests/model/referenz.cjs) prüft deshalb zusätzlich, welches Skript jede Markierung liefert.

## Bekannte Befunde

ESLint erfasst eine Zuweisung an eine Konstante im [Forge-Generator](https://github.com/apollon259/PlanetSim/issues/1) und vier unerreichbare Stellen im [Sternrenderer](https://github.com/apollon259/PlanetSim/issues/4). Die [Ausnahmeliste](../eslint-suppressions.json) beschränkt sich auf diese Dateien, Regeln und Anzahlen. Nach einer Korrektur muss der jeweilige Eintrag entfernt werden.
