#pragma once
// Wärmegeschichte von Kern und Mantel nach dem VPLanet-Modul THERMINT
// (Driscoll & Bercovici 2014, Driscoll & Barnes 2015; VPLanet, MIT-Lizenz).
//
// THERMINT rechnet mit festen Erdkonstanten: Kernradius, Mantelmasse,
// Schwere, Solidus über dem Erdradius. Hier steht jede dieser Konstanten als
// Erdwert mal Verhältnis der tatsächlichen Körpergröße zur Erde. Geometrie,
// Massen, Dichten und Zentraldruck stammen aus Magrathea. Mit Erdgeometrie
// ergeben sich exakt die THERMINT-Gleichungen; selfTest vergleicht das mit
// einem unveränderten VPLanet-Lauf.
//
// Gezeitenheizung folgt dem viskoelastischen Modell DB15 aus VPLanet EQTIDE
// mit fester Bahn. Die Einteilung in Tektonik-Regime ist eine eigene
// Umsetzung nach veröffentlichten Kriterien (siehe regime()).
#include <cstdint>
#include <functional>

enum class Regime : uint8_t { MagmaOcean, MobileLid, Episodic, StagnantLid, HeatPipe };
enum class IceRegime : uint8_t { None, Conductive, Convective, Frozen };
const char *regimeName(Regime r);
const char *iceRegimeName(IceRegime r);

struct ThermalBody {
    // Geometrie des Gesteinskörpers (unter einer eventuellen Wasser- oder Eisschicht)
    double rockRadius = 0, coreRadius = 0, mantleMass = 0, coreMass = 0, centralGPa = 0;
    // Hydrosphäre über dem Gestein; highPressureIce = Hochdruckeis am Boden (Magrathea-Phasen)
    double hydroMass = 0, hydroThickness = 0, highPressureIce = 0, surfaceGravity = 0;
    // Gezeiten: Masse des Zentralkörpers, große Halbachse, feste Exzentrizität
    double hostMass = 0, semiMajor = 0, eccentricity = 0;
    // Zerfallswärme in W als Funktion der Zeit seit Akkretion (Gyr), getrennt für Mantel und Kern
    std::function<double(double)> mantleRadiogenic, coreRadiogenic;
    // Episodische Tektonik: Phase und Periode der Lidumwälzung
    double overturnPhase = 0, overturnPeriodGyr = .4;
    bool fixedMobileLid = false; // nur für den Vergleich mit THERMINT (dort mobile Platten)
};

struct ThermalState {
    double tMan = 3000, tCore = 6000, ric = 0;
    // abgeleitete Größen nach dem letzten Schritt
    double tUMan = 0, tCMB = 0, viscUMan = 0, blUMan = 0, blLMan = 0, fMeltUMan = 0, meltFlux = 0;
    double hflowUMan = 0, hflowMelt = 0, hflowCMB = 0, radMan = 0, radCore = 0, tidal = 0;
    double rayleigh = 0, plateIndex = 0, lidThickness = 0, surfaceFlux = 0;
    double oceanThickness = 0, iceShell = 0;
    Regime regime = Regime::MagmaOcean;
    IceRegime ice = IceRegime::None;
};

// Integriert von t0 bis t1 (Gyr seit Akkretion). surfaceK(t) ist die mittlere
// Oberflächentemperatur, wet(t) gibt an, ob flüssiges Wasser die Lithosphäre schwächt.
void advance(const ThermalBody &b, ThermalState &s, double t0, double t1, const std::function<double(double)> &surfaceK,
             const std::function<bool(double)> &wet);
// Abgeleitete Größen und Regime zum Zeitpunkt t ohne Zeitschritt.
void evaluate(const ThermalBody &b, ThermalState &s, double t, double surfaceK, bool wet);
// Erdgeometrie exakt wie in THERMINT (für den Vergleichstest).
ThermalBody thermintEarth();
