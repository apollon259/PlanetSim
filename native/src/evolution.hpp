#pragma once
#include "interior.hpp"
#include "math.hpp"
#include "thermal.hpp"
#include <string>
constexpr int epochs = 40;
enum class BodyKind : uint8_t { Planet, Moon };
struct Epoch {
    double ageGyr = 0, mantleK = 0, surfaceK = 0, heatWm2 = 0, pressurePa = 0;
    double waterKg = 0, melt = 0, mobility = 0, runoff = 0;
    // Phase 1: Wärmegeschichte und Regime
    double coreK = 0, upperMantleK = 0, radiogenicW = 0, tidalW = 0, meltFraction = 0, meltFluxKgS = 0;
    double lidKm = 0, innerCoreKm = 0, plateIndex = 0, luminositySun = 0, iceShellKm = 0, oceanKm = 0;
    double surfaceIceKg = 0; // Platzhalter: gefrorenes Oberflächenwasser
    Regime regime = Regime::MagmaOcean;
    IceRegime ice = IceRegime::None;
};
// Vollständige Beschreibung eines Körpers vor der Entwicklung. Aus einem Seed
// erzeugt oder für Vergleichskörper aus Messwerten gesetzt.
struct BodySpec {
    std::string name;
    BodyKind kind = BodyKind::Planet;
    double starMass = 1, ageGyr = 4.5, orbitAU = 1, eccentricity = 0, albedo = .3;
    double giantMassKg = 0, giantRadiusM = 0, moonSemiM = 0; // nur bei Monden
    double massKg = 5.9722e24, coreFraction = .325, waterFraction = 2.3e-4, radioScale = 1;
    double gasFraction = 1e-6, tMan0 = 3000, tCore0 = 6000, overturnPhase = 0, overturnPeriodGyr = .4;
};
BodySpec bodyFromSeed(uint32_t seed);
struct Origin {
    BodySpec spec;
    double massKg = 0, coreFraction = 0, radius = 0, gravity = 0, starMass = 0, orbitAU = 0, ageGyr = 0,
           waterFraction = 0, radioScale = 0;
    double hydroMassKg = 0, rockRadius = 0, coreRadius = 0, highPressureIceM = 0;
    Interior interior; // Magrathea-Profil
    std::array<Epoch, epochs + 1> state{};
    explicit Origin(uint32_t seed);
    explicit Origin(const BodySpec &spec);
    bool icySurface(int epoch) const; // Oberfläche aus Eis statt Gestein (Platzhalter für Eisprozesse)
    std::string kindName() const;
    std::string starName() const;
};
enum class Material : uint8_t { Basement, Lava, Ejecta, Sediment };
inline const char *materialName(Material m) {
    switch (m) {
    case Material::Lava:
        return "Erstarrte Lava";
    case Material::Ejecta:
        return "Impakt-Auswurf";
    case Material::Sediment:
        return "Sediment";
    default:
        return "Grundgebirge";
    }
}
struct Layer {
    float metres;
    uint8_t epoch;
    Material material;
};
struct Column {
    std::vector<Layer> beds;
    double uplift = 0, subsidence = 0, eroded = 0, sediment = 0, lava = 0, ejecta = 0, excavation = 0,
           relaxation = 0;
    void lay(Material m, int when, double thickness) {
        if (thickness <= 0)
            return;
        if (!beds.empty() && beds.back().material == m && beds.back().epoch == when)
            beds.back().metres += (float)thickness;
        else
            beds.push_back({(float)thickness, (uint8_t)when, m});
    }
    void strip(double metres) {
        while (metres > 0 && !beds.empty()) {
            auto &b = beds.back();
            if (metres < b.metres) {
                b.metres -= (float)metres;
                break;
            }
            metres -= b.metres;
            beds.pop_back();
        }
    }
    Material at(double depth) const {
        for (auto it = beds.rbegin(); it != beds.rend(); ++it) {
            if (depth < it->metres)
                return it->material;
            depth -= it->metres;
        }
        return Material::Basement;
    }
};
