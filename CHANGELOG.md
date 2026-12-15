# Änderungsprotokoll

Dieses Protokoll erfasst Änderungen am gemeinsamen Repository. Frühere interne Arbeitsstände sind in der [Entwicklungsgeschichte](docs/entwicklung.md) beschrieben.

## Noch nicht veröffentlicht

### Organisation und Qualitätssicherung

- Einstieg über [Dokumentation](docs/), [Roadmap](ROADMAP.md) und verknüpfte Issues ergänzt.
- JavaScript formatiert, historische Versionsnotizen der Editorvorlage archiviert und den Fenstertitel vereinheitlicht.
- Tests wählen gebaute Skripte über deren Quelldateinamen aus. Ein Regressionstest überprüft die Textmarken für Worker.
- Lokale Prüfungen für Formatierung, JavaScript, Dokumentationslinks und Build-Abhängigkeiten ergänzt.

### Übernahme der bestehenden Anwendungen · Dezember 2026

- [Web-Quellen aufgeteilt](https://github.com/apollon259/PlanetSim/commit/493c45d) und den HTML-Build aus einzelnen Vorlagen, Skripten und Shadern reproduzierbar gemacht.
- [Native Planetentechnologie integriert](https://github.com/apollon259/PlanetSim/commit/a7d30bf), einschließlich Innenmodell, Geländeentwicklung, Windows-Build und Referenzdaten.
- [Gemeinsamen Prüflauf eingerichtet](https://github.com/apollon259/PlanetSim/commit/25b2c05).

Es gibt bislang keinen versionierten Release. Build-Ausgaben bleiben lokal.
