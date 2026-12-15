# Aufbau der Web-Anwendung

[Forge3D](forge/) und der [PlanetSim-Viewer](viewer/) laufen in getrennten Browserdokumenten. Der Editor lädt das zweite Dokument in einem iframe. Die Trennung ermöglicht eigene Bedienoberflächen und Namensräume. Die beiden Kontexte tauschen Zustände über Nachrichten aus.

## Wege durch den Code

| Aufgabe | Ausgangspunkt |
| --- | --- |
| Einen Körper erzeugen | [PlanetGenesis](planets/genesis.js) erzeugt das Profil im Editor. [Regionen und Gelände](planets/) bestimmen, was an einer Koordinate liegt. |
| Simulation untersuchen | [Zeitsteuerung und Inspektoren](forge/) bedienen die Modelle. Die [Schnittstellen im Viewer](viewer/) vermitteln zwischen Editor und Darstellung. |
| Wetter und Wolken verfolgen | [Wetter-Worker, Volumendaten und Wolkenlabor](weather/) |
| Einen Gasplaneten berechnen | [Atmosphärenprofil, Jetstreams und Darstellung](gas/) |
| Einen Stern berechnen | [Sternstruktur, Magnetfeld und Plasma](stars/) |

## Wie aus den Quellen eine lokale Anwendung wird

1. Der [Build](../tools/build.py) liest die [Editorvorlage](forge/index.html.in). Die Reihenfolge der Script-Tags legt fest, wann Funktionen zur Verfügung stehen.
2. Für den Platzhalter `{{viewer64}}` setzt er die [Viewervorlage](viewer/index.html.in) zusammen. Einige Skripte binden weitere Quelltexte ein. Der Wolkenshader landet zum Beispiel innerhalb des Atmosphärenskripts.
3. Der Build kodiert das Viewerdokument als Base64. [bootstrap.js](forge/bootstrap.js) dekodiert es zur Laufzeit und setzt den Inhalt des iframe. Die fertige Datei liegt lokal unter `web/dist/`.

Die Fachbereiche sind getrennte Quelldateien. Sie verwenden klassische Skripte, gemeinsam genutzte globale Objekte und eingebettete Fragmente. Es gibt noch keine durchgängigen ES-Module mit `import` und `export`. Insbesondere [editor.js](forge/editor.js) und [main.js](viewer/main.js) bündeln weiterhin viele Aufgaben.

Die [Entwicklungsgeschichte](../../docs/entwicklung.md) beschreibt den früheren Ein-Datei-Stand. Für den aktuellen Aufbau gelten die [Build-Anleitung](../README.md) und die [Architekturübersicht](../../docs/architektur.md).


## Änderungen an eingebetteten Skripten

Der Build versteht HTML-Platzhalter wie `{{src/forge/editor.js}}` und JavaScript-Kommentare wie `/*{{src/weather/lab.js}}*/`. Der Kommentar wird beim Build durch das Fragment ersetzt. Für Worker muss die Markierung im jeweiligen Modul erhalten bleiben, solange die Suche vom Skripttext abhängt. Der [Regressionstest](../tests/model/referenz.cjs) prüft alle sechs Zuordnungen.
