# Modellvergleiche und Fehlerdiagnose

## Welche Radien liefert das Innenmodell?

Der [native Selbsttest](../native/src/tests.cpp) vergleicht sieben bekannte Körper mit ihren im Test hinterlegten Radien. Für eine erfolgreiche Prüfung muss Magrathea ein Ergebnis liefern und der Radius um weniger als fünf Prozent abweichen. Hier sind vier Zeilen aus dem [vollständigen Vergleich](../native/reference/Vergleichskoerper.csv).

| Körper | Modell in km | Referenz in km | Abweichung |
| --- | ---: | ---: | ---: |
| Mond | 1.744,87 | 1.737,40 | +0,43 % |
| Erde | 6.275,96 | 6.371,00 | −1,49 % |
| Io | 1.784,33 | 1.821,60 | −2,05 % |
| Europa | 1.562,64 | 1.560,80 | +0,12 % |

Die Toleranz ist eine interne Regressionsgrenze. Sie sagt wenig darüber aus, wie genau das Modell die Landschaft eines unbekannten Planeten beschreibt.

## Warum der Mond trotz passendem Radius durchfiel

Beim ersten Neuaufbau unter Windows ergab die Ersatzrechnung 1.753,59 km für den Mond. Der Radius lag innerhalb der Toleranz, aber der eigentliche Löser war abgebrochen. Im isolierten Lauf meldete GSL, dass die Stützstellen der Interpolation nicht streng anstiegen.

Die Werte in `SiPREM.txt` waren identisch. Der Unterschied zwischen dem Archiv und dem funktionierenden Windows-Bestand lag in LF gegenüber CRLF. Nur die Zeilenenden dieser Tabelle zu ändern genügte, um denselben Rechenlauf erfolgreich abzuschließen. [prepare.py](../native/prepare.py) stellt das Windows-Format her. Der [Ergebniscache](../native/src/tools.cpp) überspringt leere Dateien, damit ein fehlgeschlagener Lauf nach der Korrektur neu berechnet wird.

## Wie gut stimmen zwei Wärmeberechnungen überein?

[thermal.cpp](../native/src/thermal.cpp) überträgt die THERMINT-Gleichungen auf variable Körpergrößen. Für Erdgeometrie kann das Programm parallel das Original in VPLanet ausführen. Nach 4,5 Milliarden Jahren ergeben sich im [Vergleich über fünf Zeitpunkte](../native/reference/THERMINT-Vergleich.csv) folgende Werte.

| Größe | PlanetSim | VPLanet |
| --- | ---: | ---: |
| Manteltemperatur | 2.260,19 K | 2.257,85 K |
| Kerntemperatur | 4.994,20 K | 4.999,13 K |
| Radius des inneren Kerns | 1.304,77 km | 1.224,78 km |

Die Temperaturen liegen bei diesem Zeitpunkt dicht beieinander. Beim inneren Kern bleiben rund 80 km Unterschied. Der Vergleich prüft die Übertragung eines Verfahrens. Beide Rechnungen beruhen auf verwandten Annahmen.

## Wiederholen

[Native Prüfungen](../native/README.md#prüfungen-selbst-wiederholen) erzeugen neue CSV-Dateien im gewählten Ausgabeordner. Der [Zeitvergleich](../native/reference/Zeitvergleich.csv) stammt aus dem separaten GPU-Prüflauf. Für die Web-Anwendung gibt es [eigene Modell- und Browserprüfungen](../web/README.md#tests).
