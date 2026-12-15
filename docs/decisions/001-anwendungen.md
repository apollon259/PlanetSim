# ADR 001 · Getrennte Anwendungen

**Status** · Im Einsatz

Die native Anwendung berechnet geologische Geschichte in Epochen. Der Web-Viewer arbeitet mit eigenen Körperprofilen, Wetterzuständen und einer steuerbaren Simulationszeit. Ein gleicher Zahlenwert für den Seed beschreibt daher keine gemeinsame Welt.

Beide Anwendungen besitzen eigene Einstiegspunkte, Build-Verfahren und Referenzdaten. [tools/check.py](../../tools/check.py) verbindet die Prüfläufe. Der native Einstieg liegt in [app.cpp](../../native/src/app.cpp), der Web-Einstieg in der [Forge-Vorlage](../../web/src/forge/index.html.in).

Vor einem Datenaustausch sind Koordinatensystem, Bezugshöhe, Einheiten, Modellversion und Zeitursprung festzulegen. Ein Vergleich allein über den Seed kann Unterschiede zwischen beiden Generatoren verdecken.
