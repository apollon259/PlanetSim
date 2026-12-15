#include "evolution.hpp"
#include "../third_party/VPLanet/decay.hpp"
#include "stellar.hpp"
#include <fstream>
#include <stdexcept>
namespace {
constexpr double earthMass = 5.9722e24, earthRadius = 6371000., gyr = 3.15576e16, au = 1.495978707e11;
constexpr double sunLuminosity = 3.828e26, sigmaSB = 5.670374419e-8, bigG = 6.67430e-11;
constexpr double jupiterMass = 1.89813e27, jupiterRadius = 7.1492e7;
constexpr double earthMantle = .6712 * 5.9742e24, earthCore = .325 * 5.9742e24; // THERMINT-Bezug
// Schichten aus Magrathea gelten ab diesem Wasseranteil als eigene Hydrosphäre.
// Darunter bleibt Wasser ein Spurenbestandteil von Mantel und Oberfläche.
constexpr double hydrosphereFraction = .005;
using Curve = std::vector<std::pair<double, double>>;
Curve readCurve(const char *name) {
    std::ifstream in(std::string("third_party/Zeng/") + name);
    Curve out;
    double m, r;
    while (in >> m >> r) {
        if (m <= 0 || r <= 0 || (!out.empty() && m <= out.back().first))
            throw std::runtime_error("Ungültige Innenmodell-Tabelle");
        out.emplace_back(m, r);
    }
    if (out.size() < 2)
        throw std::runtime_error("Masse-Radius-Tabelle fehlt");
    return out;
}
double radiusAt(const Curve &c, double m) {
    m = std::clamp(m, c.front().first, c.back().first);
    auto hi = std::lower_bound(c.begin(), c.end(), m, [](auto x, double v) { return x.first < v; });
    if (hi == c.begin())
        return hi->second;
    auto lo = hi - 1;
    return exp(mix(log(lo->second), log(hi->second), log(m / lo->first) / log(hi->first / lo->first)));
}
// Gegenprobe und Ersatz, falls Magrathea keine Lösung findet: Zeng-Kurven.
double zengRadius(double rockME, double coreFraction) {
    static const Curve silicate = readCurve("massradiusmgsio3.txt"),
                       mixed = readCurve("massradiusEarthlikeRocky.txt"), iron = readCurve("massradiusFe.txt");
    double rMix = radiusAt(mixed, rockME);
    return earthRadius * (coreFraction < .325 ? mix(radiusAt(silicate, rockME), rMix, coreFraction / .325)
                                              : mix(rMix, radiusAt(iron, rockME), (coreFraction - .325) / .675));
}
double decayPower(double age, double k40, double th232, double u238, double u235) {
    auto heat = [&](double atoms, double tau, double energy) {
        return -vpl::fdDNumRadDt(atoms, tau, age * gyr) * energy;
    };
    return heat(k40, HALFLIFE40K, ENERGY40K) + heat(th232, HALFLIFE232TH, ENERGY232TH) +
           heat(u238, HALFLIFE238U, ENERGY238U) + heat(u235, HALFLIFE235U, ENERGY235U);
}
double logUniform(double lo, double hi, double u) { return lo * pow(hi / lo, u); }
} // namespace

