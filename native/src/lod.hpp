#pragma once
#include "math.hpp"
#include <map>
#include <tuple>
// A complete six-face leaf cover also makes neighbours across cube edges queryable.
struct Tile {
    int face, level, x, y;
    bool operator<(const Tile &b) const {
        return std::tie(face, level, x, y) < std::tie(b.face, b.level, b.x, b.y);
    }
    double half() const { return std::ldexp(1., -level); }
    double u() const { return -1 + (2 * x + 1) * half(); }
    double v() const { return -1 + (2 * y + 1) * half(); }
    Tile child(int i) const { return {face, level + 1, 2 * x + (i & 1), 2 * y + (i >> 1)}; }
};
class Cover {
  public:
    std::map<Tile, int> leaves;
    V eyeDir;
    double altitude, radius, threshold;
    void select(Tile t) {
        V centre = unit(cube(t.face, t.u(), t.v()));
        double half = t.half();
        double distance = hypot(len(centre - eyeDir) * radius, altitude);
        if (t.level < 2 || (t.level < 29 && 2 * half * radius > threshold * distance)) {
            for (int i = 0; i < 4; i++)
                select(t.child(i));
        } else
            leaves.emplace(t, 0);
    }
    Tile neighbour(Tile t, int side) const {
        double h = t.half();
        V p = cube(t.face,
                   t.u() + (side == 0   ? -1
                            : side == 1 ? 1
                                        : 0) *
                               h * 1.00001,
                   t.v() + (side == 2   ? -1
                            : side == 3 ? 1
                                        : 0) *
                               h * 1.00001);
        auto uv = cubeUV(p);
        for (int level = std::min(29, t.level + 1); level >= 0; --level) {
            int n = 1 << level;
            Tile q{uv.f, level, std::clamp(int((uv.u + 1) * .5 * n), 0, n - 1),
                   std::clamp(int((uv.v + 1) * .5 * n), 0, n - 1)};
            if (leaves.find(q) != leaves.end())
                return q;
        }
        return t; // A finer neighbour will check this edge from its own side.
    }
    void build(V n, double a, double r, double q) {
        leaves.clear();
        eyeDir = n;
        altitude = a;
        radius = r;
        threshold = q;
        for (int f = 0; f < 6; f++)
            select({f, 0, 0, 0});
        for (;;) {
            std::vector<Tile> split;
            for (auto &[t, m] : leaves)
                for (int s = 0; s < 4; s++) {
                    auto k = neighbour(t, s);
                    if (k.level + 1 < t.level)
                        split.push_back(k);
                }
            if (split.empty())
                break;
            for (auto k : split)
                if (leaves.erase(k))
                    for (int j = 0; j < 4; j++)
                        leaves.emplace(k.child(j), 0);
        }
        for (auto &[t, m] : leaves)
            for (int s = 0; s < 4; s++)
                if (neighbour(t, s).level < t.level)
                    m |= 1 << s;
    }
};
constexpr int grid = 16;
inline std::vector<uint16_t> indices(int mask) {
    auto id = [&](int x, int y) {
        if ((x == 0 && (mask & 1)) || (x == grid && (mask & 2)))
            y &= ~1;
        if ((y == 0 && (mask & 4)) || (y == grid && (mask & 8)))
            x &= ~1;
        return uint16_t(y * (grid + 1) + x);
    };
    std::vector<uint16_t> out;
    for (int y = 0; y < grid; y++)
        for (int x = 0; x < grid; x++) {
            uint16_t a = id(x, y), b = id(x + 1, y), c = id(x, y + 1), d = id(x + 1, y + 1);
            for (auto tri : {std::array<uint16_t, 3>{a, b, d}, std::array<uint16_t, 3>{a, d, c}})
                if (tri[0] != tri[1] && tri[0] != tri[2] && tri[1] != tri[2])
                    out.insert(out.end(), tri.begin(), tri.end());
        }
    return out;
}
