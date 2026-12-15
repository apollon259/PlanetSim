#pragma once
#include "evolution.hpp"
#include <atomic>
#include <filesystem>
#include <string>
#include <map>
struct Config {
    uint32_t seed = 38172;
    int steps = epochs;
    double radius = 0; // derived from accreted mass and composition in Field
};
inline constexpr double cycles[] = {2097152, 262144, 32768, 4096, 512, 64, 8, 1, .125};
inline constexpr double amplitude[] = {2500, 830, 154, 29, 4.0, .62, .082, .011, .0015};
struct Formation {
    F4 centre, low, axisU, axisV;
}; // radius in radians, relief in m, freshness, phase and type
struct Field {
    static constexpr int W = 1152, H = 577, N = 64;
    Config cfg;
    Origin origin;
    std::vector<Column> columns;
    const Column &column(V n) const;
    std::array<bool, 5> availableSites{};
    struct FormationRecord {
        int epoch;
        double catchmentKm2;
    };
    struct Evidence {
        int epoch = -1;
        unsigned kind = 0;
        double effect = 0, catchmentKm2 = 0;
    };
    std::vector<FormationRecord> records;
    unsigned majorImpacts = 0, majorEruptions = 0;
    std::vector<F4> terrain, geology, noise;
    std::vector<Formation> forms;
    std::vector<std::array<unsigned, 2>> regions;
    std::vector<unsigned> regionForms;
    void surface(V n, F4 &t, F4 &g, Evidence *evidence = nullptr) const;
    double clasts(V n, F4 terrainSample) const;
    std::array<V, 5> sites{};
    bool hasValleys = false;
    std::array<double, 5> siteAltitude{};
    struct RegionalStep {
        double meanH = 0, meanLava = 0, meanErosion = 0;
    };
    std::array<RegionalStep, epochs + 1> evolution{};
    double erosionMassError = 0, budgetErrorMetres = 0, lavaMassError = 0;
    float minimum = 0, maximum = 0;
    double climate = 0, buildSeconds = 0;
    explicit Field(Config c, std::atomic<int> *progress = nullptr);
    F4 read(const std::vector<F4> &a, V normal) const;
    F4 noiseAt(V metres, double period) const;
    double height(V normal) const;
    std::string rock(V normal, double depth = 0) const;
};
// Negative values mean solid material. The base is a radial implicit field.
// Local spherical excavations are exact CSG differences in metric coordinates.
struct Cut {
    V centre;
    double radius;
};
class Crust {
    const Field &world;
    std::vector<Cut> edits;
    std::map<std::array<int64_t, 3>, std::vector<size_t>> chunks;
    std::vector<size_t> wideEdits;

  public:
    explicit Crust(const Field &f) : world(f) {}
    bool excavate(V centre, double radius);
    double density(V position) const;
    bool save(const std::filesystem::path &path) const;
    bool load(const std::filesystem::path &path);
};
