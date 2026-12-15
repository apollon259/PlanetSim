# Verwendete Open-Source-Projekte

Die folgenden Dateien sind im Projekt enthalten und werden direkt in die ausführbare Datei kompiliert. Der Build benötigt keinen Paketserver.

| Projekt und Stand | Verwendung in Planetentechnologie | Mitgelieferter Lizenztext |
|---|---|---|
| [TopoToolbox/libtopotoolbox](https://github.com/TopoToolbox/libtopotoolbox/tree/9cf8c75b7a5299e702a2e3d8a04ec48ffdaa45a5), Commit `9cf8c75b7a5299e702a2e3d8a04ec48ffdaa45a5` | `flow_accumulation.c` und der öffentliche C-Header. Der Generator übergibt den sphärischen Abflussgraphen sowie deren abflusswirksame Fläche bzw. eingespeistes mobiles Lavavolumen an `flow_accumulation_edgelist`. Das Ergebnis steuert Abtragung, Transport und Talbildung. | `third_party/libtopotoolbox/LICENSE` (GPLv3) |
| [Auburn/FastNoiseLite](https://github.com/Auburn/FastNoiseLite/tree/7ccfbc16eb1c932568f177d63a9ba51d89bbe516), v1.1.1 | Der originale C++-Header erzeugt dreidimensionale OpenSimplex2-Felder für Krusteninhomogenitäten und das periodische Detailvolumen. | `third_party/FastNoiseLite/LICENSE` (MIT) |
| [ocornut/imgui](https://github.com/ocornut/imgui/tree/f5befd2d29e66809cd1110a152e375a7f1981f06), v1.91.9b | Die native Bedienoberfläche nutzt Dear ImGui und die originalen Win32- und Direct3D-11-Backends. | `third_party/imgui/LICENSE.txt` (MIT), weitere Hinweise in den eingebundenen stb-Headern |

## Fachprogramme seit Phase 1 (Körper und Regime)

[prepare.py](prepare.py) entpackt die benötigten Quellen, Tabellen und Lizenztexte lokal in `third_party`. `build.cmd` baut sie als eigene Programme nach `tools`. Planetentechnologie startet sie mit Eingabedateien und liest ihre Ergebnisdateien. Gleiche Eingaben liefern gleiche Ergebnisse; sie werden im Ordner `Zwischenspeicher` abgelegt.

| Projekt und Stand | Verwendung in Planetentechnologie | Lizenz |
|---|---|---|
| [Magrathea-model/Magrathea](https://github.com/Magrathea-model/Magrathea/tree/bb606e3c6d659507a0ce0bfb6b6cbc315dfe7ac4), Commit `bb606e3c` | Innerer Aufbau aller Körper im Eingabemodus 0: Schichtmassen von Eisenkern, Silikatmantel und Hydrosphäre sowie Oberflächentemperatur ergeben Radius, Schichtgrenzen, Druck, Dichte und Phasen bis zu Hochdruckeis. Die Zustandstabellen liest Magrathea aus `third_party/Magrathea/tabulated`. | `third_party/Magrathea/LICENSE` (MIT) |
| [VirtualPlanetaryLaboratory/vplanet](https://github.com/VirtualPlanetaryLaboratory/vplanet/tree/3a1c5cf08b5cbb2557c63c3b7629204ae7331c14), Commit `3a1c5cf0` | Modul STELLAR mit den Baraffe-et-al.-2015-Modellen: Leuchtkraftentwicklung des Zentralsterns von 0,08 bis 1,35 Sonnenmassen. Außerdem läuft das unveränderte Modul THERMINT in der Selbstprüfung als Vergleich für die übertragene Wärmegeschichte. | `third_party/vplanet-src/LICENSE` (MIT) |
| [GNU Scientific Library](https://www.gnu.org/software/gsl/) 2.9 | Numerik für Magrathea: Differentialgleichungen, Nullstellen, Interpolation, Debye-Funktion. `third_party/gsl-build` enthält die Windows-Konfiguration (`config.h`) und die aus den `Makefile.am` gelesene Liste der Quelldateien; der Quellcode selbst bleibt unverändert. | `third_party/gsl-src/COPYING` (GPLv3) |

`third_party/compat-msvc/sys/time.h` ersetzt das POSIX-Header, das Magrathea nur für eine Laufzeitmessung einbindet. Magrathea wird mit `/permissive-` übersetzt, damit MSVC die Operatorwörter `or` und `and` akzeptiert.

### Übertragene Verfahren

- **VPLanet THERMINT** (Driscoll & Bercovici 2014, Driscoll & Barnes 2015): `src/thermal.cpp` überträgt die Gleichungen für Mantel- und Kerntemperatur, Grenzschichten, Viskosität mit Schmelzerweichung, Schmelzfluss, latente Wärme und das Wachstum des inneren Kerns. THERMINT setzt Kernradius, Mantelmasse, Schwere und Solidus als Erdkonstanten. In der Übertragung steht jede Konstante als Erdwert mal Verhältnis der tatsächlichen Körpergröße aus Magrathea. Mit Erdgeometrie entstehen genau die THERMINT-Gleichungen. Die Selbstprüfung vergleicht beide Rechnungen und schreibt `THERMINT-Vergleich.csv`.
- **VPLanet EQTIDE, Modell DB15**: Gezeitenheizung aus der viskoelastischen Antwort des oberen Mantels bei fester Bahn (`fdK2Man`, `fdImK2ManThermint`, `fdPowerEqtideDB15`).
- **Eigene Umsetzung nach Veröffentlichungen**: Einteilung in Magmaozean, mobile Platten, episodische Lidumwälzung, starre Kruste und Wärmerohr (Moresi & Solomatov 1998, Korenaga 2010, Moore & Webb 2013); Schneegrenze nach Ida & Lin 2005; Eisenschmelzkurve nach Anzellini et al. 2013 für die Kernschmelztemperatur; Eisschalen mit der Wärmeleitfähigkeit k = 567/T (Klinger 1980) und dem Konvektionskriterium nach McKinnon 1999.

## Weitere Fachbausteine im Entwicklungsmodell

- **VPLanet / RadHeat**, Commit `dd55da7e1ff063f0ea7048f91c9d2d97d6ba9a5d`. Auszug der originalen Zerfallsfunktionen und Isotopenkonstanten in `third_party/VPLanet/decay.hpp`, mit C++-Namensraum und Inline-Deklarationen. Der Mantelwärmeterm wertet K-40, Th-232, U-238 und U-235 mit den Zeitkonstanten in der upstream verwendeten Exponentialform aus. Die Mantelinventare werden anhand der Silikatmasse und eines generierten Anreicherungsfaktors skaliert. Lizenztext im selben Ordner. [RadHeat-Quellcode](https://github.com/VirtualPlanetaryLaboratory/vplanet/blob/dd55da7e1ff063f0ea7048f91c9d2d97d6ba9a5d/src/radheat.c)
- **Li Zeng et al.**, veröffentlichte numerische Masse-Radius-Daten. Die Rohdateien für Fe, MgSiO₃ und 32,5 % Fe plus 67,5 % MgSiO₃ sind in `third_party/Zeng` enthalten und werden direkt gelesen. Seit Phase 1 dienen sie als Gegenprobe und als Ersatz, falls Magrathea für einen Gesteinskörper keine Lösung findet. Herkunft der Daten und Publikation sind auf der Seite der Autoren angegeben. [Planet Models / Tabellen](https://lweb.cfa.harvard.edu/~lzeng/planetmodels.html)

Der sphärische Graph, seine Verknüpfung mit der Plattenentwicklung, das vereinfachte Erosions- und Sedimentmodell, die analytischen Formationen, die Materialzuordnung, der Volumenkern und der Terrainrenderer sind die projektspezifische Implementierung. libtopotoolbox berechnet in diesem Projekt die Abflussakkumulation. Die Modellparameter für Gesteinsplaneten stammen aus diesem Projekt.

Win32, Direct3D 11 und der HLSL-Compiler sind Windows-Komponenten. Die Oberfläche lädt lokal installierte Windows-Schriften mit eingebauter Ersatzschrift. Das Projektpaket enthält keine kopierten Windows-Schriften oder SDK-Binärdateien.
