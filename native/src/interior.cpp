#include "interior.hpp"
#include "tools.hpp"
#include <cmath>
#include <map>
#include <mutex>
#include <sstream>
#include <tuple>

namespace {
constexpr double magratheaEarthRadius = 6378100.; // RE in Magrathea/define.h
constexpr double earthMass = 5.9722e24, pi = 3.14159265358979323846;
std::string configText(double core, double mantle, double hydro, double surfaceK) {
    // Eingabemodus 0 von Magrathea mit den Standard-Phasendiagrammen und den
    // empfohlenen Toleranzen aus run/mode0.cfg.
    char buf[2048];
    snprintf(buf, sizeof buf,
             "input_mode=0\n"
             "mass_of_core=%.9g\nmass_of_mantle=%.9g\nmass_of_hydro=%.9g\nmass_of_atm=0.0\n"
             "surface_temp=%.6g\ntemp_jump_1=0\ntemp_jump_2=0\ntemp_jump_3=0\n"
             "output_file=\"{DIR}/struktur.txt\"\n"
             "verbose=false\nP_surface=1E5\n"
             "core_phasedgm=\"Fe_default\"\nmantle_phasedgm=\"Si_default\"\n"
             "hydro_phasedgm=\"water_default\"\natm_phasedgm=\"gas_default\"\n"
             "ave_rho_core=15\nave_rho_mantle=5\nave_rho_hydro=2\nave_rho_atm=1E-3\n"
             "rho_eps_rel=1E-11\nT_eps_rel=1E-11\node_eps_rel0=1E-7\node_eps_rel1=1E-10\n"
             "R_eps_rel=2E-5\node_eps_rel2=1E-10\nP_eps_rel=1E-10\nfit_eps_rel=1E-4\n",
             core, mantle, hydro, surfaceK);
    return buf;
}
bool hydroPhase(const std::string &p) {
    for (const char *k : {"Ice", "Water", "H2O", "H20", "vdW", "water"})
        if (p.find(k) != std::string::npos)
            return true;
    return false;
}
bool corePhase(const std::string &p) { return p.rfind("Fe", 0) == 0; }
std::mutex memoLock;
std::map<std::tuple<double, double, double, double>, Interior> memo;
} // namespace

Interior solveInterior(double core, double mantle, double hydro, double surfaceK) {
    auto key = std::make_tuple(core, mantle, hydro, surfaceK);
    {
        std::lock_guard<std::mutex> g(memoLock);
        if (auto it = memo.find(key); it != memo.end())
            return it->second;
    }
    std::string text = tools::run("magrathea.exe", L"third_party\\Magrathea",
                                  {{"aufbau.cfg", configText(core, mantle, hydro, surfaceK)}},
                                  "\"{DIR}/aufbau.cfg\"", "struktur.txt");
    Interior r;
    std::istringstream in(text);
    std::string line;
    std::getline(in, line); // Kopfzeile
    struct Row {
        double r, p, m;
        std::string phase;
    };
    std::vector<Row> rows;
    while (std::getline(in, line)) {
        std::istringstream s(line);
        int index;
        Row row;
        double rho, t;
        if (!(s >> index >> row.r >> row.p >> row.m >> rho >> t))
            continue;
        std::getline(s, row.phase);
        size_t a = row.phase.find_first_not_of(" \t"), b = row.phase.find_last_not_of(" \t\r");
        row.phase = a == std::string::npos ? "" : row.phase.substr(a, b - a + 1);
        rows.push_back(row);
    }
    double total = core + mantle + hydro;
    if (rows.size() > 2 && std::abs(rows.back().m - total) < 1e-3 * total && rows.back().r > 0) {
        r.solved = true;
        r.radius = rows.back().r * magratheaEarthRadius;
        r.centralGPa = rows.front().p;
        r.coreRadius = 0;
        r.rockRadius = 0;
        for (size_t i = 0; i < rows.size(); i++) {
            const auto &row = rows[i];
            double radius = row.r * magratheaEarthRadius;
            if (corePhase(row.phase)) {
                r.coreRadius = radius;
                r.cmbGPa = row.p;
            } else if (!hydroPhase(row.phase)) {
                r.rockRadius = radius;
                r.rockTopGPa = row.p;
            }
            if (r.layers.empty() || r.layers.back().phase != row.phase)
                r.layers.push_back({row.phase, i ? rows[i - 1].r * magratheaEarthRadius : 0., radius,
                                    i ? rows[i - 1].p : row.p, row.p});
            else {
                r.layers.back().outerM = radius;
                r.layers.back().topGPa = row.p;
            }
        }
        if (r.rockRadius < r.coreRadius)
            r.rockRadius = r.coreRadius;
        r.liquidLimitRadius = r.rockRadius;
        for (size_t i = 1; i < rows.size(); i++)
            if (hydroPhase(rows[i].phase) && rows[i - 1].p >= .6 && rows[i].p < .6) {
                double f = (rows[i - 1].p - .6) / (rows[i - 1].p - rows[i].p);
                r.liquidLimitRadius = (rows[i - 1].r + f * (rows[i].r - rows[i - 1].r)) * magratheaEarthRadius;
            }
        auto shell = [](double a, double b) { return 4. / 3 * pi * (b * b * b - a * a * a); };
        if (core > 0 && r.coreRadius > 0)
            r.coreDensity = core * earthMass / shell(0, r.coreRadius);
        if (mantle > 0 && r.rockRadius > r.coreRadius)
            r.mantleDensity = mantle * earthMass / shell(r.coreRadius, r.rockRadius);
        if (hydro > 0 && r.radius > r.rockRadius)
            r.hydroDensity = hydro * earthMass / shell(r.rockRadius, r.radius);
    }
    std::lock_guard<std::mutex> g(memoLock);
    memo[key] = r;
    return r;
}
