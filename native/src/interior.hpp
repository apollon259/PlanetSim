#pragma once
// Innerer Aufbau über Magrathea (Huang, Rice & Steffen 2022, MIT-Lizenz).
// Magrathea löst das hydrostatische Gleichgewicht mit Zustandsgleichungen für
// Eisenphasen, Silikatphasen und Wasser- und Eisphasen. Die Engine übergibt die
// Schichtmassen und die Oberflächentemperatur und liest das Radialprofil.
#include <string>
#include <vector>

struct InteriorLayer {
    std::string phase;             // Phasenname aus Magrathea
    double innerM = 0, outerM = 0; // Radien in Metern
    double bottomGPa = 0, topGPa = 0;
};
struct Interior {
    bool solved = false;                               // false: Magrathea fand keine Lösung, Werte aus Ersatzmodell
    double radius = 0, coreRadius = 0, rockRadius = 0; // m; rockRadius = Oberkante Silikatmantel
    double centralGPa = 0, cmbGPa = 0, rockTopGPa = 0;
    double coreDensity = 0, mantleDensity = 0, hydroDensity = 0; // kg/m³ Schichtmittel
    // Radius in der Hydrosphäre, an dem der Druck 0,6 GPa erreicht: darunter ist
    // Wasser auch bei 273 K als Hochdruckeis (Eis VI) fest. Ohne Hydrosphäre = rockRadius.
    double liquidLimitRadius = 0;
    std::vector<InteriorLayer> layers; // von innen nach außen, gleiche Phase zusammengefasst
};
// Massen in Erdmassen, Oberflächentemperatur in K.
Interior solveInterior(double coreME, double mantleME, double hydroME, double surfaceK);
