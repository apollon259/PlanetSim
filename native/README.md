# Planetentechnologie

[Weg durch den C++-Code](src/) · [Architektur](../docs/architektur.md)

[Zum Build](#build) · [Modellgrenzen](#modellgrenzen-und-skalierung) · [Quellen](QUELLEN.md)

Nach dem Build startet `Planetentechnologie.exe` im Projektordner. Der Generator nimmt einen Seed entgegen und erzeugt daraus einen Körper in seinem System: einen Gesteinsplaneten, eine Supererde, eine Wasser- und Eiswelt oder einen Mond eines Gasriesen, um einen Stern von 0,08 bis 1,35 Sonnenmassen. Magrathea berechnet den inneren Aufbau, VPLanet die Leuchtkraft des Sterns. Die Wärmegeschichte von Kern und Mantel bestimmt in jedem Zeitschritt das Tektonik-Regime. Anschließend entwickelt sich die Oberfläche unter dieser Geschichte. Die Windows-x64-Anwendung arbeitet offline. Sie lädt den HLSL-Shader, die Zustandstabellen und die Masse-Radius-Tabellen aus dem Projektordner und startet die Fachprogramme aus `tools`.

**Zum Erkunden der Entwicklung** im Generator einen Seed eingeben und **Planet berechnen** drücken. Unter **Analyse** eine verfügbare Region anfliegen. In **Verlauf** einen Zeitpunkt wählen und **Zeitpunkt zeigen** drücken. Kameraort und Höhe über dem lokalen Grund bleiben beim Zeitvergleich erhalten. **Davor / Danach** wählt zwei benachbarte Zustände eines am Ort identifizierten Ereignisses. Jede Beobachtung zeigt einen abgeschlossenen Simulationsschritt.

## Erkunden

- Mit der linken Maustaste ziehen dreht den Planeten. Das Mausrad nähert die Kamera dem lokalen Gelände oder entfernt sie davon.
- Mit gedrückter rechter Maustaste änderst du Blickrichtung und Neigung. WASD bewegt die Kamera tangential, Umschalt beschleunigt. Die Navigationstasten wirken über der Planetenansicht.
- **Region anfliegen** wählt einen berechneten Fundort, etwa ein Impaktbecken, eine Vulkanprovinz oder ein Erosionstal. **Bodenansicht** senkt die Kamera dort auf 2 m über Grund. Weiteres Zoomen ist bis 3 cm über Grund möglich. **Orbit** oder **Pos1** führt wieder hinaus.
- Die Probe beschreibt den Punkt im Lot unter der Kamera. Bei schrägem Blick liegt er außerhalb der Bildmitte. Die Geländehöhe bezieht sich auf den mittleren Referenzradius. Die Kamera zeigt ihre Höhe über dem lokalen Gestein.
- **Gesteinsfarben** zeigt eine modellierte Oberfläche unter gerichtetem Licht. **Höhenrelief**, **Tektonik und Vulkanismus** und **Abfluss und Sedimente** färben berechnete Felder ein. Der Regler für die Lichtrichtung hilft beim Lesen flacher Formen.
- Zur Wiederherstellung eines Zustands genügen Programmversion, Seed und Zeitschritt.

## Vom Ausgangsmaterial zur Region

1. **System und Zusammensetzung.** Der Seed legt die Sternmasse, das Alter und die Körperart fest: Planet oder Mond eines Gasriesen. Die Lage zur Schneegrenze (2,7 AE mal Sternmasse zum Quadrat, Ida & Lin 2005) bestimmt den Eisanteil, bei Monden zusätzlich der Abstand zum Gasriesen. Planeten reichen von 0,01 bis 10 Erdmassen, Monde von 0,002 bis 0,06 Erdmassen. Materialpakete mit streuendem Metall- und Wasseranteil ergeben die Zusammensetzung. Die Verteilungen sind Annahmen für erkundbare synthetische Welten.
2. **Innerer Aufbau.** Magrathea löst das hydrostatische Gleichgewicht für Eisenkern, Silikatmantel und Hydrosphäre ab 0,5 % Wasseranteil. Ergebnis sind Radius, Kernradius, Oberkante des Gesteins, Zentraldruck und die Phasenfolge bis zu Hochdruckeis. Die Zeng-Kurven bleiben als Ersatz, falls Magrathea keine Lösung findet; der Inspektor zeigt das an.
3. **Wärmegeschichte und Regime.** 40 Epochen reichen vom Ende der Akkretion bis zum Beobachtungsalter. Mantel- und Kerntemperatur folgen den THERMINT-Gleichungen aus VPLanet, mit Geometrie, Massen und Zentraldruck des jeweiligen Körpers statt der Erdkonstanten. Zerfallswärme kommt aus RadHeat, Gezeitenheizung aus dem DB15-Modell von EQTIDE. Aus Schmelzanteil, Temperaturkontrast, Wasser an der Oberfläche und vulkanischem Wärmetransport folgt in jedem Schritt das Regime: Magmaozean, mobile Platten, episodische Lidumwälzung, starre Kruste oder Wärmerohr-Vulkanismus. Über einer Hydrosphäre ergibt der Wärmestrom eine leitende oder konvektive Eisschale über einem Ozean oder eine durchgefrorene Eisschicht. Die Oberflächentemperatur folgt der Sternleuchtkraft aus VPLanet STELLAR, der Albedo, dem inneren Wärmestrom und einer vereinfachten druckabhängigen Erwärmung. Atmosphäre und Oberflächenwasser sind Platzhalter mit Ausgasung und Verlust.
4. **Geodynamik.** Sphärische Krustendomänen bewegen sich mit einer aus dem thermischen Zustand und dem Wasserinventar abgeleiteten Mobilität. Relativbewegung, Hebung, Dehnung und Relaxation treiben die regionale Topographie. Einschläge verändern das Höhenfeld und schneiden vorhandene Schichten an. Magmatische Ereignisse bevorzugen aufsteigende Mantelregionen und gedehnte Kruste. Ein Teil der Lava erstarrt in der Nähe des Zentrums. Die mobile Fraktion folgt dem jeweils vorhandenen Gefälle und erstarrt entlang ihres Weges. Älteres Relief beeinflusst dadurch spätere Ablagerungen.
5. **Wasser und Untergrund.** Temperatur, Gasdruck, Wasserverfügbarkeit, Breite und Höhe bestimmen die abflusswirksame Fläche. libtopotoolbox akkumuliert sie auf einem globalen Graphen. Abtrag, Transport und Ablagerung ändern Gelände und Schichtsäulen. Dasselbe C-Modul transportiert Lava mit einer eigenen Übertragungsfraktion. Mächtigere eingeschnittene Flussläufe können trockene Epochen überdauern und durch spätere Ablagerung verfüllt werden.
6. **Ortsbefund.** Die Regionalbilanz hält Hebung, Senkung, Auswurf, Aushub, Lava, Sediment und Abtrag in Metern fest. Neue Ablagerungen liegen über den alten. Erosion entfernt die obersten Schichten zuerst. Die Ansicht zeigt die erhaltene Folge mit Tiefe und Ablagerungszeit. Analytisch verfeinerte kleinere Formationen weisen ihren eigenen lokalen Höhenbeitrag und Ereigniszeitpunkt aus. Das Regionalprofil stammt aus der nächstgelegenen Modellzelle. Feinrelief und eingebettete kantige Gesteinsfragmente differenzieren die sichtbare Oberfläche weiter.

## Modellgrenzen und Skalierung

Die thermischen und geodynamischen Beziehungen sind ein reduziertes Vorwärtsmodell. Die Wärmegeschichte ist ein Ein-Schicht-Mantelmodell nach THERMINT; die Schwellen der Regime sind an Erde, Venus und den Vergleichskörpern abgestimmt. Die Geländeentwicklung übernimmt das Regime bisher über Mobilität und vulkanische Aktivität; eigene Geländeprozesse je Regime folgen mit der Lithosphärenphase. Eiskrusten nutzen ein vorläufiges Eismaterial ohne eigene Eisprozesse. Mantelaufstiege, Ausgasung, Atmosphärenverlust und Erosionskoeffizienten sind parametrisiert. Die Atmosphäre liefert zurzeit Druck und eine thermische Randbedingung. Atmosphärische Zirkulation, sichtbare Wolken, Ozeandynamik sowie eine dreidimensionale Mantelsimulation sind weitere Ausbaustufen. Die Gesteinsfarben sind Materialnäherungen. Die Wahrscheinlichkeiten der generierten Eigenschaften sind nicht an eine beobachtete Exoplanetenpopulation angepasst. Ab dieser Version erzeugt derselbe Seed einen anderen Körper als zuvor.

Die globale Entwicklung läuft pro Generierung auf 224 × 113 Rasterpositionen mit gemeinsamen Polknoten. Regionale Schichten benötigen Speicher nur für einzelne Ablagerungen. Die Ereignisabfrage nutzt räumliche Sektoren. Ein Zeitwechsel berechnet die Geschichte deterministisch bis zur ausgewählten Epoche im Hintergrund erneut. Gegenwärtig sind 41 Zeitstände einschließlich des Frühkörpers anwählbar. Das Rendern eines Bildes löst keine geologische Zeitintegration aus. Ein Oberflächenatlas von 1.152 × 577 Abtastpunkten, analytische Formen und lokale Materialdetails entkoppeln den Bilddetailgrad von der globalen Prozessauflösung.

## Maßstab und LOD

Eine Welteinheit entspricht einem Meter. Ein Zentimeter entspricht 0,01 Welteinheiten. Der Radius entsteht aus Masse und Zusammensetzung. Relief und Kamera verwenden dieselbe Skala. Es gibt keine vertikale Überhöhung. Der Bildschirm zeigt eine perspektivische Projektion dieser Geometrie.

Positionen, Kamera und räumliche Abbauoperationen verwenden auf der CPU `double`. Der Renderer übergibt kamerabezogene Offsets und lokale Phasen. Kleine Höhendifferenzen werden getrennt von den großen planetaren Grundwerten berechnet. Das erhält Zentimeterbewegungen auch auf einem Planeten mit mehreren Millionen Metern Radius.

Die sechs Flächen einer Cube-Sphere tragen adaptive Quadtrees. Kameraabstand und Fenstergröße bestimmen die Aufteilung. Benachbarte Kacheln unterscheiden sich höchstens um eine Stufe. Sechzehn Indextopologien verbinden feine Kanten mit gröberen Nachbarn. Gemeinsam ausgewertete Materialfelder laufen über die Kachelgrenzen hinweg. Der Renderer gruppiert Kacheln mit demselben Randmuster in instanzierte Draw Calls und verwendet einen umgekehrten Tiefenpuffer. Die feinste lokale Meshweite variiert mit Position und Zoom. Der Maßstab beschreibt physische Abstände. Geologische Information auf Zentimeterskala wird prozedural erzeugt.

## Volumetrischer Untergrund

`Crust` in `src/planet.hpp` stellt ein vorzeichenbehaftetes Volumenfeld bereit. Innen ist der Wert negativ, außen positiv. Lokale kugelförmige Ausgrabungen wirken als CSG-Differenz und können auch vollständig unter einer intakten Oberfläche liegen. Die Auswertung nutzt ein 32-m-Schmalband und einen räumlichen Index mit 256-m-Zellen. Große Eingriffe haben eine gesonderte Liste. `.ptcut` speichert die Änderungen relativ zur reproduzierbaren Grundwelt und prüft beim Laden deren Parameter.

Die Kennung PTCUT3 bindet Volumenänderungen an das Körpermodell aus Phase 1. Frühere PTCUT2- und PTCUT1-Dateien gehören zu älteren Grundwelten und lassen sich mit der jeweiligen Programmversion lesen. Die Volumenschicht ist über C++ nutzbar und getestet. Der sichtbare Renderer zeichnet die äußere Geländehaut. Für sichtbare Höhlen, Stollen und freigelegte Innenwände ist ein lokaler Volumenmesher der anschließende Integrationsschritt. Die Anwendung enthält keine Spielmechanik.

## Quellcode und Build

- `src/evolution.cpp` erzeugt System und Zusammensetzung aus dem Seed und führt die Zeitentwicklung des Körpers.
- `src/interior.cpp` ruft Magrathea auf und liest das Radialprofil, `src/stellar.cpp` ruft VPLanet STELLAR auf, `src/tools.cpp` startet beide Programme und verwaltet den Zwischenspeicher.
- `src/thermal.cpp` enthält die übertragene THERMINT-Wärmegeschichte, die Gezeitenheizung und die Regime.
- `src/planet.cpp` enthält geologische Zeitentwicklung, Abflussgraph, Geländeabfragen, Gesteinsklassen und Volumenänderungen.
- `src/lod.hpp` erzeugt die sechs balancierten Quadtrees und die Übergangsindizes.
- `src/renderer.cpp` und `shaders/planet.hlsl` bereiten Geometrie, Material und Beleuchtung für Direct3D 11 auf.
- `src/app.cpp` enthält das Windows-Fenster, den Inspektor, die Navigation, den asynchronen Generator und die GPU-Messung.
- `src/tests.cpp` prüft Determinismus, Maßstab, Geologie, Abbau und LOD-Topologie.
- `third_party` enthält die beim Build verwendeten Open-Source-Dateien und die zugehörigen Lizenztexte. Versionen und Herkunft sind in **QUELLEN.md** festgehalten.

## Build

Windows x64, Python 3.12 oder neuer sowie Visual Studio 2022 oder die Build Tools mit C++-Desktopentwicklung und Windows SDK werden benötigt. In PowerShell aus dem Ordner `native` ausführen.

```powershell
python prepare.py
.\build.cmd
.\Planetentechnologie.exe
```

[prepare.py](prepare.py) lädt die in [QUELLEN.md](QUELLEN.md) ausgewiesenen Quellarchive von GSL, Magrathea und VPLanet und prüft deren SHA-256 vor dem Entpacken. Die Archive bleiben lokal unter `build/`. Bei einem Prüfsummenfehler die Herkunft des Archivs prüfen. Eigene vorhandene Quellverzeichnisse werden nicht überschrieben.

[build.cmd](build.cmd) findet den Compiler über vswhere und baut die Fachprogramme in `tools/` sowie die Anwendung in `native/`. Beim erneuten Bauen werden vorhandene Fachprogramme und die statische GSL-Bibliothek wiederverwendet. Für einen vollständigen Neubau einen frischen Checkout verwenden. Zur Laufzeit werden auch die Shader und Tabellen im Projektverzeichnis benötigt.

## Prüfungen selbst wiederholen

In PowerShell aus diesem Ordner starten. `-Wait` wartet bei der Windows-GUI-Anwendung auf das Ergebnis. Ein Exitcode von 0 bedeutet Erfolg.

```powershell
(Start-Process .\Planetentechnologie.exe -ArgumentList '--self-test Prueflauf-Kern' -PassThru -Wait).ExitCode
(Start-Process .\Planetentechnologie.exe -ArgumentList '--ui-test Prueflauf-Bedienung' -PassThru -Wait).ExitCode
(Start-Process .\Planetentechnologie.exe -ArgumentList '--benchmark Prueflauf-GPU' -PassThru -Wait).ExitCode
```

Der Benchmark zeichnet mit **1440 × 900 Pixeln** Fensterinhalt und protokolliert die genaue Größe der Planetenansicht. Je Szene laufen zehn Aufwärmbilder und sechzig Messbilder. GPU-Zeitstempel erfassen Gelände und Bedienoberfläche. Die zusätzliche Framezeit enthält CPU-Vorbereitung und synchrones Warten auf die GPU. Der Benchmark arbeitet ohne VSync. Er misst die Renderingzeit und liefert keine garantierte Bildrate für jede Welt, Auflösung und Systemauslastung. PPM-Bilder zeigen die unveränderte Ausgabe einzelner Testbilder. Ausgewählte [Vergleichsdaten](reference/) sind im Repository abgelegt.

Die Kernprüfung schreibt Population.csv für 256 Keimzustände mit Körperart, Stern, Aufbau, Wärmezustand und Regime. THERMINT-Vergleich.csv stellt die übertragene Wärmegeschichte dem unveränderten VPLanet-Lauf der Erde gegenüber. Vergleichskoerper.csv rechnet Mond, Merkur, Mars, Erde, Io, Europa und Ganymed mit gemessenen Massen und Bahnen nach. Der erste Lauf startet Magrathea und VPLanet für jeden Körper und dauert einige Minuten; danach liegen die Ergebnisse im Ordner Zwischenspeicher. Der GPU-Test exportiert zusätzlich drei Zustände an denselben Koordinaten und Zeitvergleich.csv mit den zugehörigen Schicht- und Höhenwerten.
