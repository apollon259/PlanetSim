#pragma once
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <vector>
constexpr double pi = 3.14159265358979323846;
struct V {
    double x = 0, y = 0, z = 0;
    V operator+(V b) const { return {x + b.x, y + b.y, z + b.z}; }
    V operator-(V b) const { return {x - b.x, y - b.y, z - b.z}; }
    V operator*(double k) const { return {x * k, y * k, z * k}; }
    V operator/(double k) const { return *this * (1 / k); }
};
inline double dot(V a, V b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
inline V cross(V a, V b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
inline double len(V a) { return std::sqrt(dot(a, a)); }
inline V unit(V a) { return a / std::max(1e-30, len(a)); }
inline double sat(double v) { return std::clamp(v, 0., 1.); }
inline double sm(double lo, double hi, double v) {
    double t = sat((v - lo) / (hi - lo));
    return t * t * (3 - 2 * t);
}
inline double mix(double a, double b, double t) { return a + (b - a) * t; }
inline V direction(double lat, double lon) { return {cos(lat) * cos(lon), sin(lat), cos(lat) * sin(lon)}; }
struct F4 {
    float x = 0, y = 0, z = 0, w = 0;
};
inline F4 f4(V v, double w = 0) { return {(float)v.x, (float)v.y, (float)v.z, (float)w}; }
inline F4 blend(F4 a, F4 b, float t) {
    return {a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t, a.w + (b.w - a.w) * t};
}
struct Random {
    uint32_t s;
    double next() {
        s = 1664525u * s + 1013904223u;
        return (double(s) + .5) / 4294967296.;
    }
    V sphere() {
        double y = 2 * next() - 1, a = next() * 2 * pi;
        return {sqrt(1 - y * y) * cos(a), y, sqrt(1 - y * y) * sin(a)};
    }
};
inline V cube(int face, double u, double v) {
    switch (face) {
    case 0:
        return {1, v, -u};
    case 1:
        return {-1, v, u};
    case 2:
        return {u, 1, -v};
    case 3:
        return {u, -1, v};
    case 4:
        return {u, v, 1};
    default:
        return {-u, v, -1};
    }
}
struct FaceUV {
    int f;
    double u, v;
};
inline FaceUV cubeUV(V p) {
    double x = abs(p.x), y = abs(p.y), z = abs(p.z);
    if (x >= y && x >= z)
        return p.x > 0 ? FaceUV{0, -p.z / x, p.y / x} : FaceUV{1, p.z / x, p.y / x};
    if (y >= z)
        return p.y > 0 ? FaceUV{2, p.x / y, -p.z / y} : FaceUV{3, p.x / y, p.z / y};
    return p.z > 0 ? FaceUV{4, p.x / z, p.y / z} : FaceUV{5, -p.x / z, p.y / z};
}
