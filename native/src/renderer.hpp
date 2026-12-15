#pragma once
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <d3d11.h>
#include <d3dcompiler.h>
#include <wrl/client.h>
#include "planet.hpp"
#include "lod.hpp"
#include <string>
using Microsoft::WRL::ComPtr;
struct Camera {
    double lat = .21, lon = -.73, az = .12, pitch = 0, alt = 1, tiltBias = 0;
    V ground() const { return direction(lat, lon); }
    V east() const { return {-sin(lon), 0, cos(lon)}; }
    V north() const { return cross(east(), ground()); }
    V heading() const { return north() * cos(az) + east() * sin(az); }
    V forward() const { return ground() * (-cos(pitch)) + heading() * sin(pitch); }
    V right() const { return unit(cross(forward(), heading() * cos(pitch) + ground() * sin(pitch))); }
    V up() const { return cross(right(), forward()); }
    void point(V n) {
        lat = asin(std::clamp(n.y, -1., 1.));
        lon = atan2(n.z, n.x);
    }
};
struct Instance {
    F4 centre, u, v, relative;
    F4 phase[9];
    F4 cubeDelta, cubeU, cubeV;
};
class Renderer {
    ComPtr<ID3D11RenderTargetView> target;
    ComPtr<ID3D11DepthStencilView> depth;
    ComPtr<ID3D11VertexShader> vs, skyVs;
    ComPtr<ID3D11PixelShader> ps, skyPs;
    ComPtr<ID3D11InputLayout> layout;
    ComPtr<ID3D11Buffer> vertices, index[16], instances, frame, batch;
    ComPtr<ID3D11ShaderResourceView> tileView, textures[3], featureViews[3];
    ComPtr<ID3D11SamplerState> globe, periodic;
    ComPtr<ID3D11DepthStencilState> reversed, skyDepth;
    ComPtr<ID3D11RasterizerState> raster;
    std::array<int, 16> counts{};
    Cover cover;
    V lastN{};
    double lastAlt = -1, lastR = 0, lastQ = 0;
    int w = 0, h = 0;
    UINT tileCapacity = 0;
    void reserveTiles(size_t count);

  public:
    ComPtr<ID3D11Device> device;
    ComPtr<ID3D11DeviceContext> ctx;
    ComPtr<IDXGISwapChain> swap;
    std::string gpu;
    int patches = 0, triangles = 0, level = 0;
    double spacing = 0;
    Renderer(HWND hwnd);
    void resize(int width, int height);
    void upload(const Field &f);
    void draw(const Field *field, const Camera &cam, int x, int y, int vw, int vh, int mode, double sun,
              double quality);
    double depthAt(int x, int y, int viewWidth, int viewTop, int viewBottom, unsigned &uncovered);
    void present(bool vsync);
    void capture(const std::filesystem::path &path);
};