BodySpec bodyFromSeed(uint32_t seed) {
    Random rng{seed ^ 0x5d2c7e19u};
    for (int i = 0; i < 6; i++)
        rng.next();
    BodySpec b;
    b.name = "";
    // Stern: Baraffe-Modelle in VPLanet decken 0,08 bis 1,35 Sonnenmassen ab.
    b.starMass = logUniform(.08, 1.35, rng.next());
    double lifetime = std::min(10., 10. / pow(b.starMass, 2.5));
    b.ageGyr = mix(.8, lifetime, rng.next());
    // Schneegrenze nach Ida & Lin 2005: 2,7 AE (M/Msun)^2
    double snow = 2.7 * b.starMass * b.starMass;
    double mainSequenceL = pow(b.starMass, b.starMass < .43 ? 2.3 : 4.0) * (b.starMass < .43 ? .23 : 1.);
    b.kind = rng.next() < .28 ? BodyKind::Moon : BodyKind::Planet;
    double metal = mix(.12, .52, rng.next()), hydration = pow(10., mix(-6., -3., rng.next()));
    double location; // Bahn relativ zur Schneegrenze, bestimmt Eisanteil
    if (b.kind == BodyKind::Planet) {
        // Innen bis zu etwa 1300 K Gleichgewichtstemperatur, außen bis 15 Schneegrenzen
        double inner = sqrt(mainSequenceL) * pow(278.6 / 1300., 2);
        b.orbitAU = logUniform(inner, 15 * snow, rng.next());
        location = b.orbitAU / snow;
        b.massKg = earthMass * logUniform(.01, 10., rng.next());
        b.eccentricity = pow(10., mix(-3., -1., rng.next()));
        // Innen nah am Stern: Mantelverlust durch frühe Großeinschläge möglich (Merkur)
        if (location < .3 && rng.next() < .3)
            metal = mix(.5, .72, rng.next());
    } else {
        b.giantMassKg = jupiterMass * logUniform(.1, 5., rng.next());
        b.giantRadiusM = jupiterRadius * mix(.8, 1.15, rng.next());
        b.orbitAU = snow * logUniform(.5, 10., rng.next());
        double inRadii = logUniform(5., 40., rng.next());
        b.moonSemiM = inRadii * b.giantRadiusM;
        b.massKg = earthMass * logUniform(.002, .06, rng.next());
        // Erzwungene Exzentrizität durch Bahnresonanz (Io, Europa) bei einem Teil der Monde
        b.eccentricity = rng.next() < .5 ? pow(10., mix(-3.3, -1.9, rng.next())) : 1e-4;
        // Schneegrenze in der Scheibe um den Gasriesen: innere Monde gesteinsreich
        location = (b.orbitAU / snow) * sm(5, 16, inRadii);
    }
    double ice = location < .7 ? 0 : location < 1 ? mix(.002, .08, rng.next()) : mix(.08, .5, rng.next());
    int parcels = 24 + int(30 * rng.next());
    double coreKg = 0, waterKg = 0, total = 0;
    for (int i = 0; i < parcels; i++) {
        double share = mix(.6, 1.4, rng.next());
        total += share;
        coreKg += share * std::clamp(metal + .14 * (rng.next() - .5), .03, .8);
        waterKg += share * (hydration * mix(.2, 1.8, rng.next()) + ice * mix(.8, 1.2, rng.next()));
    }
    b.waterFraction = std::min(.55, waterKg / total);
    b.coreFraction = coreKg / total * (1 - b.waterFraction);
    b.radioScale = mix(.35, 2.25, rng.next());
    b.gasFraction = pow(10., mix(-9.1, -6.2, rng.next()));
    b.albedo = b.waterFraction > hydrosphereFraction && location > .9 ? mix(.45, .7, rng.next())
                                                                      : mix(.08, .3, rng.next());
    // Akkretionswärme wächst mit der Bindungsenergie: kleine Körper starten kühler.
    double size = sat(log10(b.massKg / earthMass / .01) / 2.);
    b.tMan0 = mix(1650, 3000, size) + 150 * (rng.next() - .5);
    b.tCore0 = 2 * b.tMan0;
    b.overturnPhase = rng.next();
    b.overturnPeriodGyr = mix(.25, .8, rng.next());
    return b;
}

Origin::Origin(uint32_t seed) : Origin(bodyFromSeed(seed)) {}

