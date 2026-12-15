#include "planet.hpp"
#include "FastNoiseLite.h"
extern "C" {
#include "topotoolbox.h"
}
#include <chrono>
#include <fstream>
#include <numeric>
#include <thread>
#include <iomanip>
namespace {
constexpr int L = 224, B = 113;
int cell(int x, int y) {
    if (y <= 0)
        return 0;
    if (y >= B - 1)
        return (B - 2) * L + 1;
    return 1 + (y - 1) * L + (x + L) % L;
}
struct Plate {
    V centre, spin;
    double crust;
};
struct Node {
    V n, warp;
    double h = 0, base = 0, compression = 0, rift = 0, lava = 0, sed = 0, continent = 0, flow = 0,
           strainBelt = 0;
};
struct Feature {
    V n;
    double size, age, rough;
    bool volcanic;
};
double gnoise(const FastNoiseLite &n, V p, double f) { return n.GetNoise(p.x * f, p.y * f, p.z * f); }
F4 readMap(const std::vector<F4> &a, V n, int w, int h) {
    double x = (atan2(n.z, n.x) / (2 * pi) + .5) * w - .5;
    double y = (asin(std::clamp(n.y, -1., 1.)) / pi + .5) * (h - 1);
    int ix = (int)floor(x), iy = std::min((int)y, h - 2);
    int x0 = (ix + w) % w, x1 = (x0 + 1) % w;
    return blend(blend(a[iy * w + x0], a[iy * w + x1], float(x - floor(x))),
                 blend(a[(iy + 1) * w + x0], a[(iy + 1) * w + x1], float(x - floor(x))), float(y - iy));
}
template <class F> void parallelRows(int rows, F fn) {
    int threads = std::clamp((int)std::thread::hardware_concurrency() - 1, 1, 8);
    std::vector<std::thread> pool;
    for (int t = 0; t < threads; ++t)
        pool.emplace_back([&, t] {
            for (int y = t; y < rows; y += threads)
                fn(y);
        });
    for (auto &thread : pool)
        thread.join();
}
} // namespace
Field::Field(Config c, std::atomic<int> *progress) : cfg(c), origin(c.seed) {
    c.radius = cfg.radius = origin.radius;
    c.steps = cfg.steps = std::clamp(c.steps, 0, epochs);
    auto start = std::chrono::steady_clock::now();
    if (progress)
        *progress = 1;
    Random rng{c.seed};
    FastNoiseLite noiseFn((int)(c.seed & 0x7fffffffu));
    noiseFn.SetFrequency(1.f);
    noiseFn.SetNoiseType(FastNoiseLite::NoiseType_OpenSimplex2);
    const double reliefScale = std::clamp(pow(9.81 / origin.gravity, .48), .52, 2.4);
    climate = origin.state[c.steps].runoff;
    std::vector<Plate> plates(std::clamp(int(7 + 10 * sqrt(c.radius / 6371000.) + 4 * rng.next()), 7, 30));
    std::array<V, 8> plumes;
    for (auto &plume : plumes)
        plume = rng.sphere();
    std::vector<Feature> volcanicSites;
    int index = 0;
    for (auto &p : plates) {
        // A jittered Fibonacci distribution avoids empty hemispheres.
        double y = 1 - 2 * (index + .5) / plates.size(), a = index * 2.39996323 + rng.next() * .42;
        p.centre = unit(V{sqrt(1 - y * y) * cos(a), y, sqrt(1 - y * y) * sin(a)} + rng.sphere() * .11);
        p.spin = rng.sphere() * (.0018 + .004 * rng.next());
        p.crust = sat(.13 + .65 * rng.next() + .42 * (.33 - origin.coreFraction));
        ++index;
    }
    std::vector<Node> nodes(cell(0, B - 1) + 1);
    columns.resize(nodes.size());
    std::vector<std::vector<std::pair<int, double>>> graph(nodes.size());
    std::vector<float> area(nodes.size()), acc(nodes.size()), runoffArea(nodes.size()),
        fractions(nodes.size(), 1);
    std::vector<ptrdiff_t> order(nodes.size()), src, dst;
    double dlat = pi / (B - 1), dlon = 2 * pi / L;
    for (int y = 0; y < B; ++y) {
        double lat = -pi / 2 + y * dlat;
        int count = (y == 0 || y == B - 1) ? 1 : L;
        for (int x = 0; x < count; ++x) {
            int i = cell(x, y);
            auto &a = nodes[i];
            a.n = direction(lat, ((x + .5) / L - .5) * 2 * pi);
            a.warp = unit(a.n + V{gnoise(noiseFn, a.n, 2.1), gnoise(noiseFn, a.n + V{4, 5, 0}, 2.1),
                                  gnoise(noiseFn, a.n + V{1, 2, 7}, 2.1)} *
                                    .104);
            a.base = 1200 * gnoise(noiseFn, a.n, 2.2) + 680 * gnoise(noiseFn, a.n, 5) +
                     220 * gnoise(noiseFn, a.n, 12);
            a.base *= reliefScale;
            a.h = a.base;
            a.continent = .25 + .18 * gnoise(noiseFn, a.n, 2);
            area[i] =
                (float)(c.radius * c.radius *
                        (sin(std::min(pi / 2, lat + dlat / 2)) - sin(std::max(-pi / 2, lat - dlat / 2))) * 2 *
                        pi / count);
        }
    }
    for (int y = 0; y < B; y++)
        for (int x = 0; x < ((y == 0 || y == B - 1) ? 1 : L); x++) {
            int i = cell(x, y);
            auto link = [&](int j) {
                if (j != i)
                    graph[i].push_back({j, c.radius * len(nodes[i].n - nodes[j].n)});
            };
            if (y == 0 || y == B - 1) {
                for (int k = 0; k < L; k++)
                    link(cell(k, y == 0 ? 1 : B - 2));
            } else {
                for (int dy = -1; dy <= 1; ++dy)
                    for (int dx = -1; dx <= 1; ++dx)
                        link(cell(x + dx, y + dy));
            }
        }
    struct Reach {
        ptrdiff_t receiver = -1;
        double depth = 0, width = 0, areaKm2 = 0, burial = 0;
        int lastActive = 0;
    };
    std::vector<Reach> drainage(nodes.size());
    std::iota(order.begin(), order.end(), 0);
    double totalArea = 4 * pi * c.radius * c.radius;
    for (size_t j = 0; j < nodes.size(); j++)
        evolution[0].meanH += nodes[j].h * area[j] / totalArea;
    std::vector<float> lavaSources(nodes.size()), lavaLoad(nodes.size()), lavaTransfer(nodes.size());
    for (int epoch = 0; epoch < c.steps; ++epoch) {
        std::fill(lavaSources.begin(), lavaSources.end(), 0.f);
        auto &state = origin.state[epoch + 1];
        const double tectonic = state.mobility, wet = state.runoff, dt = origin.ageGyr / epochs;
        const double thermal = state.melt;
        for (auto &p : plates)
            p.centre = unit(p.centre + cross(p.spin, p.centre) * (tectonic * dt * 130));
        for (auto &a : nodes) {
            int i1 = 0, i2 = 0;
            double best = -2, second = -2;
            for (int j = 0; j < (int)plates.size(); j++) {
                double score = dot(a.warp, plates[j].centre);
                if (score > best) {
                    i2 = i1;
                    second = best;
                    i1 = j;
                    best = score;
                } else if (score > second) {
                    second = score;
                    i2 = j;
                }
            }
            auto &p = plates[i1];
            auto &q = plates[i2];
            V border = unit(q.centre - p.centre);
            double distance = (best - second) / std::max(.15, len(q.centre - p.centre));
            double belt = exp(-distance * distance / .007);
            double approach = dot(cross(p.spin - q.spin, a.n), border) * 280;
            double uplift = belt * sat(approach) * tectonic, rift = belt * sat(-approach) * tectonic;
            double composition = mix((p.crust + q.crust) / 2, p.crust, sm(0, .15, distance));
            a.continent = mix(a.continent, sat(composition + .34 * uplift * wet - .22 * rift),
                              1 - exp(-dt * (.5 + thermal)));
            a.strainBelt = mix(a.strainBelt, distance, 1 - exp(-8 * dt));
            a.compression = sat(a.compression * exp(-dt * (.24 + .32 * wet)) + uplift * (1 - exp(-2.2 * dt)));
            a.rift = mix(a.rift, rift, .21);
            double target = a.base + (a.continent - .48) * 2900 * tectonic;
            auto &history = columns[&a - nodes.data()];
            double rise = uplift * dt * 9400 * reliefScale, drop = rift * dt * 4400 * reliefScale;
            double relax = (target - a.h) * (1 - exp(-dt * (.20 + .55 * thermal)));
            a.h += rise - drop + relax;
            history.uplift += rise;
            history.subsidence += drop;
            history.relaxation += relax;
            a.lava = std::min(1., a.lava * exp(-dt * (.6 + wet)) + rift * thermal * dt);
        }
        // Broad events change the relief BEFORE this epoch routes water. Subsequent
        // epochs inherit the resulting catchments, cover, and exposed substrate.
        int impacts = int(1 + 15 * exp(-state.ageGyr / .65) + rng.next() * 2);
        // Eiskrusten: Silikatvulkanismus erreicht die Oberfläche nicht (Kryovulkanismus folgt später).
        int eruptions = origin.icySurface(epoch + 1) ? 0 : int((1 + 10 * thermal) * dt * 4 + rng.next());
        for (int e = 0; e < impacts + eruptions; e++) {
            bool volcanic = e >= impacts;
            V centre = rng.sphere();
            if (volcanic) {
                V plume = plumes[(unsigned)(rng.next() * plumes.size())];
                double best = -1e30;
                for (int trial = 0; trial < 28; trial++) {
                    V candidate = unit(plume + rng.sphere() * (.10 + .35 * tectonic));
                    double score =
                        column(candidate).subsidence * .0002 + dot(candidate, plume) + rng.next() * .16;
                    if (score > best) {
                        best = score;
                        centre = candidate;
                    }
                }
            }
            double size = (volcanic ? .055 : .035) + rng.next() * (volcanic ? .14 : .13);
            double rimLimit = cos(1.7 * size),
                   strength = reliefScale * (volcanic ? 950 + thermal * 2200 : 900 + 9000 * size);
            if (volcanic) {
                majorEruptions++;
                volcanicSites.push_back({centre, size, double(epoch + 1), rng.next(), true});
            } else
                majorImpacts++;
            for (size_t j = 0; j < nodes.size(); j++) {
                auto &n = nodes[j];
                double cosine = dot(n.n, centre);
                if (cosine < rimLimit)
                    continue;
                double d = sqrt(std::max(0., 2 * (1 - cosine))) / size;
                auto &hist = columns[j];
                if (volcanic) {
                    double flow = strength * pow(std::max(0., 1 - d / 1.7), 1.9) *
                                  std::clamp(1 - (n.h - n.base) / 9000., .20, 1.55);
                    // The mobile fraction stays in cubic metres until it comes to rest.
                    double mobile = flow * (.20 + .40 * thermal);
                    lavaSources[j] += (float)(mobile * area[j]);
                    flow -= mobile;
                    n.h += flow;
                    hist.lava += flow;
                    hist.lay(Material::Lava, epoch + 1, flow);
                    n.lava = std::max(n.lava, 1 - exp(-flow / 240));
                    n.sed *= exp(-flow / 50);
                } else {
                    double excav = strength * (1 - sm(.46, 1., d));
                    double blanket = strength * (.34 * exp(-pow((d - .96) / .18, 2)) +
                                                 .10 * sm(.7, 1., d) * (1 - sm(1., 1.7, d)));
                    n.h += blanket - excav;
                    hist.strip(excav);
                    hist.excavation += excav;
                    hist.ejecta += blanket;
                    hist.lay(Material::Ejecta, epoch + 1, blanket);
                    n.sed = std::max(0., n.sed - excav) * exp(-blanket / 50);
                }
            }
        }
        if (eruptions) {
            // The same graph transport kernel as water, here with fractional
            // transmission. The retained load becomes solid rock at that node.
            std::sort(order.begin(), order.end(), [&](auto a, auto b) { return nodes[a].h > nodes[b].h; });
            src.clear();
            dst.clear();
            std::fill(lavaTransfer.begin(), lavaTransfer.end(), 0.f);
            for (auto i : order) {
                double best = 0;
                ptrdiff_t to = -1;
                for (auto [j, d] : graph[i]) {
                    double slope = (nodes[i].h - nodes[j].h) / d;
                    if (slope > best) {
                        best = slope;
                        to = j;
                    }
                }
                if (to >= 0) {
                    float transfer = (float)((.18 + .65 * thermal) * sm(0, .012, best));
                    fractions[src.size()] = transfer;
                    lavaTransfer[i] = transfer;
                    src.push_back(i);
                    dst.push_back(to);
                }
            }
            ptrdiff_t dims[] = {(ptrdiff_t)nodes.size(), 1};
            flow_accumulation_edgelist(lavaLoad.data(), src.data(), dst.data(), fractions.data(),
                                       lavaSources.data(), src.size(), dims);
            double issued = 0, settled = 0;
            for (size_t j = 0; j < nodes.size(); j++) {
                double volume = lavaLoad[j] * (1. - lavaTransfer[j]);
                issued += lavaSources[j];
                settled += volume;
                if (volume <= 0)
                    continue;
                double thickness = volume / area[j];
                auto &n = nodes[j];
                n.h += thickness;
                n.lava = std::max(n.lava, 1 - exp(-thickness / 240));
                columns[j].lava += thickness;
                columns[j].lay(Material::Lava, epoch + 1, thickness);
            }
            lavaMassError = std::max(lavaMassError, abs(issued - settled) / std::max(1., issued));
            std::fill(fractions.begin(), fractions.end(), 1.f);
        }
        // Downhill receivers form a DAG, including the connected polar caps.
        std::sort(order.begin(), order.end(), [&](auto a, auto b) { return nodes[a].h > nodes[b].h; });
        src.clear();
        dst.clear();
        std::vector<double> slopes;
        for (auto i : order) {
            int receiver = -1;
            double slope = 0;
            for (auto [j, d] : graph[i]) {
                double s = (nodes[i].h - nodes[j].h) / d;
                if (s > slope) {
                    slope = s;
                    receiver = j;
                }
            }
            if (receiver >= 0) {
                src.push_back(i);
                dst.push_back(receiver);
                slopes.push_back(slope);
            }
        }
        for (size_t j = 0; j < nodes.size(); j++) {
            auto &a = nodes[j];
            double localK = state.surfaceK + 13 - 40 * a.n.y * a.n.y - .005 * std::max(0., a.h);
            runoffArea[j] = float(area[j] * wet * sm(247, 276, localK) * (1 - sm(338, 377, localK)));
        }
        ptrdiff_t dims[] = {(ptrdiff_t)nodes.size(), 1};
        flow_accumulation_edgelist(acc.data(), src.data(), dst.data(), fractions.data(), runoffArea.data(),
                                   src.size(), dims);
        std::vector<double> delta(nodes.size()), load(nodes.size());
        std::vector<bool> outlet(nodes.size(), true);
        double moved = 0;
        for (size_t e = 0; e < src.size(); ++e) {
            auto i = src[e], j = dst[e];
            outlet[i] = false;
            double cut = std::min((nodes[i].h - nodes[j].h) * .22, (.32 * dt) * sqrt(acc[i]) * slopes[e]);
            double deposit = load[i] * (.09 + .64 * exp(-slopes[e] * 230));
            delta[i] += deposit / area[i] - cut;
            columns[i].strip(cut);
            columns[i].eroded += cut;
            columns[i].sediment += deposit / area[i];
            columns[i].lay(Material::Sediment, epoch + 1, deposit / area[i]);
            nodes[i].sed = std::max(0., nodes[i].sed + deposit / area[i] - cut * .34);
            load[j] += load[i] - deposit + cut * area[i];
            moved += cut * area[i];
            nodes[i].flow = std::log2(std::max(1.f, acc[i] / area[i]));
        }
        double residual = 0;
        for (auto i : order) {
            if (outlet[i]) {
                double fill = load[i] / area[i];
                delta[i] += fill;
                nodes[i].sed += fill;
                columns[i].sediment += fill;
                columns[i].lay(Material::Sediment, epoch + 1, fill);
                nodes[i].flow = 0;
            }
            nodes[i].h += delta[i];
            residual += delta[i] * area[i];
            const auto &col = columns[i];
            auto &sum = evolution[epoch + 1];
            double w = area[i] / totalArea;
            sum.meanH += nodes[i].h * w;
            sum.meanLava += col.lava * w;
            sum.meanErosion += col.eroded * w;
            double reconstructed = nodes[i].base + col.uplift - col.subsidence + col.relaxation + col.lava +
                                   col.ejecta - col.excavation + col.sediment - col.eroded;
            budgetErrorMetres = std::max(budgetErrorMetres, abs(nodes[i].h - reconstructed));
        }
        // A cell retains its strongest incised course across dry epochs. Later
        // cover fills it; a different receiver can take over as the terrain moves.
        for (size_t j = 0; j < nodes.size(); j++) {
            auto &reach = drainage[j];
            auto &col = columns[j];
            double burial = col.lava + col.sediment + col.ejecta;
            reach.depth = std::max(0., reach.depth - (burial - reach.burial));
            reach.burial = burial;
        }
        for (size_t e = 0; e < src.size(); e++) {
            auto i = src[e], j = dst[e];
            if (acc[i] < 4 * area[i] || slopes[e] < .00015)
                continue;
            double capacity = std::clamp(sqrt((double)acc[i]) * .0016, 45., 720.) * wet;
            auto &reach = drainage[i];
            double prior = reach.receiver == j ? reach.depth : 0.;
            double cut = std::max(0., capacity - prior) * (1 - exp(-dt * (.8 + 120 * slopes[e])));
            if (prior + cut <= reach.depth)
                continue;
            reach.receiver = j;
            reach.depth = prior + cut;
            reach.width = std::clamp(sqrt((double)acc[i]) * .020, 700., 9500.);
            reach.areaKm2 = acc[i] / 1e6;
            reach.lastActive = epoch + 1;
        }
        erosionMassError = std::max(erosionMassError, abs(residual) / std::max(1., moved));
        if (progress)
            *progress = 3 + int(48. * (epoch + 1) / c.steps);
    }
    std::vector<F4> low(L * B), aux(L * B), belts(L * B);
    for (int y = 0; y < B; y++)
        for (int x = 0; x < L; x++) {
            auto &n = nodes[cell(x, y)];
            // Regional cover mixes exposed units over an effective 50 m depth scale.
            double lava = 0, sed = 0, debris = 0, depth = 0;
            const auto &beds = columns[cell(x, y)].beds;
            for (auto it = beds.rbegin(); it != beds.rend() && depth < 350; ++it) {
                double weight = exp(-depth / 50.) * (1 - exp(-it->metres / 50.));
                depth += it->metres;
                if (it->material == Material::Lava)
                    lava += weight;
                if (it->material == Material::Sediment)
                    sed += weight;
                if (it->material == Material::Ejecta)
                    debris += weight;
            }
            low[y * L + x] = {(float)n.h, (float)n.compression,
                              (float)std::max(lava, n.lava * exp(-depth / 50)), (float)sed};
            belts[y * L + x].x = (float)n.strainBelt;
            aux[y * L + x] = {(float)n.continent, (float)n.rift, (float)(.28 * debris),
                              (float)sat(n.flow / 7)};
        }
    constexpr int bx = 48, by = 24;
    std::array<std::vector<unsigned>, bx * by> bins;
    std::array<V, bx * by> sectorCentre;
    std::array<double, bx * by> sectorRadius;
    for (int y = 0; y < by; y++)
        for (int x = 0; x < bx; x++) {
            double lat = ((y + .5) / by - .5) * pi, lon = ((x + .5) / bx - .5) * 2 * pi;
            int box = y * bx + x;
            V mid = direction(lat, lon);
            sectorCentre[box] = mid;
            double c1 = dot(mid, direction(lat + .5 * pi / by, lon + pi / bx)),
                   c2 = dot(mid, direction(lat - .5 * pi / by, lon + pi / bx));
            sectorRadius[box] = acos(std::clamp(std::min(c1, c2), -1., 1.)) + .00001;
        }
    auto registerForm = [&](V n, double reach) {
        unsigned id = (unsigned)forms.size() - 1;
        for (int box = 0; box < bx * by; box++)
            if (dot(n, sectorCentre[box]) > cos(reach + sectorRadius[box]))
                bins[box].push_back(id);
    };
    std::array<double, 2> landmarkScore{-1, -1};
    std::array<Feature, 2> landmarks{};
    // A separate RNG keeps the entire impact catalogue identical when replaying
    // an earlier epoch. Old scars fade with accumulated water and resurfacing.
    Random catalogue{c.seed ^ 0x6528abb9u};
    int impacts = int(650 + 950 * sat(c.radius / 9000000.));
    for (int i = 0; i < impacts + (int)volcanicSites.size(); i++) {
        Feature f{};
        if (i < impacts) {
            f.n = catalogue.sphere();
            double v = catalogue.next();
            f.age = 1 + int((epochs - 1) * v * v);
            f.rough = catalogue.next();
            f.size = .002 + .051 * pow(catalogue.next(), 7.);
        } else {
            f = volcanicSites[i - impacts];
            f.size *= .34;
        }
        if (f.age > c.steps)
            continue;
        int kind = f.volcanic ? 0 : 1;
        double rank = exp(-abs(log(f.size * c.radius / (f.volcanic ? 75000. : 42000.)))) *
                      exp(-(c.steps - f.age) * .045);
        if (rank > landmarkScore[kind]) {
            landmarkScore[kind] = rank;
            landmarks[kind] = f;
        }
        V axis = unit(cross(abs(f.n.y) < .9 ? V{0, 1, 0} : V{1, 0, 0}, f.n));
        F4 mid = f4(f.n, f.size);
        double relief =
            f.volcanic ? std::min(9800., f.size * c.radius * .041) : std::min(8100., f.size * c.radius * .14);
        double burial = 0;
        for (auto &bed : column(f.n).beds)
            if (bed.epoch > f.age)
                burial += bed.metres;
        double preservation = exp(-(c.steps - f.age) * origin.ageGyr / epochs * (.055 + .42 * climate) -
                                  burial / std::max(80., relief * .30));
        if (f.volcanic)
            relief *= preservation;
        forms.push_back({mid, f4(f.n - V{mid.x, mid.y, mid.z}, relief), f4(axis, preservation),
                         f4(cross(f.n, axis), f.rough + (f.volcanic ? 2 : 0))});
        records.push_back({(int)f.age, 0});
        registerForm(f.n, 1.81 * f.size);
    }
    // Sub-grid cross sections follow the final drainage graph. Overlapping
    // reaches use maximum incision so confluences do not double their depth.
    double bestValley = 0;
    for (size_t a = 0; a < drainage.size(); a++) {
        const auto &reach = drainage[a];
        if (reach.receiver < 0 || reach.depth < 2.)
            continue;
        auto b = reach.receiver;
        V mid = unit(nodes[a].n + nodes[b].n), along = unit(nodes[b].n - nodes[a].n),
          across = unit(cross(mid, along));
        double half = len(nodes[b].n - nodes[a].n) * .5;
        if (half * cfg.radius < 2500)
            continue;
        double width = reach.width, depth = reach.depth;
        F4 p = f4(mid, half);
        forms.push_back({p, f4(mid - V{p.x, p.y, p.z}, depth), f4(along, width / (half * cfg.radius)),
                         f4(across, 4 + rng.next())});
        records.push_back({reach.lastActive, reach.areaKm2});
        registerForm(mid, half + 6 * width / cfg.radius);
        double score = depth * (.8 + nodes[a].compression);
        if (score > bestValley) {
            bestValley = score;
            sites[4] = mid;
            hasValleys = true;
        }
    }
    for (auto &bin : bins) {
        regions.push_back({(unsigned)regionForms.size(), (unsigned)bin.size()});
        regionForms.insert(regionForms.end(), bin.begin(), bin.end());
    }
    terrain.resize(W * H);
    geology.resize(W * H);
    parallelRows(H, [&](int y) {
        for (int x = 0; x < W; x++) {
            V p = direction((double(y) / (H - 1) - .5) * pi, ((x + .5) / W - .5) * 2 * pi);
            auto t = readMap(low, p, L, B), g = readMap(aux, p, L, B);
            double n = gnoise(noiseFn, p, 8), n2 = gnoise(noiseFn, p, 27);
            double ridge = pow(1 - abs(gnoise(noiseFn, p + V{.013 * n2, .017 * n, .012 * n2}, 46)), 3);
            double h = t.x + (320 * n + 180 * n2 + 110 * gnoise(noiseFn, p, 91)) * (.4 + g.x) +
                       t.y * (ridge * 1900 + 360 * n2);
            double stress = readMap(belts, p, L, B).x;
            double folds = .5 + .5 * cos(stress * 245 + 2.7 * n2);
            h += reliefScale * t.y * (2450 * folds * folds - 530);
            // Incised channels in catchments with an active erosional history.
            double channel = exp(-abs(gnoise(noiseFn, p + V{.02 * n, 0, .016 * n2}, 26)) * 15);
            h -= climate * channel * (65 + g.w * 450);
            // Within mixed regional cells, deposition favours local depressions.
            // Endmember coverage stays fixed at zero and one.
            double hollow = std::clamp((t.x - h) / 680., -1., 1.);
            t.w = (float)sat(t.w + 1.6 * t.w * (1 - t.w) * hollow);
            t.z = (float)sat(t.z + .85 * t.z * (1 - t.z) * hollow);
            t.x = (float)h;
            terrain[y * W + x] = t;
            geology[y * W + x] = g;
        }
    });
    if (progress)
        *progress = 85;
    noise.resize(N * N * N);
    std::vector<float> scalar(noise.size());
    auto id = [](int x, int y, int z) { return ((z & (N - 1)) * N + (y & (N - 1))) * N + (x & (N - 1)); };
    parallelRows(N, [&](int z) {
        for (int y = 0; y < N; y++)
            for (int x = 0; x < N; x++) {
                // Blend periodic copies across the wrap to keep scalar and derivative continuous.
                double a = 0;
                for (int k = 0; k < 8; k++) {
                    int i = k & 1, j = (k >> 1) & 1, l = (k >> 2) & 1;
                    double tx = sm(0, N, x), ty = sm(0, N, y), tz = sm(0, N, z);
                    a += (i ? tx : 1 - tx) * (j ? ty : 1 - ty) * (l ? tz : 1 - tz) *
                         gnoise(noiseFn, V{double(x - i * N), double(y - j * N), double(z - l * N)}, .157);
                }
                scalar[id(x, y, z)] = (float)(a * 1.35);
            }
    });
    for (int z = 0; z < N; z++)
        for (int y = 0; y < N; y++)
            for (int x = 0; x < N; x++)
                noise[id(x, y, z)] = {scalar[id(x, y, z)],
                                      (scalar[id(x + 1, y, z)] - scalar[id(x - 1, y, z)]) * N / 2,
                                      (scalar[id(x, y + 1, z)] - scalar[id(x, y - 1, z)]) * N / 2,
                                      (scalar[id(x, y, z + 1)] - scalar[id(x, y, z - 1)]) * N / 2};
    minimum = 1e8;
    maximum = -minimum;
    std::array<double, 4> best{-1e20, -1e20, -1e20, -1e20};
    for (int y = 0; y < H; y++)
        for (int x = 0; x < W; x++) {
            auto t = terrain[y * W + x], g = geology[y * W + x];
            minimum = std::min(minimum, t.x);
            maximum = std::max(maximum, t.x);
            double score[] = {t.y + .000025 * t.x - 1.6 * t.z - .55 * g.z - .25 * t.w, t.z + .00002 * t.x,
                              g.z - .00004 * t.x, t.w + g.w * .35};
            for (int k = 0; k < 4; k++)
                if (score[k] > best[k]) {
                    best[k] = score[k];
                    sites[k] = direction((double(y) / (H - 1) - .5) * pi, ((x + .5) / W - .5) * 2 * pi);
                }
        }
    siteAltitude = {c.radius * .0024, c.radius * .045, c.radius * .045, c.radius * .026, c.radius * .0038};
    for (int k = 0; k < 2; k++)
        if (landmarkScore[k] >= 0) {
            availableSites[1 + k] = true;
            sites[1 + k] = landmarks[k].n;
            siteAltitude[1 + k] = landmarks[k].size * c.radius * (k == 0 ? 4.7 : 3.85);
        }
    availableSites[0] = c.steps > 0;
    availableSites[3] =
        std::any_of(columns.begin(), columns.end(), [](auto &col) { return col.sediment > 1; });
    availableSites[4] = hasValleys;
    buildSeconds = std::chrono::duration<double>(std::chrono::steady_clock::now() - start).count();
    if (progress)
        *progress = 100;
}
const Column &Field::column(V n) const {
    int x = int(floor((atan2(n.z, n.x) / (2 * pi) + .5) * L)) % L;
    int y = std::clamp(int(std::lround((asin(std::clamp(n.y, -1., 1.)) / pi + .5) * (B - 1))), 0, B - 1);
    return columns[cell(x, y)];
}
F4 Field::read(const std::vector<F4> &a, V n) const { return readMap(a, n, W, H); }
F4 Field::noiseAt(V p, double period) const {
    p = p * (N / period);
    double x = floor(p.x), y = floor(p.y), z = floor(p.z);
    auto at = [&](int i, int j, int k) {
        auto ix = (int64_t(x) + i) & 63, iy = (int64_t(y) + j) & 63, iz = (int64_t(z) + k) & 63;
        return noise[(iz * 64 + iy) * 64 + ix];
    };
    auto row = [&](int j, int k) { return blend(at(0, j, k), at(1, j, k), (float)(p.x - x)); };
    auto plane = [&](int k) { return blend(row(0, k), row(1, k), (float)(p.y - y)); };
    return blend(plane(0), plane(1), (float)(p.z - z));
}
void Field::surface(V n, F4 &t, F4 &g, Evidence *evidence) const {
    t = read(terrain, n);
    g = read(geology, n);
    int ix = std::clamp(int((atan2(n.z, n.x) / (2 * pi) + .5) * 48), 0, 47),
        iy = std::clamp(int((asin(std::clamp(n.y, -1., 1.)) / pi + .5) * 24), 0, 23);
    auto region = regions[iy * 48 + ix];
    double incision = 0;
    for (unsigned j = 0; j < region[1]; j++) {
        auto id = regionForms[region[0] + j];
        auto &f = forms[id];
        auto record = [&](unsigned kind, double effect) {
            if (evidence && abs(effect) > abs(evidence->effect))
                *evidence = {records[id].epoch, kind, effect, records[id].catchmentKm2};
        };
        V w = ((n - V{f.centre.x, f.centre.y, f.centre.z}) - V{f.low.x, f.low.y, f.low.z}) / f.centre.w;
        if (f.axisV.w >= 4) {
            double x = dot(w, {f.axisU.x, f.axisU.y, f.axisU.z}),
                   y = dot(w, {f.axisV.x, f.axisV.y, f.axisV.z});
            double width = f.axisU.w;
            if (abs(x) > 1 + 3.5 * width || abs(y) > 3.8 * width)
                continue;
            double bend = .45 * width * pow(std::max(0., 1 - x * x), 2) * sin(3 * x + f.axisV.w * 6);
            double distance = hypot(std::max(0., abs(x) - 1), y - bend) / width;
            double valley = exp(-distance * distance * .83);
            incision = std::max(incision, f.low.w * valley);
            record(2, -f.low.w * valley);
            g.w = std::max(g.w, (float)valley);
            continue;
        }
        double d = len(w);
        if (d >= 1.8)
            continue;
        double x = dot(w, {f.axisU.x, f.axisU.y, f.axisU.z}), y = dot(w, {f.axisV.x, f.axisV.y, f.axisV.z}),
               phase = f.axisV.w * 4;
        double shape = d * (1 + .044 * sin(x * 5.2 + y * 2.7 + phase) + .022 * sin(y * 11 - x * 3 + phase));
        float before = t.x;
        if (f.axisV.w >= 2) {
            t.x += (float)(f.low.w * pow(std::max(0., 1 - shape / 1.65), 2.6) *
                           (1 - .83 * exp(-shape * shape / .015)));
            t.z = std::max(t.z, (float)(f.axisU.w * sm(1.65, 0., shape) * (.84 + .11 * sin(x * 6 + y * 3))));
        } else {
            double rim = exp(-pow((shape - .96) / .105, 2));
            double floor = -.57 * (1 - sm(.48, 1., shape)) +
                           .19 * exp(-shape * shape / .042) * (f.centre.w * cfg.radius > 34000);
            double ejecta = .075 * exp(-std::max(0., shape - 1.) * 5) * sm(1.8, 1., d);
            t.x += (float)(f.low.w * f.axisU.w * (.28 * rim + floor + ejecta));
            double rays = .5 + .5 * sin(9 * x + 5 * y + phase) * sin(11 * y - 3 * x);
            double contrast = .24 * (1 - sm(.6, .95, shape)) + .40 * rim +
                              (.11 + .13 * rays) * sm(1.7, 1., d) * sm(.78, 1., d);
            g.z = std::max(g.z, (float)(f.axisU.w * contrast));
        }
        record(f.axisV.w >= 2 ? 1 : 0, t.x - before);
    }
    t.x -= (float)incision;
}
double Field::clasts(V n, F4 t) const {
    // Embedded angular clasts on two metric scales. Wrapped integer hashing is
    // identical in the shader. Position is relative to the reference sphere.
    V p = n * cfg.radius;
    double h = 0;
    for (double cellSize : {.25, 2.}) {
        V q = p / cellSize;
        double x = floor(q.x), y = floor(q.y), z = floor(q.z);
        uint32_t v = (uint32_t(int64_t(x)) & 255u) * 73856093u ^ (uint32_t(int64_t(y)) & 255u) * 19349663u ^
                     (uint32_t(int64_t(z)) & 255u) * 83492791u;
        v ^= v >> 16;
        v *= 0x7feb352du;
        v ^= v >> 15;
        V d{q.x - x - .38 - .24 * (v & 255) / 255., q.y - y - .38 - .24 * ((v >> 8) & 255) / 255.,
            q.z - z - .38 - .24 * ((v >> 16) & 255) / 255.};
        double size = .18 + .17 * (v >> 24) / 255.;
        double shape =
            std::max({abs(d.x) * 1.1, abs(d.y) * .9, abs(d.z), .66 * (abs(d.x) + abs(d.y) + abs(d.z))}) /
            size;
        double abundance = (.16 + .84 * sat(t.y + t.z)) * (1 - .82 * t.w);
        h += cellSize * .16 * abundance * (1 - sm(.38, 1., shape));
    }
    return h;
}
double Field::height(V n) const {
    F4 t, g;
    surface(n, t, g);
    V p = n * cfg.radius;
    double h = t.x + clasts(n, t);
    for (int k = 0; k < 9; k++) {
        double v = noiseAt(p, cycles[k]).x;
        h += amplitude[k] * ((.30 + .24 * t.z) * v + t.y * (.65 - abs(v)) * 1.6) * (1 - .65 * t.w);
    }
    return h;
}
std::string Field::rock(V n, double depth) const {
    F4 t, g;
    surface(n, t, g);
    if (origin.icySurface(cfg.steps)) {
        // Platzhalter: Hydrosphäre aus Magrathea und Eisschale aus der Wärmegeschichte.
        const auto &s = origin.state[cfg.steps];
        double hydro = origin.radius - origin.rockRadius;
        if (depth <= s.iceShellKm * 1000 || (s.oceanKm <= 0 && depth < hydro - origin.highPressureIceM))
            return "Wassereis (vorläufig)";
        if (depth < hydro - origin.highPressureIceM)
            return "Flüssiges Wasser (Ozean)";
        if (depth < hydro)
            return "Hochdruckeis";
        depth -= hydro;
    }
    if (depth > 0) {
        Material bed = column(n).at(depth);
        if (bed != Material::Basement)
            return materialName(bed);
        if (depth <= 4500)
            return t.y > .30 ? "Gneis" : g.x > .53 ? "Granitoid" : "Basalt";
    }
    if (depth > 32000)
        return "Peridotit";
    if (depth > 4500)
        return g.x > .48 ? "Gneis" : "Gabbro";
    if (t.z > .37)
        return "Basalt";
    if (g.z > .16 && depth < 400)
        return "Impaktbrekzie";
    if (t.w > .46 && depth < t.w * 380)
        return "Sedimentgestein";
    if (t.y > .30)
        return "Gneis";
    return g.x > .53 ? "Granitoid" : "Basalt";
}
bool Crust::excavate(V p, double r) {
    if (!std::isfinite(r) || r <= 0 || !std::isfinite(len(p)) || len(p) > 1e12)
        return false;
    size_t index = edits.size();
    edits.push_back({p, r});
    if (r > 512) {
        wideEdits.push_back(index);
        return true;
    }
    double extent = r + 32;
    auto bounds = [&](double v) {
        return std::pair<int64_t, int64_t>{(int64_t)floor((v - extent) / 256),
                                           (int64_t)floor((v + extent) / 256)};
    };
    auto [x0, x1] = bounds(p.x);
    auto [y0, y1] = bounds(p.y);
    auto [z0, z1] = bounds(p.z);
    for (auto z = z0; z <= z1; z++)
        for (auto y = y0; y <= y1; y++)
            for (auto x = x0; x <= x1; x++)
                chunks[{x, y, z}].push_back(index);
    return true;
}
double Crust::density(V p) const {
    double d = len(p);
    double phi = d < 1 ? -world.cfg.radius : d - world.cfg.radius - world.height(p / d);
    auto apply = [&](size_t i) {
        const auto &cut = edits[i];
        phi = std::max(phi, cut.radius - len(p - cut.centre));
    };
    for (auto i : wideEdits)
        apply(i);
    if (d < 1e12) {
        auto it =
            chunks.find({(int64_t)floor(p.x / 256), (int64_t)floor(p.y / 256), (int64_t)floor(p.z / 256)});
        if (it != chunks.end())
            for (auto i : it->second)
                apply(i);
    }
    return std::clamp(phi, -32., 32.);
}
bool Crust::save(const std::filesystem::path &path) const {
    auto temp = path;
    temp += L".tmp";
    std::ofstream f(temp);
    if (!f)
        return false;
    f << std::setprecision(17) << "PTCUT3 " << world.cfg.seed << ' ' << world.cfg.steps << ' '
      << world.cfg.radius << ' ' << edits.size() << '\n';
    for (auto &e : edits)
        f << e.centre.x << ' ' << e.centre.y << ' ' << e.centre.z << ' ' << e.radius << '\n';
    f.close();
    if (!f)
        return false;
    std::error_code ec;
    std::filesystem::rename(temp, path, ec);
    return !ec;
}
bool Crust::load(const std::filesystem::path &path) {
    std::ifstream f(path);
    std::string magic;
    Config c;
    size_t count;
    if (!(f >> magic >> c.seed >> c.steps >> c.radius >> count) || magic != "PTCUT3" || count > 1000000 ||
        c.seed != world.cfg.seed || c.steps != world.cfg.steps || c.radius != world.cfg.radius)
        return false;
    Crust staged(world);
    for (size_t i = 0; i < count; i++) {
        Cut e;
        if (!(f >> e.centre.x >> e.centre.y >> e.centre.z >> e.radius) || !std::isfinite(len(e.centre)) ||
            !std::isfinite(e.radius) || e.radius <= 0)
            return false;
        if (!staged.excavate(e.centre, e.radius))
            return false;
    }
    edits.swap(staged.edits);
    chunks.swap(staged.chunks);
    wideEdits.swap(staged.wideEdits);
    return true;
}
