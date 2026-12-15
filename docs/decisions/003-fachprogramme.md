# ADR 003 · Fachprogramme als Prozesse

**Status** · Im Einsatz

Die native Anwendung verwendet Magrathea für den inneren Aufbau und VPLanet für den Zentralstern. [prepare.py](../../native/prepare.py) prüft die Quellarchive. [build.cmd](../../native/build.cmd) baut die Werkzeuge lokal.

[tools.cpp](../../native/src/tools.cpp) erzeugt pro Aufruf ein Arbeitsverzeichnis. Werkzeug, Eingaben, Argumente, Ergebnisname und Revision bestimmen den Cache-Schlüssel. Erfolgreich gespeicherte Ergebnisse können einen erneuten Prozessstart ersparen.

Bei Änderungen der Fachprogramme oder ihrer Ein- und Ausgabeformate muss die Cache-Revision geprüft werden. Der [Tabellenfehler beim Mond](../vergleich.md) zeigt, warum bei der Gegenprobe auch geprüft wird, ob der angeforderte Löser tatsächlich ein Ergebnis geliefert hat.
