#include "planet.hpp"
#include "lod.hpp"
#include "tools.hpp"
#include <future>
#include <sstream>
#include <thread>
#include <fstream>
#include <stdexcept>
#include <set>
#include <iomanip>
int selfTest(const std::filesystem::path &out) {
    std::filesystem::create_directories(out);
    std::ofstream log(out / "Selbsttest.txt");
    int cases = 0;
    auto require = [&](bool ok, const char *name) {
        log << (ok ? "OK   " : "FAIL ") << name << "\n";
        log.flush();
        if (!ok)
            throw std::runtime_error(name);
        ++cases;
    };
    Config cfg;
    Field a(cfg), b(cfg);
    cfg.radius = a.cfg.radius;
    bool same = true;
    for (size_t i = 0; i < a.terrain.size(); ++i) {
        auto x = a.terrain[i], y = b.terrain[i];
        same &= (x.x == y.x && x.y == y.y && x.z == y.z && x.w == y.w);
    }
    require(same, "Reproduzierbarer Atlas, gleicher Seed und gleiche Historie");
    require(a.erosionMassError < 1e-10, "Volumenbilanz der Erosion und Sedimentation in allen Zeitschritten");
    auto d = unit(V{.2, -.8, .51});
    V p = d * (cfg.radius + a.height(d));
    require(abs((len(p + d * .01) - len(p)) - .01) < 1e-8, "Radiale Verschiebung um 1 cm am Planetenradius");
    V tangent = unit(cross(d, V{1, 0, 0}));
    require(abs(len((p + tangent * .01) - p) - .01) < 1e-8, "Tangentiale Verschiebung um 1 cm");
    Crust crust(a);
    require(crust.density(p + d * .01) > .0099 && crust.density(p - d * .01) < -.0099,
            "Zentimeter beiderseits der Gesteinsoberfläche");
    V centre = p - d * 12;
    require(crust.excavate(centre, .04) && crust.density(centre) > .0399 && crust.density(centre + d * .05) < 0,
            "Lokaler 4-cm-Hohlraum unter 12 m Deckgebirge");
    require(crust.save(out / "test.ptcut"), "Speichern lokaler Volumenänderungen");
    Crust loaded(a);
    require(loaded.load(out / "test.ptcut") && abs(loaded.density(centre) - crust.density(centre)) < 1e-12,
            "Laden und identischer Hohlraum");
    cfg.steps = 4;
    Field early(cfg);
    require(abs(early.height(d) - a.height(d)) > 1, "Epochen beeinflussen das Relief");
    Crust wrong(early);
    require(!wrong.load(out / "test.ptcut"), "Keine Übernahme von Abbau in eine andere Historie");
    cfg.seed += 237;
    Field other(cfg);
    require(abs(other.height(d) - early.height(d)) > 1, "Unterschiedliche Seeds erzeugen anderes Relief");
    for (auto *f : {&a, &early, &other}) {
        bool finite = true;
        for (auto t : f->terrain)
            finite &= std::isfinite(t.x) && t.y >= 0 && t.z >= 0 && t.w >= 0;
        require(finite, "Endliche Höhen, gültige Prozesswerte");
        for (double lat : {-pi / 2, -.48, .0, .61, pi / 2})
            require(abs(f->height(direction(lat, -pi)) - f->height(direction(lat, pi))) < .0001,
                    "Längengradnaht und Pole");
    }
    Config initial{cfg.seed - 237, 0};
    Field embryo(initial);
    require(embryo.forms.empty() && embryo.majorImpacts == 0 && embryo.majorEruptions == 0,
            "Frühkörper vor allen geologischen Ereignissen");
    require(a.origin.massKg == embryo.origin.massKg && a.cfg.radius == embryo.cfg.radius,
            "Zeitvergleich erhält Identität und Masse");
    require(a.lavaMassError < 1e-6, "Geroutetes Lavavolumen entspricht dem erstarrten Volumen");
    require(a.budgetErrorMetres < 1e-6 && early.budgetErrorMetres < 1e-6,
            "Regionale Höhenbilanz einschließlich Impakten, Hebung, Relaxation und Transport");
    for (int k = 0; k <= early.cfg.steps; k++) {
        if (a.evolution[k].meanH != early.evolution[k].meanH ||
            a.evolution[k].meanLava != early.evolution[k].meanLava ||
            a.evolution[k].meanErosion != early.evolution[k].meanErosion)
            throw std::runtime_error("Divergenz beim Zeit-Replay");
    }
    require(true, "Identische Entwicklung bis zum gewählten Zeitpunkt im vollständigen und verkürzten Lauf");
    require(early.majorImpacts <= a.majorImpacts && early.majorEruptions <= a.majorEruptions,
            "Kausaler Ereignispräfix");
    {
        // Wärmegeschichte: Übertragung von THERMINT gegen den unveränderten VPLanet-Lauf der Erde.
        std::string vpl = "sSystemName ref\niVerbose 0\nbOverwrite 1\nsaBodyFiles sun.in earth.in\n"
                          "sUnitMass solar\nsUnitLength aU\nsUnitTime YEARS\nsUnitAngle d\nsUnitTemp K\n"
                          "bDoLog 0\niDigits 10\nbDoForward 1\nbVarDt 1\ndEta 0.1\ndStopTime 4.5e9\n"
                          "dOutputTime 1e7\n";
        std::string sun = "sName sun\ndMass 1\ndSemi 0\ndEcc 0\ndRadius 0.00135\ndLuminosity -1\n"
                          "sStellarModel none\nsaModules stellar\n";
        std::string earth = "sName earth\nsaModules radheat thermint\ndMass -1.0\ndRadius -1.0\n"
                            "dRotPeriod -1.0\ndObliquity 23.5\ndRadGyra 0.5\ndEcc 0.0167\ndSemi -1\n";
        for (const char *iso : {"40K", "232Th", "235U", "238U"})
            for (const char *res : {"Man", "Core", "Crust"})
                earth += std::string("d") + iso + "Power" + res + " -1\n";
        earth += "dTMan 3000\ndTCore 6000\ndActViscMan 3e5\nsaOutputOrder Time TMan TCore HflowUMan "
                 "HflowMeltMan HflowCMB -RadPowerMan -RadPowerCore RIC FMeltUMan\n";
        std::istringstream text(tools::run("vplanet.exe", L"", {{"vpl.in", vpl}, {"sun.in", sun}, {"earth.in", earth}},
                                           "vpl.in", "ref.earth.forward"));
        std::vector<std::array<double, 10>> rows;
        std::array<double, 10> r{};
        while (text >> r[0] >> r[1] >> r[2] >> r[3] >> r[4] >> r[5] >> r[6] >> r[7] >> r[8] >> r[9])
            rows.push_back(r);
        require(rows.size() > 400, "VPLanet THERMINT läuft als unverändertes Programm");
        auto column = [&](int c, double gyrs) {
            double y = gyrs * 1e9;
            for (size_t i = 1; i < rows.size(); i++)
                if (rows[i][0] >= y) {
                    double f = (y - rows[i - 1][0]) / (rows[i][0] - rows[i - 1][0]);
                    return rows[i - 1][c] * (1 - f) + rows[i][c] * f;
                }
            return rows.back()[c];
        };
        ThermalBody b = thermintEarth();
        b.mantleRadiogenic = [&](double t) { return column(6, t) * 1e12; };
        b.coreRadiogenic = [&](double t) { return column(7, t) * 1e12; };
        ThermalState st;
        st.tMan = 3000;
        st.tCore = 6000;
        bool close = true;
        double t = 0;
        std::ofstream cmp(out / "THERMINT-Vergleich.csv");
        cmp << "Zeit_Gyr,TMan_K,TMan_VPLanet_K,TCore_K,TCore_VPLanet_K,HflowUMan_TW,HflowUMan_VPLanet_TW,"
               "RIC_km,RIC_VPLanet_km\n";
        for (double T : {.5, 1., 2., 3., 4.5}) {
            advance(b, st, t, T, [](double) { return 300.; }, [](double) { return true; });
            t = T;
            close &= abs(st.tMan / column(1, T) - 1) < .01 && abs(st.tCore / column(2, T) - 1) < .01 &&
                     abs(st.hflowUMan / column(3, T) - 1) < .03;
            cmp << T << "," << st.tMan << "," << column(1, T) << "," << st.tCore << "," << column(2, T) << ","
                << st.hflowUMan / 1e12 << "," << column(3, T) / 1e12 << "," << st.ric / 1000 << ","
                << column(8, T) / 1000 << "\n";
        }
        require(close, "Wärmegeschichte stimmt mit VPLanet THERMINT überein (Erde, 0,5 bis 4,5 Mrd. J.)");
    }
    {
        // Vergleichskörper mit gemessenen Massen, Bahnen und Zusammensetzungen.
        struct Reference {
            BodySpec spec;
            double radiusKm;
        };
        auto planet = [](const char *name, double massKg, double core, double water, double orbit, double albedo,
                         double gas, double tMan) {
            BodySpec b;
            b.name = name;
            b.massKg = massKg;
            b.coreFraction = core;
            b.waterFraction = water;
            b.orbitAU = orbit;
            b.albedo = albedo;
            b.gasFraction = gas;
            b.tMan0 = tMan;
            b.tCore0 = 2 * tMan;
            b.ageGyr = 4.5;
            b.starMass = 1;
            b.eccentricity = 1e-4;
            return b;
        };
        auto jovian = [&](const char *name, double massKg, double core, double water, double semiKm, double ecc,
                          double albedo) {
            BodySpec b = planet(name, massKg, core, water, 5.2, albedo, 1e-9, 1700);
            b.kind = BodyKind::Moon;
            b.giantMassKg = 1.89813e27;
            b.giantRadiusM = 7.1492e7;
            b.moonSemiM = semiKm * 1000;
            b.eccentricity = ecc;
            return b;
        };
        std::vector<Reference> refs = {{planet("Mond", 7.342e22, .015, 1e-6, 1, .12, 1e-12, 1700), 1737.4},
                                       {planet("Merkur", 3.3011e23, .68, 1e-6, .387, .09, 1e-12, 1900), 2439.7},
                                       {planet("Mars", 6.4171e23, .24, 1e-4, 1.524, .25, 2e-7, 2300), 3389.5},
                                       {planet("Erde", 5.9722e24, .325, 2.3e-4, 1, .3, 1.2e-6, 3000), 6371.0},
                                       {jovian("Io", 8.9319e22, .2, 1e-6, 421700, .0041, .6), 1821.6},
                                       {jovian("Europa", 4.7998e22, .14, .08, 671034, .009, .67), 1560.8},
                                       {jovian("Ganymed", 1.4819e23, .13, .46, 1070412, .0013, .43), 2634.1}};
        std::ofstream log2(out / "Vergleichskoerper.csv");
        log2 << "Koerper,Radius_km,Radius_gemessen_km,Magrathea,Regime_heute,Eisregime,Ozean_km,Eisschale_km,"
                "Waermestrom_mW,Gezeiten_TW,Zerfall_TW,Manteltemperatur_K\n";
        std::map<std::string, Origin> made;
        std::vector<std::future<Origin>> jobs;
        for (auto &ref : refs)
            jobs.push_back(std::async(std::launch::async, [spec = ref.spec] { return Origin(spec); }));
        for (size_t i = 0; i < refs.size(); i++) {
            Origin o = jobs[i].get();
            auto &now = o.state.back();
            log2 << refs[i].spec.name << "," << o.radius / 1000 << "," << refs[i].radiusKm << ","
                 << (o.interior.solved ? "ja" : "Ersatz") << "," << regimeName(now.regime) << ","
                 << iceRegimeName(now.ice) << "," << now.oceanKm << "," << now.iceShellKm << "," << now.heatWm2 * 1000
                 << "," << now.tidalW / 1e12 << "," << now.radiogenicW / 1e12 << "," << now.mantleK << "\n";
            log2.flush();
            require(o.interior.solved && abs(o.radius / 1000 / refs[i].radiusKm - 1) < .05,
                    "Vergleichskörper: Magrathea-Radius innerhalb 5 % des gemessenen Radius");
            made.emplace(refs[i].spec.name, o);
        }
        auto regime = [&](const char *n) { return made.at(n).state.back().regime; };
        require(regime("Mond") == Regime::StagnantLid && regime("Merkur") == Regime::StagnantLid &&
                    regime("Mars") == Regime::StagnantLid,
                "Mond, Merkur und Mars heute mit starrer Kruste");
        require(regime("Erde") == Regime::MobileLid, "Erde heute mit mobilen Platten");
        auto &io = made.at("Io").state.back();
        require(regime("Io") == Regime::HeatPipe && io.tidalW > 10 * io.radiogenicW,
                "Io heute mit Wärmerohr-Vulkanismus, Gezeitenheizung über dem Zehnfachen der Zerfallswärme");
        auto &europa = made.at("Europa").state.back();
        require((europa.ice == IceRegime::Conductive || europa.ice == IceRegime::Convective) && europa.oceanKm > 10,
                "Europa: Eisschale über einem Ozean");
        auto &ganymede = made.at("Ganymed");
        require(ganymede.state.back().oceanKm > 10 && ganymede.highPressureIceM > 1e5,
                "Ganymed: Ozean zwischen Eisschale und Hochdruckeis");
    }
    double rmin = 1e30, rmax = 0, mmin = 1e30, mmax = 0;
    std::ofstream population(out / "Population.csv");
    population << "Seed,Art,Stern_Msun,Bahn_AE,EarthMass,Radius_km,Gravity,CoreFraction,WaterFraction,"
                  "Magrathea,Age_Gyr,Mantle_K,Core_K,HeatFlux_mW,Tidal_TW,Regime,Eisregime,Ozean_km,"
                  "Runoff,Pressure_bar\n";
    // Die Population läuft parallel: Magrathea und VPLanet rechnen als eigene Prozesse.
    std::vector<std::future<Origin>> pending;
    std::vector<Origin> worlds;
    unsigned parallel = std::max(2u, std::min(12u, std::thread::hardware_concurrency()));
    for (unsigned i = 0; i < 256; i++) {
        pending.push_back(std::async(std::launch::async, [i] { return Origin(i * 137279u); }));
        if (pending.size() == parallel || i == 255) {
            for (auto &p : pending)
                worlds.push_back(p.get());
            pending.clear();
        }
    }
    std::set<Regime> regimes, earlyRegimes;
    std::set<IceRegime> iceRegimes;
    int moons = 0, hydro = 0, solved = 0, redDwarfs = 0, superEarths = 0, tidallyHeated = 0;
    for (unsigned i = 0; i < 256; i++) {
        uint32_t seed = i * 137279u;
        const Origin &o = worlds[i];
        auto end = o.state.back();
        rmin = std::min(rmin, o.radius);
        rmax = std::max(rmax, o.radius);
        mmin = std::min(mmin, o.massKg);
        mmax = std::max(mmax, o.massKg);
        if (!std::isfinite(o.gravity) || abs(o.gravity - 6.67430e-11 * o.massKg / (o.radius * o.radius)) > 1e-10 ||
            end.waterKg > o.waterFraction * o.massKg || end.waterKg < 0 || end.mantleK < end.surfaceK ||
            !std::isfinite(end.coreK) || !std::isfinite(end.heatWm2))
            throw std::runtime_error("Unplausible Entwicklung");
        regimes.insert(end.regime);
        for (int k = 1; k <= 10; k++)
            earlyRegimes.insert(o.state[k].regime);
        iceRegimes.insert(end.ice);
        moons += o.spec.kind == BodyKind::Moon;
        hydro += o.hydroMassKg > 0;
        solved += o.interior.solved;
        redDwarfs += o.starMass < .6;
        superEarths += o.massKg > 2 * 5.9722e24;
        tidallyHeated += end.tidalW > end.radiogenicW;
        population << seed << "," << o.kindName() << "," << o.starMass << "," << o.orbitAU << ","
                   << o.massKg / 5.9722e24 << "," << o.radius / 1000 << "," << o.gravity << "," << o.coreFraction << ","
                   << o.waterFraction << "," << (o.interior.solved ? "ja" : "Ersatz") << "," << o.ageGyr << ","
                   << end.mantleK << "," << end.coreK << "," << end.heatWm2 * 1000 << "," << end.tidalW / 1e12 << ","
                   << regimeName(end.regime) << "," << iceRegimeName(end.ice) << "," << end.oceanKm << "," << end.runoff
                   << "," << end.pressurePa / 1e5 << "\n";
    }
    require(solved >= 243, "Magrathea löst mindestens 95 % des inneren Aufbaus der Population");
    require(moons > 30 && hydro > 30 && redDwarfs > 60 && superEarths > 20,
            "Population: Planeten und Monde, Gesteins- und Eiswelten, rote Zwerge, Supererden");
    require(regimes.count(Regime::MobileLid) && regimes.count(Regime::StagnantLid) &&
                (regimes.count(Regime::HeatPipe) || regimes.count(Regime::Episodic)),
            "Population: mobile Platten, starre Kruste und Wärmerohr oder episodische Tektonik heute");
    require(earlyRegimes.count(Regime::MagmaOcean) || earlyRegimes.count(Regime::HeatPipe),
            "Population: heiße Frühphasen mit Magmaozean oder Wärmerohr");
    require(iceRegimes.count(IceRegime::Conductive) + iceRegimes.count(IceRegime::Convective) > 0 &&
                iceRegimes.count(IceRegime::Frozen) > 0,
            "Population: Eisschalen über Ozeanen und durchgefrorene Eisschichten");
    require(tidallyHeated > 0, "Population: Körper mit Gezeitenheizung über der Zerfallswärme");
    bool layersOK = true;
    double deposits = 0;
    for (auto &col : a.columns) {
        double depth = 0;
        int last = 0;
        for (auto bed : col.beds) {
            layersOK &= bed.epoch >= last && bed.epoch <= a.cfg.steps && bed.metres > 0;
            last = bed.epoch;
            depth += bed.metres;
        }
        deposits += depth;
        layersOK &= depth <= col.lava + col.ejecta + col.sediment + .03;
    }
    require(layersOK && deposits > 0, "Schichtfolge, positive Mächtigkeit und Materialbudget");
    for (unsigned seed : {0u, 2194833u, 17831u, 686395u}) {
        Config c{seed, epochs};
        Field f(c);
        require(std::isfinite(f.height(d)) && f.erosionMassError < 1e-10 && f.availableSites[2] &&
                    f.budgetErrorMetres < 1e-6,
                "Vollständiger Planet: endliches Relief, Sedimentbilanz und Impakte");
    }
    for (int mask = 0; mask < 16; mask++) {
        auto ids = indices(mask);
        double area = 0;
        std::map<std::pair<int, int>, int> edges;
        for (size_t i = 0; i < ids.size(); i += 3) {
            auto a = ids[i], b = ids[i + 1], c = ids[i + 2];
            int ax = a % 17, ay = a / 17, bx = b % 17, by = b / 17, cx = c % 17, cy = c / 17;
            area += ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) * .5;
            for (auto e : {std::pair<int, int>{a, b}, {b, c}, {c, a}}) {
                if (e.first > e.second)
                    std::swap(e.first, e.second);
                edges[e]++;
            }
        }
        bool edgeOK = area == 256;
        for (auto [edge, count] : edges)
            if (count == 1) {
                auto [a, b] = edge;
                int xa = a % 17, xb = b % 17, ya = a / 17, yb = b / 17;
                int side = xa == xb && xa == 0    ? 0
                           : xa == xb && xa == 16 ? 1
                           : ya == yb && ya == 0  ? 2
                           : ya == yb && ya == 16 ? 3
                                                  : -1;
                edgeOK &= side >= 0 && abs(xa - xb) + abs(ya - yb) == ((side >= 0 && (mask & (1 << side))) ? 2 : 1);
            } else
                edgeOK &= count == 2;
        require(edgeOK, "LOD-Stichmuster: geschlossene Fläche, korrekte Randsegmente");
    }
    for (V n : {unit(V{1, 1, 1}), V{0, -1, 0}, unit(V{1, .4, 1}), d}) {
        for (double h : {8000000., 1000., .03}) {
            Cover cover;
            cover.build(n, h, cfg.radius, .65);
            bool balance = true;
            double surface = 0;
            for (auto [t, m] : cover.leaves) {
                surface += 4 * t.half() * t.half();
                for (int s = 0; s < 4; s++) {
                    auto nb = cover.neighbour(t, s);
                    balance &= nb.level >= t.level - 1;
                    if (nb.level < t.level)
                        balance &= (m & (1 << s)) != 0;
                }
            }
            require(balance && abs(surface - 24.) < 1e-9, "Geschlossene Cube-Sphere und balancierte LOD-Nachbarn");
        }
    }
    log << cases << " Prüfungen bestanden.\n";
    return 0;
}
