#include "stellar.hpp"
#include "tools.hpp"
#include <algorithm>
#include <cmath>
#include <map>
#include <mutex>
#include <sstream>
#include <stdexcept>

namespace {
std::mutex memoLock;
std::map<std::pair<double, double>, StarTrack> memo;
double sample(const std::vector<double> &t, const std::vector<double> &v, double age, bool logScale) {
    if (t.empty())
        return 0;
    if (age <= t.front())
        return v.front();
    if (age >= t.back())
        return v.back();
    auto hi = std::upper_bound(t.begin(), t.end(), age) - t.begin();
    double f = (age - t[hi - 1]) / (t[hi] - t[hi - 1]);
    return logScale ? std::exp(std::log(v[hi - 1]) * (1 - f) + std::log(v[hi]) * f)
                    : v[hi - 1] * (1 - f) + v[hi] * f;
}
} // namespace

double StarTrack::luminosity(double age) const { return sample(ageGyr, luminositySun, age, true); }
double StarTrack::teff(double age) const { return sample(ageGyr, teffK, age, false); }

StarTrack starTrack(double massSun, double spanGyr) {
    auto key = std::make_pair(massSun, spanGyr);
    {
        std::lock_guard<std::mutex> g(memoLock);
        if (auto it = memo.find(key); it != memo.end())
            return it->second;
    }
    StarTrack s;
    s.massSun = massSun;
    char star[512], system[1024];
    // Der Stern ist beim Ende der Akkretion des Körpers 30 Mio. Jahre alt.
    snprintf(star, sizeof star,
             "sName star\nsaModules stellar\ndMass %.9g\ndAge %.9g\ndRadGyra 0.5\n"
             "sStellarModel baraffe\nbHaltEndBaraffeGrid 0\n"
             "saOutputOrder Time -Luminosity Temperature\n",
             massSun, s.startAgeGyr * 1e9);
    snprintf(system, sizeof system,
             "sSystemName stern\niVerbose 0\nbOverwrite 1\nsaBodyFiles star.in\n"
             "sUnitMass solar\nsUnitLength aU\nsUnitTime YEARS\nsUnitAngle d\nsUnitTemp K\n"
             "bDoLog 0\niDigits 10\nbDoForward 1\nbVarDt 1\ndEta 0.01\n"
             "dStopTime %.9g\ndOutputTime %.9g\n",
             spanGyr * 1e9, spanGyr * 1e9 / 80);
    // VPLanet liest und schreibt relativ zum Arbeitsordner: Start im temporären Ordner.
    std::string text = tools::run("vplanet.exe", L"", {{"vpl.in", system}, {"star.in", star}}, "vpl.in",
                                  "stern.star.forward");
    std::istringstream in(text);
    double t, l, teff;
    while (in >> t >> l >> teff)
        if (std::isfinite(l) && l > 0) {
            s.ageGyr.push_back(t / 1e9);
            s.luminositySun.push_back(l);
            s.teffK.push_back(teff);
        }
    if (s.ageGyr.size() < 2)
        throw std::runtime_error("VPLanet STELLAR lieferte keine Leuchtkraftentwicklung");
    std::lock_guard<std::mutex> g(memoLock);
    memo[key] = s;
    return s;
}
