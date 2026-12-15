# Roadmap

Die Meilensteine gruppieren technische Ziele ohne feste Veröffentlichungstermine. Der aktuelle Stand jeder Aufgabe liegt im verlinkten Issue.

[Alle offenen Aufgaben](https://github.com/apollon259/PlanetSim/issues?q=is%3Aissue+is%3Aopen) · [Bereit](https://github.com/apollon259/PlanetSim/issues?q=is%3Aopen+label%3A%22status%3A+ready%22) · [In Arbeit](https://github.com/apollon259/PlanetSim/issues?q=is%3Aopen+label%3A%22status%3A+active%22) · [In Prüfung](https://github.com/apollon259/PlanetSim/issues?q=is%3Aopen+label%3A%22status%3A+review%22) · [Abgeschlossen](https://github.com/apollon259/PlanetSim/issues?q=is%3Aissue+is%3Aclosed+reason%3Acompleted)

## [1 · Modellkonsistenz und Regressionstests](https://github.com/apollon259/PlanetSim/milestone/1)

Die Eingabegrenzen beider Gesteinskerne müssen nachvollziehbar sein. Ein erfolgreicher Vergleich mit einem gespeicherten Fehler genügt dafür allein nicht.

- [#1 · Gesperrte Materialanteile im Forge-Generator prüfen](https://github.com/apollon259/PlanetSim/issues/1)
- [#2 · Altersgrenzen zwischen Forge und Viewer abgleichen](https://github.com/apollon259/PlanetSim/issues/2)

## [2 · Modulgrenzen und Wartbarkeit](https://github.com/apollon259/PlanetSim/milestone/2)

Zuerst die Worker von der Schreibweise einzelner Quellzeilen entkoppeln. Danach lassen sich die umfangreichen Editor- und Viewerdateien mit geringerem Risiko weiter aufteilen.

- [#3 · Worker über stabile Modulnamen laden](https://github.com/apollon259/PlanetSim/issues/3)
- [#4 · Unerreichbaren Renderpfad in StarSim prüfen](https://github.com/apollon259/PlanetSim/issues/4)

## [3 · Nachvollziehbare Simulationsergebnisse](https://github.com/apollon259/PlanetSim/milestone/3)

Für sichtbare Veränderungen sollen die zugrunde liegenden Modellwerte am selben Ort und Zeitpunkt vergleichbar sein.

- [#5 · Wolkenformen bei konstantem Wetterfeld vergleichen](https://github.com/apollon259/PlanetSim/issues/5)
- [#6 · Beiträge zur Höhenänderung im Zeitvergleich aufschlüsseln](https://github.com/apollon259/PlanetSim/issues/6)

## Weiterführende Architekturfragen

Ein gemeinsames Austauschformat erfordert abgestimmte Einheiten, Zeitbezüge und Modellversionen. Für sichtbare Höhlen und freigelegte Innenwände fehlt noch die Verbindung des [volumetrischen Untergrunds](native/README.md#volumetrischer-untergrund) mit einem lokalen Mesher. Beide Themen sind offen.
