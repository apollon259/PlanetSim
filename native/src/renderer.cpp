#include "renderer.hpp"
#include <fstream>
#include <stdexcept>
#include <vector>
#include <cstring>
static void check(HRESULT hr, const char *where) {
    if (FAILED(hr))
        throw std::runtime_error(std::string(where) + " (HRESULT " + std::to_string((unsigned)hr) + ")");
}
template <class T>
static void uploadBuffer(ID3D11DeviceContext *c, ID3D11Buffer *b, const T *data, size_t n) {
    D3D11_MAPPED_SUBRESOURCE map{};
    check(c->Map(b, 0, D3D11_MAP_WRITE_DISCARD, 0, &map), "Map buffer");
    memcpy(map.pData, data, sizeof(T) * n);
    c->Unmap(b, 0);
}
Renderer::Renderer(HWND window) {
    DXGI_SWAP_CHAIN_DESC sc{};
    sc.BufferCount = 2;
    sc.BufferDesc.Format = DXGI_FORMAT_R8G8B8A8_UNORM;
    sc.BufferUsage = DXGI_USAGE_RENDER_TARGET_OUTPUT;
    sc.OutputWindow = window;
    sc.SampleDesc.Count = 1;
    sc.Windowed = TRUE;
    sc.SwapEffect = DXGI_SWAP_EFFECT_DISCARD;
    D3D_FEATURE_LEVEL want = D3D_FEATURE_LEVEL_11_0;
    check(D3D11CreateDeviceAndSwapChain(nullptr, D3D_DRIVER_TYPE_HARDWARE, nullptr, 0, &want, 1,
                                        D3D11_SDK_VERSION, &sc, &swap, &device, nullptr, &ctx),
          "Direct3D 11");
    ComPtr<IDXGIDevice> dx;
    device.As(&dx);
    ComPtr<IDXGIAdapter> adapter;
    dx->GetAdapter(&adapter);
    DXGI_ADAPTER_DESC desc{};
    adapter->GetDesc(&desc);
    for (auto c : std::wstring(desc.Description))
        gpu += char(c < 128 ? c : '?');
    auto shader = [&](const char *entry, const char *profile) {
        ComPtr<ID3DBlob> code, msg;
        HRESULT hr = D3DCompileFromFile(L"shaders/planet.hlsl", nullptr, nullptr, entry, profile,
                                        D3DCOMPILE_OPTIMIZATION_LEVEL3, 0, &code, &msg);
        if (FAILED(hr))
            throw std::runtime_error(msg ? (const char *)msg->GetBufferPointer() : "Shaderdatei fehlt");
        return code;
    };
    auto v = shader("landVS", "vs_5_0"), p = shader("landPS", "ps_5_0"), sv = shader("skyVS", "vs_5_0"),
         sp = shader("skyPS", "ps_5_0");
    check(device->CreateVertexShader(v->GetBufferPointer(), v->GetBufferSize(), nullptr, &vs), "Terrain VS");
    check(device->CreatePixelShader(p->GetBufferPointer(), p->GetBufferSize(), nullptr, &ps), "Terrain PS");
    check(device->CreateVertexShader(sv->GetBufferPointer(), sv->GetBufferSize(), nullptr, &skyVs), "Sky VS");
    check(device->CreatePixelShader(sp->GetBufferPointer(), sp->GetBufferSize(), nullptr, &skyPs), "Sky PS");
    D3D11_INPUT_ELEMENT_DESC el = {"POSITION", 0, DXGI_FORMAT_R32G32_FLOAT, 0, 0, D3D11_INPUT_PER_VERTEX_DATA,
                                   0};
    check(device->CreateInputLayout(&el, 1, v->GetBufferPointer(), v->GetBufferSize(), &layout),
          "Input layout");
    auto buffer = [&](UINT size, UINT bind, const void *initial, UINT structured = 0) {
        D3D11_BUFFER_DESC b{};
        b.ByteWidth = size;
        b.BindFlags = bind;
        b.Usage = initial ? D3D11_USAGE_IMMUTABLE : D3D11_USAGE_DYNAMIC;
        b.CPUAccessFlags = initial ? 0 : D3D11_CPU_ACCESS_WRITE;
        if (structured) {
            b.MiscFlags = D3D11_RESOURCE_MISC_BUFFER_STRUCTURED;
            b.StructureByteStride = structured;
        }
        D3D11_SUBRESOURCE_DATA data{initial};
        ComPtr<ID3D11Buffer> result;
        check(device->CreateBuffer(&b, initial ? &data : nullptr, &result), "GPU buffer");
        return result;
    };
    std::vector<std::array<float, 2>> verts;
    for (int y = 0; y <= grid; y++)
        for (int x = 0; x <= grid; x++)
            verts.push_back({2.f * x / grid - 1, 2.f * y / grid - 1});
    vertices = buffer((UINT)verts.size() * 8, D3D11_BIND_VERTEX_BUFFER, verts.data());
    for (int i = 0; i < 16; ++i) {
        auto ids = indices(i);
        counts[i] = (int)ids.size();
        index[i] = buffer((UINT)ids.size() * 2, D3D11_BIND_INDEX_BUFFER, ids.data());
    }
    frame = buffer(20 * 16, D3D11_BIND_CONSTANT_BUFFER, nullptr);
    batch = buffer(16, D3D11_BIND_CONSTANT_BUFFER, nullptr);
    D3D11_SAMPLER_DESC samp{};
    samp.Filter = D3D11_FILTER_MIN_MAG_MIP_LINEAR;
    samp.AddressU = samp.AddressW = D3D11_TEXTURE_ADDRESS_WRAP;
    samp.AddressV = D3D11_TEXTURE_ADDRESS_CLAMP;
    samp.MaxLOD = D3D11_FLOAT32_MAX;
    check(device->CreateSamplerState(&samp, &globe), "Globe sampler");
    samp.AddressV = D3D11_TEXTURE_ADDRESS_WRAP;
    check(device->CreateSamplerState(&samp, &periodic), "Rock sampler");
    D3D11_DEPTH_STENCIL_DESC ds{};
    ds.DepthEnable = TRUE;
    ds.DepthWriteMask = D3D11_DEPTH_WRITE_MASK_ALL;
    ds.DepthFunc = D3D11_COMPARISON_GREATER_EQUAL;
    check(device->CreateDepthStencilState(&ds, &reversed), "Depth");
    ds.DepthEnable = FALSE;
    check(device->CreateDepthStencilState(&ds, &skyDepth), "Sky depth");
    D3D11_RASTERIZER_DESC rs{};
    rs.FillMode = D3D11_FILL_SOLID;
    rs.CullMode = D3D11_CULL_NONE;
    rs.DepthClipEnable = TRUE;
    check(device->CreateRasterizerState(&rs, &raster), "Rasterizer");
}
void Renderer::reserveTiles(size_t count) {
    if (count <= tileCapacity)
        return;
    UINT capacity = 256;
    while (capacity < count)
        capacity *= 2;
    D3D11_BUFFER_DESC b{};
    b.ByteWidth = capacity * sizeof(Instance);
    b.Usage = D3D11_USAGE_DYNAMIC;
    b.BindFlags = D3D11_BIND_SHADER_RESOURCE;
    b.CPUAccessFlags = D3D11_CPU_ACCESS_WRITE;
    b.MiscFlags = D3D11_RESOURCE_MISC_BUFFER_STRUCTURED;
    b.StructureByteStride = sizeof(Instance);
    ComPtr<ID3D11Buffer> buffer;
    ComPtr<ID3D11ShaderResourceView> view;
    check(device->CreateBuffer(&b, nullptr, &buffer), "Terrain instance buffer");
    check(device->CreateShaderResourceView(buffer.Get(), nullptr, &view), "Terrain instance view");
    instances = std::move(buffer);
    tileView = std::move(view);
    tileCapacity = capacity;
}
void Renderer::resize(int width, int height) {
    if (w == width && h == height)
        return;
    w = width;
    h = height;
    ctx->OMSetRenderTargets(0, nullptr, nullptr);
    target.Reset();
    depth.Reset();
    check(swap->ResizeBuffers(0, w, h, DXGI_FORMAT_UNKNOWN, 0), "ResizeBuffers");
    ComPtr<ID3D11Texture2D> back;
    check(swap->GetBuffer(0, IID_PPV_ARGS(&back)), "Back buffer");
    check(device->CreateRenderTargetView(back.Get(), nullptr, &target), "Render target");
    D3D11_TEXTURE2D_DESC d{};
    d.Width = w;
    d.Height = h;
    d.MipLevels = d.ArraySize = d.SampleDesc.Count = 1;
    d.Format = DXGI_FORMAT_D32_FLOAT;
    d.BindFlags = D3D11_BIND_DEPTH_STENCIL;
    ComPtr<ID3D11Texture2D> tex;
    check(device->CreateTexture2D(&d, nullptr, &tex), "Depth texture");
    check(device->CreateDepthStencilView(tex.Get(), nullptr, &depth), "Depth view");
}
void Renderer::upload(const Field &f) {
    auto structured = [&](int slot, const void *ptr, size_t count, UINT stride) {
        unsigned char empty[64] = {};
        D3D11_BUFFER_DESC b{};
        b.ByteWidth = (UINT)std::max<size_t>(1, count) * stride;
        b.Usage = D3D11_USAGE_IMMUTABLE;
        b.BindFlags = D3D11_BIND_SHADER_RESOURCE;
        b.MiscFlags = D3D11_RESOURCE_MISC_BUFFER_STRUCTURED;
        b.StructureByteStride = stride;
        D3D11_SUBRESOURCE_DATA data{count ? ptr : empty};
        ComPtr<ID3D11Buffer> buf;
        check(device->CreateBuffer(&b, &data, &buf), "Formation buffer");
        check(
            device->CreateShaderResourceView(buf.Get(), nullptr, featureViews[slot].ReleaseAndGetAddressOf()),
            "Formation view");
    };
    structured(0, f.forms.data(), f.forms.size(), sizeof(Formation));
    structured(1, f.regions.data(), f.regions.size(), sizeof(f.regions[0]));
    structured(2, f.regionForms.data(), f.regionForms.size(), sizeof(unsigned));
    for (int i = 0; i < 2; i++) {
        D3D11_TEXTURE2D_DESC d{};
        d.Width = Field::W;
        d.Height = Field::H;
        d.ArraySize = d.MipLevels = d.SampleDesc.Count = 1;
        d.Format = DXGI_FORMAT_R32G32B32A32_FLOAT;
        d.Usage = D3D11_USAGE_IMMUTABLE;
        d.BindFlags = D3D11_BIND_SHADER_RESOURCE;
        D3D11_SUBRESOURCE_DATA data{(i ? f.geology : f.terrain).data(), Field::W * sizeof(F4), 0};
        ComPtr<ID3D11Texture2D> tex;
        check(device->CreateTexture2D(&d, &data, &tex), "Geology atlas");
        check(device->CreateShaderResourceView(tex.Get(), nullptr, textures[i].ReleaseAndGetAddressOf()),
              "Geology view");
    }
    D3D11_TEXTURE3D_DESC d{};
    d.Width = d.Height = d.Depth = Field::N;
    d.MipLevels = 1;
    d.Format = DXGI_FORMAT_R32G32B32A32_FLOAT;
    d.Usage = D3D11_USAGE_IMMUTABLE;
    d.BindFlags = D3D11_BIND_SHADER_RESOURCE;
    D3D11_SUBRESOURCE_DATA data{f.noise.data(), Field::N * sizeof(F4), Field::N * Field::N * sizeof(F4)};
    ComPtr<ID3D11Texture3D> tex;
    check(device->CreateTexture3D(&d, &data, &tex), "Rock volume");
    check(device->CreateShaderResourceView(tex.Get(), nullptr, textures[2].ReleaseAndGetAddressOf()),
          "Rock view");
    lastAlt = -1;
}
void Renderer::draw(const Field *field, const Camera &cam, int x, int y, int vw, int vh, int mode, double sun,
                    double quality) {
    const float clear[] = {.041f, .050f, .059f, 1};
    ctx->OMSetRenderTargets(1, target.GetAddressOf(), depth.Get());
    ctx->ClearRenderTargetView(target.Get(), clear);
    ctx->ClearDepthStencilView(depth.Get(), D3D11_CLEAR_DEPTH, 0, 0);
    D3D11_VIEWPORT viewport{(float)x, (float)y, (float)vw, (float)vh, 0, 1};
    ctx->RSSetViewports(1, &viewport);
    ctx->RSSetState(raster.Get());
    ctx->OMSetBlendState(nullptr, nullptr, ~0u);
    ctx->IASetPrimitiveTopology(D3D11_PRIMITIVE_TOPOLOGY_TRIANGLELIST);
    ctx->VSSetShader(skyVs.Get(), nullptr, 0);
    ctx->PSSetShader(skyPs.Get(), nullptr, 0);
    ctx->OMSetDepthStencilState(skyDepth.Get(), 0);
    ctx->Draw(3, 0);
    if (!field)
        return;
    V n = cam.ground(), rt = cam.right(), fw = cam.forward(), up = cam.up();
    double radius = field->cfg.radius, alt = cam.alt;
    double groundHeight = field->height(n);
    V eye = n * (radius + groundHeight + alt);
    double tanHalf = .445, aspect = double(vw) / vh, nearClip = std::max(.0005, std::min(alt * .009, 10000.));
    V sunlight =
        unit(n * .55 + cam.north() * .51 + cam.east() * sin(sun) * .94 + cam.north() * cos(sun) * .48);
    F4 params[20] = {f4(rt, 1 / (tanHalf * aspect)),
                     f4(up, 1 / tanHalf),
                     f4(fw, field->origin.icySurface(field->cfg.steps) ? 1 : 0),
                     f4(sunlight),
                     {(float)radius, (float)nearClip, (float)mode, (float)vh},
                     {0, 0, (float)vw, (float)alt}};
    double mapX = (atan2(n.z, n.x) / (2 * pi) + .5) * Field::W - .5,
           mapY = (asin(n.y) / pi + .5) * (Field::H - 1);
    params[6] = f4(n, groundHeight);
    params[7] = f4(cam.east(), cos(cam.lat));
    params[8] = f4({cos(cam.lon), 0, sin(cam.lon)}, sin(cam.lat));
    params[9] = {(float)floor(mapX), (float)floor(mapY), (float)(mapX - floor(mapX)),
                 (float)(mapY - floor(mapY))};
    V centre = n * radius;
    F4 ground, geo;
    field->surface(n, ground, geo);
    params[5].x = (float)field->clasts(n, ground);
    params[5].y = (float)field->climate;
    params[19] = {ground.x, (float)(n.x - (float)n.x), (float)(n.y - (float)n.y), (float)(n.z - (float)n.z)};
    for (int k = 0; k < 9; k++) {
        auto f = [&](double v) {
            double a = v / cycles[k];
            return a - floor(a);
        };
        params[10 + k] = {(float)f(centre.x), (float)f(centre.y), (float)f(centre.z), 0};
        float sample = field->noiseAt(centre, cycles[k]).x;
        params[10 + k].w =
            (float)(amplitude[k] * ((.30 + .24 * ground.z) * sample + ground.y * (.65 - abs(sample)) * 1.6) *
                    (1 - .65 * ground.w));
    }
    uploadBuffer(ctx.Get(), frame.Get(), params, 20);
    // Keep approximate cell size in screen pixels stable as the viewport changes.
    double q = std::clamp(quality * 760. / vh * mix(.61, 1., sm(2., 40., alt)), .28, 1.08);
    if (lastAlt < 0 || abs(lastAlt - alt) > .045 * alt || radius * len(lastN - n) > .047 * alt ||
        lastR != radius || lastQ != q) {
        cover.build(n, alt, radius, q);
        lastN = n;
        lastAlt = alt;
        lastQ = q;
        lastR = radius;
    }
    std::array<std::vector<Instance>, 16> groups;
    level = 0;
    spacing = 1e30;
    for (auto &[tile, mask] : cover.leaves) {
        double u = tile.u(), v = tile.v(), s = tile.half();
        V raw = cube(tile.face, u, v);
        double l = len(raw);
        V mid = raw / l, pos = mid * radius, relative = pos - eye;
        double bound = radius * s * 1.48 + 19000;
        if (dot(mid, n) + s * 1.65 < radius / (radius + alt + 24000) - .02)
            continue;
        double z = dot(relative, fw);
        if (z + bound < nearClip ||
            abs(dot(relative, rt)) > std::max(0., z) * tanHalf * aspect + bound * (1 + tanHalf * aspect) ||
            abs(dot(relative, up)) > std::max(0., z) * tanHalf + bound * 1.45)
            continue;
        Instance inst{};
        inst.centre = f4(mid);
        inst.u = f4((cube(tile.face, u + s, v) - raw) / l);
        inst.v = f4((cube(tile.face, u, v + s) - raw) / l);
        inst.relative = f4((mid - n) * radius);
        double maxComp = std::max({abs(n.x), abs(n.y), abs(n.z)});
        inst.cubeDelta = f4((raw - n / maxComp) * maxComp);
        inst.cubeU = f4((cube(tile.face, u + s, v) - raw) * maxComp);
        inst.cubeV = f4((cube(tile.face, u, v + s) - raw) * maxComp);
        for (int k = 0; k < 9; k++) {
            auto phase = [&](double p) {
                double a = p / cycles[k];
                return a - floor(a);
            };
            inst.phase[k] = {(float)phase(pos.x), (float)phase(pos.y), (float)phase(pos.z), 0};
        }
        groups[mask].push_back(inst);
        level = std::max(level, tile.level);
        spacing = std::min(spacing, 2 * s * radius / (l * grid));
    }
    std::vector<Instance> packed;
    std::array<UINT, 16> offsets{};
    for (int i = 0; i < 16; i++) {
        offsets[i] = (UINT)packed.size();
        packed.insert(packed.end(), groups[i].begin(), groups[i].end());
    }
    reserveTiles(packed.size());
    patches = (int)packed.size();
    triangles = 0;
    if (!patches)
        return;
    uploadBuffer(ctx.Get(), instances.Get(), packed.data(), packed.size());
    ID3D11ShaderResourceView *res[] = {tileView.Get(),       textures[0].Get(),     textures[1].Get(),
                                       textures[2].Get(),    featureViews[0].Get(), featureViews[1].Get(),
                                       featureViews[2].Get()};
    ID3D11SamplerState *samp[] = {globe.Get(), periodic.Get()};
    ctx->VSSetShaderResources(0, 7, res);
    ctx->PSSetShaderResources(0, 7, res);
    ctx->VSSetSamplers(0, 2, samp);
    ctx->PSSetSamplers(0, 2, samp);
    ctx->VSSetConstantBuffers(0, 1, frame.GetAddressOf());
    ctx->PSSetConstantBuffers(0, 1, frame.GetAddressOf());
    ctx->VSSetConstantBuffers(1, 1, batch.GetAddressOf());
    ctx->VSSetShader(vs.Get(), nullptr, 0);
    ctx->PSSetShader(ps.Get(), nullptr, 0);
    ctx->OMSetDepthStencilState(reversed.Get(), 0);
    ctx->IASetInputLayout(layout.Get());
    UINT stride = 8, offset = 0;
    ctx->IASetVertexBuffers(0, 1, vertices.GetAddressOf(), &stride, &offset);
    for (int i = 0; i < 16; i++)
        if (!groups[i].empty()) {
            UINT data[] = {offsets[i], 0, 0, 0};
            uploadBuffer(ctx.Get(), batch.Get(), data, 4);
            ctx->IASetIndexBuffer(index[i].Get(), DXGI_FORMAT_R16_UINT, 0);
            ctx->DrawIndexedInstanced(counts[i], (UINT)groups[i].size(), 0, 0, 0);
            triangles += counts[i] / 3 * (int)groups[i].size();
        }
}
void Renderer::present(bool vsync) { check(swap->Present(vsync ? 1 : 0, 0), "Present"); }
void Renderer::capture(const std::filesystem::path &path) {
    ComPtr<ID3D11Texture2D> back, staging;
    check(swap->GetBuffer(0, IID_PPV_ARGS(&back)), "Capture");
    D3D11_TEXTURE2D_DESC d{};
    back->GetDesc(&d);
    d.Usage = D3D11_USAGE_STAGING;
    d.BindFlags = 0;
    d.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
    d.MiscFlags = 0;
    check(device->CreateTexture2D(&d, nullptr, &staging), "Capture buffer");
    ctx->CopyResource(staging.Get(), back.Get());
    D3D11_MAPPED_SUBRESOURCE m{};
    check(ctx->Map(staging.Get(), 0, D3D11_MAP_READ, 0, &m), "Readback");
    std::ofstream out(path, std::ios::binary);
    out << "P6\n" << w << " " << h << "\n255\n";
    for (int y = 0; y < h; y++) {
        auto p = (const char *)m.pData + y * m.RowPitch;
        for (int x = 0; x < w; x++)
            out.write(p + 4 * x, 3);
    }
    ctx->Unmap(staging.Get(), 0);
}