Origin::Origin(const BodySpec &b) : spec(b) {
    massKg = b.massKg;
    starMass = b.starMass;
    orbitAU = b.orbitAU;
    ageGyr = b.ageGyr;
    radioScale = b.radioScale;
    waterFraction = b.waterFraction;
    hydroMassKg = waterFraction >= hydrosphereFraction ? massKg * waterFraction : 0;
    double traceWater = massKg * waterFraction - hydroMassKg;
    double rockKg = massKg - hydroMassKg;
    double coreKg = massKg * b.coreFraction, mantleKg = rockKg - coreKg;
    coreFraction = b.coreFraction;
    StarTrack star = starTrack(b.starMass, b.ageGyr);
    auto luminosity = [&](double t) { return star.luminosity(t) * sunLuminosity; };
    double distance = b.orbitAU * au;
    auto equilibrium = [&](double t) {
        return pow(luminosity(t) * (1 - b.albedo) / (16 * pi * sigmaSB * distance * distance), .25);
    };
    // Magrathea: Schichtmassen in Erdmassen, Oberflächentemperatur heute. Die
    // Eistabellen (SeaFreeze) beginnen bei 100 K; kältere Eisoberflächen werden
    // für den Aufbau mit 100 K gerechnet, der Radius ändert sich dadurch kaum.
    interior = solveInterior(coreKg / earthMass, mantleKg / earthMass, hydroMassKg / earthMass,
                             std::max(hydroMassKg > 0 ? 100. : 20., equilibrium(b.ageGyr)));
    if (interior.solved) {
        radius = interior.radius;
        rockRadius = interior.rockRadius;
        coreRadius = interior.coreRadius;
        highPressureIceM = std::max(0., interior.liquidLimitRadius - rockRadius);
    } else {
        rockRadius = zengRadius(rockKg / earthMass, coreKg / rockKg);
        coreRadius = cbrt(3 * coreKg / (4 * pi * 11000.));
        radius = cbrt(pow(rockRadius, 3) + 3 * hydroMassKg / (4 * pi * 1100.));
    }
    gravity = bigG * massKg / (radius * radius);

    ThermalBody tb;
    tb.rockRadius = rockRadius;
    tb.coreRadius = coreRadius;
    tb.mantleMass = mantleKg;
    tb.coreMass = coreKg;
    tb.centralGPa = interior.solved ? interior.centralGPa : 364 * pow(rockKg / earthMass, 1.2);
    tb.hydroMass = hydroMassKg;
    tb.hydroThickness = radius - rockRadius;
    tb.highPressureIce = highPressureIceM;
    tb.surfaceGravity = gravity;
    if (b.kind == BodyKind::Moon) {
        tb.hostMass = b.giantMassKg;
        tb.semiMajor = b.moonSemiM;
    } else {
        tb.hostMass = b.starMass * 1.98847e30;
        tb.semiMajor = distance;
    }
    tb.eccentricity = b.eccentricity;
    double mantleScale = radioScale * mantleKg / earthMantle, coreScale = radioScale * coreKg / earthCore;
    tb.mantleRadiogenic = [=](double t) {
        return mantleScale * decayPower(t, ENUMMAN40K, ENUMMAN232TH, ENUMMAN238U, ENUMMAN235U);
    };
    tb.coreRadiogenic = [=](double t) {
        return coreScale * decayPower(t, ENUMCORE40K, ENUMCORE232TH, ENUMCORE238U, ENUMCORE235U);
    };
    tb.overturnPhase = b.overturnPhase;
    tb.overturnPeriodGyr = b.overturnPeriodGyr;

    ThermalState thermal;
    thermal.tMan = b.tMan0;
    thermal.tCore = b.tCore0;
    double area = 4 * pi * radius * radius;
    double gas = 0, water = 0, remainingGas = massKg * b.gasFraction, reservoir = traceWater;
    double escape = sqrt(2 * gravity * radius);
    double surfaceK = equilibrium(0);
    bool wet = false;
    auto record = [&](Epoch &s, double age) {
        s.ageGyr = age;
        s.mantleK = thermal.tMan;
        s.upperMantleK = thermal.tUMan;
        s.coreK = thermal.tCore;
        s.heatWm2 = thermal.surfaceFlux;
        s.radiogenicW = thermal.radMan + thermal.radCore;
        s.tidalW = thermal.tidal;
        s.meltFraction = thermal.fMeltUMan;
        s.meltFluxKgS = thermal.meltFlux;
        s.lidKm = thermal.lidThickness / 1000;
        s.innerCoreKm = thermal.ric / 1000;
        s.plateIndex = thermal.plateIndex;
        s.regime = thermal.regime;
        s.ice = thermal.ice;
        s.iceShellKm = thermal.iceShell / 1000;
        s.oceanKm = thermal.oceanThickness / 1000;
        s.luminositySun = luminosity(age) / sunLuminosity;
        // Übergabe an die Geländeentwicklung: vulkanische Aktivität und Krustenmobilität.
        s.melt = sat(log10(1 + thermal.meltFlux / 1e4) / 6);
        switch (thermal.regime) {
        case Regime::MobileLid:
            s.mobility = .75 + .25 * sat((thermal.plateIndex - .2) / .2);
            break;
        case Regime::Episodic:
            s.mobility = .35;
            break;
        case Regime::HeatPipe:
            s.mobility = .12;
            break;
        case Regime::MagmaOcean:
            s.mobility = 0;
            break;
        default:
            s.mobility = .06;
        }
        if (thermal.ice != IceRegime::None) {
            // Eiskruste: kein Silikatvulkanismus an der Oberfläche, Mobilität aus der Eisschale.
            s.melt = 0;
            s.mobility = thermal.ice == IceRegime::Convective ? .25 : .06;
        }
    };
    evaluate(tb, thermal, 0, surfaceK, false);
    for (int k = 0; k <= epochs; k++) {
        double span = k ? ageGyr / epochs : 0;
        int sub = std::max(1, (int)ceil(span / .008));
        double dt = span / sub;
        Epoch s{};
        if (!k)
            record(s, 0);
        for (int i = 0; i < sub; i++) {
            double start = ageGyr * (k - 1) / epochs + i * dt, age = start + dt;
            advance(tb, thermal, start, age, [&](double) { return surfaceK; }, [&](double) { return wet; });
            record(s, age);
            double stellarFlux = luminosity(age) / sunLuminosity / (b.orbitAU * b.orbitAU);
            double retention = sm(1100, 10000, escape);
            s.pressurePa = gas * gravity / area;
            double greenhouse = std::min(94., 12 * log1p(s.pressurePa / 45000.));
            surfaceK = pow(pow(equilibrium(age), 4) + thermal.surfaceFlux / sigmaSB, .25) + greenhouse;
            s.surfaceK = surfaceK;
            // Platzhalter Atmosphäre und Wasser: Ausgasung mit der Schmelzaktivität,
            // Verlust nach Fluchtgeschwindigkeit und Einstrahlung.
            double extraction = 1 - exp(-dt * (.035 + .8 * s.melt));
            double dg = remainingGas * extraction, dw = reservoir * extraction;
            remainingGas -= dg;
            reservoir -= dw;
            gas += dg;
            water += dw;
            double loss = dt * (1 - retention) * stellarFlux * (.14 + 2.6 * exp(-age / .65));
            gas *= exp(-loss);
            water *= exp(-loss * (.05 + sm(305, 420, surfaceK)));
            s.waterKg = water;
            double waterColumn = water / area, pressure = gas * gravity / area;
            double vapour = 611.2 * exp(17.67 * (surfaceK - 273.15) / (surfaceK - 29.65));
            s.runoff = sm(0, 2500, waterColumn) * sm(250, 285, surfaceK) * (1 - sm(342, 390, surfaceK)) *
                       sm(.64, 1.4, pressure / std::max(611., vapour));
            s.surfaceIceKg = surfaceK < 273.15 ? water : 0;
            s.pressurePa = pressure;
            // Flüssiges Wasser an der Gesteinsoberfläche senkt die Festigkeit der Lithosphäre.
            wet = s.runoff > .02 ||
                  (waterColumn > 100 && surfaceK > 273.15 && surfaceK < 373 && pressure > 611) ||
                  (hydroMassKg > 0 && thermal.oceanThickness > 0 && highPressureIceM <= 0);
        }
        if (!k)
            s.surfaceK = surfaceK;
        state[k] = s;
    }
}

bool Origin::icySurface(int epoch) const {
    const auto &s = state[std::clamp(epoch, 0, epochs)];
    return hydroMassKg > 0 && s.surfaceK < 273.15;
}
std::string Origin::kindName() const {
    if (spec.kind == BodyKind::Moon)
        return hydroMassKg > 0 ? "Eismond eines Gasriesen" : "Gesteinsmond eines Gasriesen";
    if (hydroMassKg > .1 * massKg)
        return "Wasser- und Eiswelt";
    if (hydroMassKg > 0)
        return "Gesteinsplanet mit Hydrosphäre";
    return massKg > 2 * earthMass ? "Supererde" : "Gesteinsplanet";
}
std::string Origin::starName() const {
    const char *cls = starMass < .6 ? "M" : starMass < .9 ? "K" : starMass < 1.1 ? "G" : "F";
    return std::string(cls) + "-Stern";
}