double Renderer::depthAt(int x, int y, int viewWidth, int viewTop, int viewBottom, unsigned &uncovered) {
    ComPtr<ID3D11Resource> src;
    depth->GetResource(&src);
    D3D11_TEXTURE2D_DESC d{};
    d.Width = w;
    d.Height = h;
    d.MipLevels = d.ArraySize = d.SampleDesc.Count = 1;
    d.Format = DXGI_FORMAT_R32_TYPELESS;
    d.Usage = D3D11_USAGE_STAGING;
    d.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
    ComPtr<ID3D11Texture2D> staging;
    check(device->CreateTexture2D(&d, nullptr, &staging), "Depth readback");
    ctx->CopyResource(staging.Get(), src.Get());
    D3D11_MAPPED_SUBRESOURCE m{};
    check(ctx->Map(staging.Get(), 0, D3D11_MAP_READ, 0, &m), "Read depth");
    uncovered = 0;
    for (int row = viewTop; row < viewBottom; row++) {
        auto line = (const float *)((char *)m.pData + row * m.RowPitch);
        for (int col = 0; col < viewWidth; col++)
            if (line[col] <= 0)
                ++uncovered;
    }
    float f = ((float *)((char *)m.pData + y * m.RowPitch))[x];
    ctx->Unmap(staging.Get(), 0);
    return f;
}
