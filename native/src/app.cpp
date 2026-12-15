#include "renderer.hpp"
#include "imgui.h"
#include "imgui_impl_win32.h"
#include "imgui_impl_dx11.h"
#include <chrono>
#include <future>
#include <fstream>
#include <iomanip>
#include <sstream>
#include <memory>
#include <cstdio>
#include <numeric>
#include <optional>
int selfTest(const std::filesystem::path &);
extern IMGUI_IMPL_API LRESULT ImGui_ImplWin32_WndProcHandler(HWND, UINT, WPARAM, LPARAM);
namespace fs = std::filesystem;
using Clock = std::chrono::steady_clock;
static LRESULT CALLBACK windowProc(HWND w, UINT m, WPARAM a, LPARAM b) {
    if (ImGui_ImplWin32_WndProcHandler(w, m, a, b))
        return 1;
    if (m == WM_DESTROY) {
        PostQuitMessage(0);
        return 0;
    }
    if (m == WM_GETMINMAXINFO) {
        auto *info = (MINMAXINFO *)b;
        info->ptMinTrackSize = {850, 620};
        return 0;
    }
    if (m == WM_SYSCOMMAND && (a & 0xfff0) == SC_KEYMENU)
        return 0;
    return DefWindowProc(w, m, a, b);
}
static std::string number(double v, int places = 0) {
    std::ostringstream s;
    s << std::fixed << std::setprecision(places) << v;
    auto r = s.str();
    std::replace(r.begin(), r.end(), '.', ',');
    return r;
}
static std::string metric(double v) {
    return abs(v) >= 10000  ? number(v / 1000., 0) + " km"
           : abs(v) >= 1000 ? number(v / 1000., 2) + " km"
           : abs(v) >= 1    ? number(v, v < 10 ? 2 : 0) + " m"
                            : number(v * 100, 1) + " cm";
}
static ImVec4 rgb(int r, int g, int b) { return {r / 255.f, g / 255.f, b / 255.f, 1}; }
static ImVec4 copper = rgb(228, 166, 111), soft = rgb(150, 162, 165), white = rgb(230, 232, 224);
struct Lab {
    Renderer &r;
    Camera cam;
    Config edit;
    uint32_t seed = 38172;
    int selectedEpoch = epochs, comparisonEpoch = 0;
    V comparisonPoint{};
    double desiredAlt = 0, sun = -1.24, quality = .72;
    int mode = 0, tab = 0, site = 0;
    bool help = false, drag = false, look = false;
    std::shared_ptr<Field> world;
    std::future<std::shared_ptr<Field>> task;
    std::atomic<int> progress{0};
    ImFont *regular = nullptr, *large = nullptr, *mono = nullptr, *captionFont = nullptr;
    float side = 326, top = 58, foot = 32;
    std::map<std::string, ImVec2> *testButtons = nullptr;
    int width = 1280, height = 800;

    explicit Lab(Renderer &renderer) : r(renderer) {
        auto &io = ImGui::GetIO();
        io.IniFilename = nullptr;
        io.LogFilename = nullptr;
        io.ConfigFlags |= ImGuiConfigFlags_NavEnableKeyboard;
        auto font = [&](const char *path, float size) {
            return fs::exists(path) ? io.Fonts->AddFontFromFileTTF(path, size) : io.Fonts->AddFontDefault();
        };
        regular = font("C:/Windows/Fonts/segoeui.ttf", 16);
        large = font("C:/Windows/Fonts/segoeuib.ttf", 28);
        mono = font("C:/Windows/Fonts/consola.ttf", 14);
        captionFont = font("C:/Windows/Fonts/segoeuib.ttf", 13);
        auto &st = ImGui::GetStyle();
        st.WindowBorderSize = 0;
        st.WindowRounding = 0;
        st.FrameRounding = 4;
        st.GrabRounding = 3;
        st.FramePadding = {9, 6};
        st.ItemSpacing = {8, 7};
        st.ScrollbarSize = 7;
        auto c = st.Colors;
        c[ImGuiCol_Text] = white;
        c[ImGuiCol_TextDisabled] = soft;
        c[ImGuiCol_WindowBg] = rgb(25, 30, 32);
        c[ImGuiCol_FrameBg] = rgb(42, 49, 51);
        c[ImGuiCol_FrameBgHovered] = rgb(57, 66, 67);
        c[ImGuiCol_FrameBgActive] = rgb(67, 74, 73);
        c[ImGuiCol_Button] = rgb(43, 50, 51);
        c[ImGuiCol_ButtonHovered] = rgb(66, 72, 70);
        c[ImGuiCol_ButtonActive] = rgb(96, 78, 62);
        c[ImGuiCol_CheckMark] = copper;
        c[ImGuiCol_SliderGrab] = copper;
        c[ImGuiCol_SliderGrabActive] = white;
        c[ImGuiCol_Separator] = rgb(61, 67, 67);
        c[ImGuiCol_Header] = rgb(73, 67, 58);
        c[ImGuiCol_HeaderHovered] = rgb(73, 72, 65);
        c[ImGuiCol_PopupBg] = rgb(34, 40, 41);
    }
    ~Lab() {
        if (task.valid())
            task.wait();
    }
    void generate() {
        if (task.valid())
            return;
        edit.seed = (uint32_t)seed;
        edit.steps = selectedEpoch;
        progress = 0;
        task = std::async(std::launch::async,
                          [this, c = edit] { return std::make_shared<Field>(c, &progress); });
    }
    void orbit() {
        if (!world)
            return;
        desiredAlt = world->cfg.radius * 2.08;
        cam.tiltBias = 0;
        cam.az = 0;
    }
    void finish() {
        auto generated = task.get();
        bool replay = world && world->cfg.seed == generated->cfg.seed;
        world = std::move(generated);
        r.upload(*world);
        if (!replay) {
            comparisonEpoch = 0;
            orbit();
            cam.alt = desiredAlt;
            tab = 0;
        }
        site = 0;
    }
    void update(double dt) {
        if (task.valid() && task.wait_for(std::chrono::seconds(0)) == std::future_status::ready)
            finish();
        if (!world)
            return;
        auto &io = ImGui::GetIO();
        float left = width - side;
        bool over = io.MousePos.x >= 0 && io.MousePos.x < left && io.MousePos.y >= top &&
                    io.MousePos.y < height - foot && !help &&
                    !ImGui::IsPopupOpen(nullptr, ImGuiPopupFlags_AnyPopupId);
        if (over && io.MouseWheel)
            desiredAlt *= exp(-.30 * io.MouseWheel);
        if (over && ImGui::IsMouseClicked(0))
            drag = true;
        if (over && ImGui::IsMouseClicked(1))
            look = true;
        if (!io.MouseDown[0])
            drag = false;
        if (!io.MouseDown[1])
            look = false;
        if (look) {
            cam.az += io.MouseDelta.x * .005;
            cam.tiltBias = std::clamp(cam.tiltBias - io.MouseDelta.y * .004, -1.45, 1.45);
        }
        V n = cam.ground(), heading = cam.heading(), rt = cam.right();
        double move = std::min(1.7, cam.alt / world->cfg.radius);
        if (drag) {
            n = unit(n + (rt * (-io.MouseDelta.x) + heading * io.MouseDelta.y) * (move * .0021));
            cam.point(n);
        }
        if (over && !io.WantTextInput) {
            double forward = ImGui::IsKeyDown(ImGuiKey_W) - ImGui::IsKeyDown(ImGuiKey_S);
            double right = ImGui::IsKeyDown(ImGuiKey_D) - ImGui::IsKeyDown(ImGuiKey_A);
            cam.point(unit(n + (heading * forward + rt * right) * (dt * move * (io.KeyShift ? 2.8 : .7))));
            if (ImGui::IsKeyPressed(ImGuiKey_Home))
                orbit();
            if (ImGui::IsKeyPressed(ImGuiKey_F1))
                help = true;
        }
        desiredAlt = std::clamp(desiredAlt, .03, world->cfg.radius * 9);
        cam.alt = exp(mix(log(cam.alt), log(desiredAlt), 1 - exp(-11 * dt)));
        cam.pitch =
            std::clamp((1 - sm(.0002, .19, cam.alt / world->cfg.radius)) * 1.22 + cam.tiltBias, 0., 1.53);
    }
    void section(const char *label) {
        ImGui::Spacing();
        ImGui::PushFont(captionFont);
        ImGui::TextColored(copper, "%s", label);
        ImGui::PopFont();
    }
    void row(const char *key, const std::string &value) {
        ImGui::TextColored(soft, "%s", key);
        ImGui::SameLine();
        ImGui::SetCursorPosX(side - 21 - ImGui::CalcTextSize(value.c_str()).x);
        ImGui::TextUnformatted(value.c_str());
    }
    bool button(const char *label, float w = -1) {
        bool clicked = ImGui::Button(label, {w, 30});
        if (testButtons) {
            auto a = ImGui::GetItemRectMin(), b = ImGui::GetItemRectMax();
            (*testButtons)[label] = {(a.x + b.x) * .5f, (a.y + b.y) * .5f};
        }
        return clicked;
    }
    void chrome() {
        auto dl = ImGui::GetBackgroundDrawList();
        float vw = width - side;
        auto write = [&](ImFont *f, float x, float y, ImVec4 color, const std::string &str) {
            dl->AddText(f, f->FontSize, {x, y}, ImGui::ColorConvertFloat4ToU32(color), str.c_str());
        };
        ImU32 line = IM_COL32(83, 91, 92, 145), accent = IM_COL32(228, 166, 111, 255);
        dl->AddRectFilled({0, 0}, {(float)width, top}, IM_COL32(22, 27, 29, 255));
        dl->AddLine({0, top - 1}, {(float)width, top - 1}, line);
        dl->AddCircle({32, 29}, 13, accent, 48, 1.6f);
        dl->PathArcTo({28, 23}, 12, .1f, 2.4f, 22);
        dl->PathStroke(accent, 0, 1.4f);
        dl->AddLine({22, 38}, {42, 20}, accent, 1.25f);
        write(regular, 57, 18, white, "Planetentechnologie");
        write(mono, 233, 21, soft, "/  GEOLOGISCHES LABOR");
        write(mono, width - 255, 21, copper, task.valid() ? "GEOLOGIE WIRD BERECHNET" : r.gpu);
        dl->AddRectFilled({0, (float)height - foot}, {(float)width, (float)height},
                          IM_COL32(21, 26, 28, 255));
        dl->AddLine({0, (float)height - foot}, {(float)width, (float)height - foot}, line);
        write(captionFont, 19, height - foot + 7, soft,
              "Ziehen   Drehen       ·       Mausrad   Höhe       ·       Rechte Maus   Blick       ·       "
              "WASD   Bewegen");
        if (world)
            write(mono, width - side + 18, height - foot + 8, soft,
                  number(ImGui::GetIO().Framerate, 0) + " FPS   /   LOD " + std::to_string(r.level) +
                      "   /   " + std::to_string(r.patches) + " Patches");
        if (world) {
            write(captionFont, 24, top + 18, copper,
                  cam.alt > world->cfg.radius * .5 ? "ORBIT"
                  : cam.alt > 10000                ? "REGIONALANSICHT"
                                                   : "OBERFLÄCHE");
            write(mono, 24, top + 39, white, metric(cam.alt) + " über Grund");
            double x = cam.lon * 180 / pi, y = cam.lat * 180 / pi;
            write(mono, 24, height - foot - 27, soft,
                  number(abs(y), 3) + (y >= 0 ? "° N" : "° S") + "    " + number(abs(x), 3) +
                      (x >= 0 ? "° O" : "° W"));
            if (vw > 610)
                write(mono, vw - 155, height - foot - 27, soft, "MASSSTAB   1 : 1");
        } else {
            write(large, 35, top + 43, white, "Planet entsteht");
            write(mono, 37, top + 86, copper,
                  "Geologisches Modell   " + std::to_string(progress.load()) + " %");
        }
    }
    void analysis() {
        if (!world) {
            ImGui::TextWrapped("Der erste Planet wird berechnet.");
            return;
        }
        auto &f = *world;
        V n = cam.ground();
        F4 t, g;
        f.surface(n, t, g);
        section("ANSICHT");
        const char *modes[] = {"Gesteinsfarben", "Höhenrelief", "Tektonik und Vulkanismus",
                               "Abfluss und Sedimente"};
        ImGui::SetNextItemWidth(-1);
        ImGui::Combo("##ebene", &mode, modes, 4);
        const char *legends[] = {
            "Dunkler Basalt bis heller Granitoid", "Tief  ·  Blaugrau     Hoch  ·  Ocker",
            "Rot  ·  Hebung     Türkis  ·  Dehnung", "Blau  ·  Einzugsgebiet     Ocker  ·  Ablagerung"};
        ImGui::TextColored(soft, "%s", legends[mode]);
        ImGui::Spacing();
        ImGui::Separator();
        section("PROBE UNTER DER KAMERA");
        ImGui::PushFont(large);
        ImGui::TextUnformatted(f.rock(n).c_str());
        ImGui::PopFont();
        row("Geländehöhe", metric(f.height(n)));
        row("Tiefe  ·  5 km", f.rock(n, 5000));
        const char *reason = f.origin.icySurface(f.cfg.steps)
                                 ? "Eiskruste über der Hydrosphäre. Eigene Eisprozesse folgen in einer späteren Phase."
                             : t.z > .37 ? "Erstarrte Lava überprägt die ältere Kruste."
                             : g.z > .16 ? "Ein Impakt hat das Ausgangsgestein zertrümmert."
                             : t.w > .46 ? "Transportiertes Material hat sich hier abgelagert."
                             : t.y > .30 ? "Konvergenz hebt und metamorphisiert die Kruste."
                             : g.x > .53 ? "Hier dominiert felsische, differenzierte Kruste."
                                         : "Hier dominiert mafisches Krustenmaterial.";
        ImGui::PushStyleColor(ImGuiCol_Text, soft);
        ImGui::TextWrapped("%s", reason);
        ImGui::PopStyleColor();
        ImGui::Spacing();
        ImGui::Separator();
        section("GELÄNDE ERKUNDEN");
        const char *sites[] = {"Gebirgshochland", "Vulkanprovinz", "Impaktbecken", "Sedimentbecken",
                               "Erosionstal"};
        ImGui::SetNextItemWidth(-1);
        if (ImGui::BeginCombo("##ziel", f.availableSites[site] ? sites[site] : "Kein Ziel gewählt")) {
            for (int j = 0; j < 5; j++)
                if (f.availableSites[j] && ImGui::Selectable(sites[j], j == site))
                    site = j;
            ImGui::EndCombo();
        }
        ImGui::BeginDisabled(!f.availableSites[site]);
        if (button("Region anfliegen", (side - 52) * .62f)) {
            cam.point(f.sites[site]);
            desiredAlt = f.siteAltitude[site];
            cam.tiltBias = (site == 1 || site == 2) ? -1.22 : -.08;
        }
        ImGui::EndDisabled();
        ImGui::SameLine();
        if (button("Orbit", -1))
            orbit();
        if (button("Bodenansicht  ·  2 m")) {
            desiredAlt = 2;
            cam.tiltBias = 0;
        }
        ImGui::Spacing();
        ImGui::Separator();
        section("BELEUCHTUNG");
        float angle = (float)(sun * 180 / pi);
        ImGui::SetNextItemWidth(-1);
        if (ImGui::SliderFloat("##sun", &angle, -180, 180, "Lichtrichtung  %.0f°"))
            sun = angle * pi / 180;
    }
    void timeline() {
        if (!world)
            return;
        auto &f = *world;
        auto &state = f.origin.state[f.cfg.steps];
        section("ZEIT SEIT DER AKKRETION");
        ImGui::SetNextItemWidth(-1);
        ImGui::SliderInt("##epoche", &selectedEpoch, 0, epochs, "Schritt %d / 40");
        row("Gewähltes Alter", number(f.origin.state[selectedEpoch].ageGyr, 2) + " Mrd. J.");
        ImGui::BeginDisabled(task.valid());
        if (button("Frühkörper", (side - 48) * .41f)) {
            selectedEpoch = 0;
            seed = f.cfg.seed;
            generate();
        }
        ImGui::SameLine();
        if (button("Zeitpunkt zeigen")) {
            seed = f.cfg.seed;
            generate();
        }
        ImGui::EndDisabled();
        if (task.valid())
            ImGui::ProgressBar(progress.load() * .01f, {-1, 6}, "");
        auto point = cam.ground();
        if (len(point - comparisonPoint) > .00001 || !comparisonEpoch) {
            comparisonPoint = point;
            comparisonEpoch = 0;
            Field::Evidence e;
            F4 t, g;
            f.surface(point, t, g, &e);
            if (e.epoch > 0 && abs(e.effect) > 1)
                comparisonEpoch = e.epoch;
            else {
                auto &col = f.column(point);
                for (auto it = col.beds.rbegin(); it != col.beds.rend(); ++it)
                    if (it->metres >= 10) {
                        comparisonEpoch = it->epoch;
                        break;
                    }
            }
        }
        if (comparisonEpoch) {
            section("EREIGNIS AM ORT");
            row("Modellalter", number(f.origin.state[comparisonEpoch].ageGyr, 2) + " Mrd. J.");
            ImGui::BeginDisabled(task.valid());
            if (button("Davor", (side - 48) * .5f)) {
                seed = f.cfg.seed;
                selectedEpoch = comparisonEpoch - 1;
                generate();
            }
            ImGui::SameLine();
            if (button("Danach")) {
                seed = f.cfg.seed;
                selectedEpoch = comparisonEpoch;
                generate();
            }
            ImGui::EndDisabled();
        }
        section("REGIME UND WÄRME");
        row(f.origin.hydroMassKg > 0 ? "Regime des Gesteinskörpers" : "Tektonik-Regime", regimeName(state.regime));
        if (state.ice != IceRegime::None)
            row("Hydrosphäre", iceRegimeName(state.ice));
        if (state.iceShellKm > 0)
            row("Eisschale", metric(state.iceShellKm * 1000));
        if (state.oceanKm > 0)
            row("Ozean unter dem Eis", metric(state.oceanKm * 1000));
        row("Manteltemperatur", number(state.mantleK) + " K");
        row("Kerntemperatur", number(state.coreK) + " K");
        if (state.innerCoreKm > 0)
            row("Innerer Kern", metric(state.innerCoreKm * 1000));
        row("Schmelzanteil oberer Mantel", number(100 * state.meltFraction, 1) + " %");
        row("Lithosphäre", metric(state.lidKm * 1000));
        row("Oberflächenwärmestrom", number(1000 * state.heatWm2, 1) + " mW/m²");
        row("Zerfallswärme", number(state.radiogenicW / 1e12, 2) + " TW");
        if (state.tidalW > 1e9)
            row("Gezeitenheizung", number(state.tidalW / 1e12, 2) + " TW");
        row("Oberfläche · Modellmittel", number(state.surfaceK) + " K");
        row("Sternleuchtkraft", number(state.luminositySun, 4) + " Sonnen");
        row("Gasdruck · Platzhalter", number(state.pressurePa / 100000, 3) + " bar");
        row("Große Impakte", std::to_string(f.majorImpacts));
        row("Regionale Eruptionen", std::to_string(f.majorEruptions));
        section("BILANZ AM KAMERASTANDORT");
        Field::Evidence trace;
        F4 t, g;
        f.surface(cam.ground(), t, g, &trace);
        if (trace.epoch >= 0 && abs(trace.effect) > .02) {
            const char *cause = trace.kind == 0 ? "Einschlag" : trace.kind == 1 ? "Eruption" : "Abflussrinne";
            ImGui::TextWrapped("%s · %s Mrd. J. nach Akkretion. Lokaler Höhenbeitrag heute %s.", cause,
                               number(f.origin.state[trace.epoch].ageGyr, 2).c_str(),
                               metric(trace.effect).c_str());
            if (trace.kind == 2)
                row("Abflusswirksame Fläche", number(trace.catchmentKm2) + " km²");
        }
        auto &col = f.column(cam.ground());
        row("Tektonische Hebung", metric(col.uplift));
        row("Tektonische Senkung", metric(col.subsidence));
        row("Abtrag durch Abfluss", metric(col.eroded));
        row("Sediment abgelagert", metric(col.sediment));
        row("Lava abgelagert", metric(col.lava));
        row("Impakt-Aushub", metric(col.excavation));
        row("Impakt-Auswurf", metric(col.ejecta));
        section("ERHALTENE SCHICHTEN · REGIONALRASTER");
        double topDepth = 0;
        for (auto it = col.beds.rbegin(); it != col.beds.rend(); ++it) {
            if (it->metres >= .01)
                ImGui::TextWrapped("%s · %s bis %s Tiefe · %s Mrd. J.", materialName(it->material),
                                   metric(topDepth).c_str(), metric(topDepth + it->metres).c_str(),
                                   number(f.origin.state[it->epoch].ageGyr, 2).c_str());
            topDepth += it->metres;
        }
        ImGui::TextWrapped("Grundgebirge ab %s Tiefe", metric(topDepth).c_str());
    }
    void generator() {
        section("KÖRPER ERZEUGEN");
        ImGui::TextUnformatted("Seed");
        ImGui::SetNextItemWidth(side - 127);
        ImGui::InputScalar("##seed", ImGuiDataType_U32, &seed);
        ImGui::SameLine();
        if (button("Zufällig", -1))
            seed = (int)((uint64_t)Clock::now().time_since_epoch().count() & 0x7fffffffu);
        ImGui::Spacing();
        ImGui::BeginDisabled(task.valid());
        ImGui::PushStyleColor(ImGuiCol_Button, rgb(113, 78, 52));
        if (button("Planet berechnen")) {
            selectedEpoch = epochs;
            generate();
        }
        ImGui::PopStyleColor();
        ImGui::EndDisabled();
        if (task.valid())
            ImGui::ProgressBar(progress.load() * .01f, {-1, 6}, "");
        ImGui::Spacing();
        ImGui::Separator();
        if (world) {
            auto &o = world->origin;
            section("SYSTEM");
            row("Körperart", o.kindName());
            row("Stern", o.starName() + " · " + number(o.starMass, 2) + " Sonnenmassen");
            if (o.spec.kind == BodyKind::Moon) {
                row("Gasriese", number(o.spec.giantMassKg / 1.89813e27, 2) + " Jupitermassen");
                row("Gasriese um den Stern", number(o.orbitAU, 2) + " AE");
                row("Mondbahn", metric(o.spec.moonSemiM));
            } else
                row("Bahnradius", number(o.orbitAU, 3) + " AE");
            row("Exzentrizität", number(o.spec.eccentricity, 4));
            section("ZUSAMMENSETZUNG UND AUFBAU");
            row("Masse", number(o.massKg / 5.9722e24, 4) + " Erdmassen");
            row("Radius", metric(o.radius));
            row("Schwerebeschleunigung", number(o.gravity, 2) + " m/s²");
            row("Metallkern", number(o.coreFraction * 100, 1) + " % der Masse");
            row("Wasser", o.waterFraction >= .001 ? number(o.waterFraction * 100, 1) + " % der Masse"
                                                  : number(o.waterFraction * 1e6) + " ppm");
            row("Kernradius", metric(o.coreRadius));
            if (o.hydroMassKg > 0)
                row("Hydrosphäre", metric(o.radius - o.rockRadius));
            if (o.interior.solved) {
                row("Zentraldruck", number(o.interior.centralGPa, 0) + " GPa");
                for (auto it = o.interior.layers.rbegin(); it != o.interior.layers.rend(); ++it)
                    if (it->outerM - it->innerM > .002 * o.radius)
                        ImGui::TextWrapped("%s · %s bis %s Tiefe", it->phase.c_str(),
                                           metric(o.radius - it->outerM).c_str(),
                                           metric(o.radius - it->innerM).c_str());
            } else
                ImGui::TextWrapped("Magrathea fand keine Lösung. Radius aus Zeng-Kurven.");
        }
        section("DARSTELLUNG");
        int q = quality < .6 ? 2 : quality > .8 ? 0 : 1;
        const char *qs[] = {"Schnell", "Ausgewogen", "Fein"};
        ImGui::SetNextItemWidth(-1);
        if (ImGui::Combo("##quality", &q, qs, 3))
            quality = q == 2 ? .48 : q == 0 ? .97 : .72;
        ImGui::TextWrapped("%s", r.gpu.c_str());
        if (world) {
            row("Kleinste Meshweite", metric(r.spacing));
            row("Dreiecke", std::to_string(r.triangles));
            row("Generierungszeit", number(world->buildSeconds, 2) + " s");
        }
        ImGui::Spacing();
        if (button("Bedienung"))
            help = true;
    }
    void drawInterface() {
        chrome();
        ImGui::SetNextWindowPos({width - side, top});
        ImGui::SetNextWindowSize({side, height - top - foot});
        ImGui::PushStyleVar(ImGuiStyleVar_WindowPadding, {18, 15});
        ImGui::Begin("Inspektor", nullptr,
                     ImGuiWindowFlags_NoTitleBar | ImGuiWindowFlags_NoResize | ImGuiWindowFlags_NoCollapse |
                         ImGuiWindowFlags_NoMove | ImGuiWindowFlags_NoNavFocus |
                         ImGuiWindowFlags_AlwaysUseWindowPadding);
        ImGui::PushFont(captionFont);
        std::string kind = world ? world->origin.kindName() : "Planetenkörper";
        for (auto [lower, upper] : {std::pair<const char *, const char *>{"ä", "Ä"}, {"ö", "Ö"}, {"ü", "Ü"}})
            for (size_t at = kind.find(lower); at != std::string::npos; at = kind.find(lower))
                kind.replace(at, 2, upper);
        std::transform(kind.begin(), kind.end(), kind.begin(),
                       [](unsigned char c) { return c < 128 ? (char)toupper(c) : (char)c; });
        ImGui::TextColored(copper, "%s  /  %s", kind.c_str(),
                           world ? std::to_string(world->cfg.seed).c_str() : "...");
        ImGui::PopFont();
        ImGui::PushFont(large);
        ImGui::TextUnformatted("Planetenentwicklung");
        ImGui::PopFont();
        if (world) {
            ImGui::TextColored(soft, "R  %s km     /     %s Mrd. Jahre",
                               number(world->cfg.radius / 1000).c_str(),
                               number(world->origin.state[world->cfg.steps].ageGyr, 2).c_str());
        }
        ImGui::Spacing();
        for (int i = 0; i < 3; i++) {
            if (i)
                ImGui::SameLine();
            ImGui::PushStyleColor(ImGuiCol_Button, i == tab ? rgb(84, 70, 57) : rgb(40, 47, 49));
            if (button(i == 2 ? "Verlauf" : i == 1 ? "Generator" : "Analyse", (side - 52) / 3.f))
                tab = i;
            ImGui::PopStyleColor();
        }
        if (tab == 2)
            timeline();
        else if (tab == 1)
            generator();
        else
            analysis();
        ImGui::End();
        ImGui::PopStyleVar();
        if (help) {
            ImGui::OpenPopup("Bedienung");
            help = false;
        }
        ImGui::SetNextWindowSize({450, 0});
        if (ImGui::BeginPopupModal("Bedienung", nullptr, ImGuiWindowFlags_AlwaysAutoResize)) {
            ImGui::TextWrapped(
                "Linke Maustaste ziehen, um den Planeten zu drehen. Das Mausrad ändert die Höhe über dem "
                "lokalen Gelände. Rechts ziehen ändert Neigung und Richtung. WASD bewegt die Kamera "
                "tangential, Umschalt beschleunigt. Pos1 führt zurück in den Orbit.");
            ImGui::Spacing();
            ImGui::TextWrapped("Die Probe beschreibt den Punkt unter der Kamera. Bei schrägem Blick liegt er "
                               "unterhalb der Bildmitte. Der Generator berechnet aus demselben Seed und "
                               "denselben Parametern erneut dieselbe Welt.");
            if (button("Schließen"))
                ImGui::CloseCurrentPopup();
            ImGui::EndPopup();
        }
    }
};

struct Timers {
    ComPtr<ID3D11Query> disjoint, begin, end;
    Timers(ID3D11Device *d) {
        auto make = [&](D3D11_QUERY t, ComPtr<ID3D11Query> &q) {
            D3D11_QUERY_DESC p{t, 0};
            if (FAILED(d->CreateQuery(&p, &q)))
                throw std::runtime_error("GPU-Zeitmessung fehlgeschlagen");
        };
        make(D3D11_QUERY_TIMESTAMP_DISJOINT, disjoint);
        make(D3D11_QUERY_TIMESTAMP, begin);
        make(D3D11_QUERY_TIMESTAMP, end);
    }
    void start(ID3D11DeviceContext *c) {
        c->Begin(disjoint.Get());
        c->End(begin.Get());
    }
    double stop(ID3D11DeviceContext *c) {
        c->End(end.Get());
        c->End(disjoint.Get());
        c->Flush();
        D3D11_QUERY_DATA_TIMESTAMP_DISJOINT freq{};
        UINT64 a, b;
        auto get = [&](ID3D11Query *q, void *p, UINT bytes) {
            HRESULT hr;
            while ((hr = c->GetData(q, p, bytes, 0)) == S_FALSE)
                SwitchToThread();
            if (FAILED(hr))
                throw std::runtime_error("GPU-Zeitabfrage fehlgeschlagen");
        };
        get(disjoint.Get(), &freq, sizeof(freq));
        get(begin.Get(), &a, sizeof(a));
        get(end.Get(), &b, sizeof(b));
        return freq.Disjoint ? -1 : (b - a) * 1000. / freq.Frequency;
    }
};
static int run(HINSTANCE inst, bool bench, bool uiTest, fs::path report) {
    SetProcessDPIAware();
    WNDCLASSW wc{};
    wc.hInstance = inst;
    wc.lpfnWndProc = windowProc;
    wc.lpszClassName = L"PlanetentechnologieLab";
    wc.hCursor = LoadCursor(nullptr, IDC_ARROW);
    RegisterClassW(&wc);
    int w = (bench || uiTest) ? 1440 : std::clamp(GetSystemMetrics(SM_CXSCREEN) - 100, 940, 1500),
        h = (bench || uiTest) ? 900 : std::clamp(GetSystemMetrics(SM_CYSCREEN) - 135, 630, 950);
    RECT bounds{0, 0, w, h};
    AdjustWindowRect(&bounds, WS_OVERLAPPEDWINDOW, FALSE);
    HWND hwnd = CreateWindowW(wc.lpszClassName, L"Planetentechnologie — Geologisches Labor",
                              WS_OVERLAPPEDWINDOW, CW_USEDEFAULT, CW_USEDEFAULT, bounds.right - bounds.left,
                              bounds.bottom - bounds.top, nullptr, nullptr, inst, nullptr);
    if (!hwnd)
        throw std::runtime_error("Fenster konnte nicht geöffnet werden");
    Renderer renderer(hwnd);
    ImGui::CreateContext();
    ImGui_ImplWin32_Init(hwnd);
    ImGui_ImplDX11_Init(renderer.device.Get(), renderer.ctx.Get());
    Lab lab(renderer);
    lab.generate();
    if (!bench && !uiTest)
        ShowWindow(hwnd, SW_SHOW);
    if (bench) {
        lab.finish();
        fs::create_directories(report);
        std::ofstream(report / "Tiefenprobe.txt", std::ios::trunc).close();
        std::ofstream map(report / "Atlas.ppm", std::ios::binary);
        map << "P6\n" << Field::W << " " << Field::H << "\n255\n";
        for (auto t : lab.world->terrain) {
            unsigned char v[3] = {(unsigned char)(sat(t.x / 11000 + .38) * 255),
                                  (unsigned char)(sat(t.z) * 255), (unsigned char)(sat(t.y) * 255)};
            map.write((char *)v, 3);
        }
    }
    std::map<std::string, ImVec2> targets;
    int testStep = 0, testFrame = 0;
    uint32_t firstSeed = 0;
    auto testStart = Clock::now();
    std::ofstream uiLog;
    if (uiTest) {
        fs::create_directories(report);
        uiLog.open(report / "Bedienpruefung.txt");
        lab.testButtons = &targets;
    }
    std::ofstream results;
    if (bench) {
        results.open(report / "GPU-Messung.csv");
        results << "GPU,ClientPx,ViewportPx,Ansicht,Hoehe_m,Frames,GPU_Median_ms,GPU_P95_ms,Frame_Median_ms,"
                   "Frame_P95_ms,LOD_max,Patches,Dreiecke,Min_Meshweite_m\n";
    }
    std::optional<Timers> timer;
    if (bench)
        timer.emplace(renderer.device.Get());
    std::vector<double> gpu, wall;
    auto last = Clock::now();
    bool running = true;
    int sample = 0, scene = 0;
    const char *names[] = {"Orbit",    "Gebirge",   "Impaktbecken", "Boden",       "Zentimeter", "LOD-Flug",
                           "Nadir-2m", "Nadir-3cm", "Wuerfelkante", "Wuerfelecke", "Suedpol",    "Nordpol"};
    while (running) {
        MSG message;
        while (PeekMessage(&message, nullptr, 0, 0, PM_REMOVE)) {
            if (message.message == WM_QUIT)
                running = false;
            TranslateMessage(&message);
            DispatchMessage(&message);
        }
        if (!running)
            break;
        RECT rect;
        GetClientRect(hwnd, &rect);
        int width = rect.right, height = rect.bottom;
        if (width < 1 || height < 1 || IsIconic(hwnd)) {
            Sleep(40);
            continue;
        }
        renderer.resize(width, height);
        lab.width = width;
        lab.height = height;
        lab.side = std::clamp(width * .238f, 292.f, 346.f);
        auto now = Clock::now();
        double dt = std::clamp(std::chrono::duration<double>(now - last).count(), .0001, .12);
        last = now;
        ImGui_ImplDX11_NewFrame();
        ImGui_ImplWin32_NewFrame();
        if (uiTest && lab.world) {
            const char *actions[] = {
                "Generator", "Zufällig", "Planet berechnen", "Region anfliegen", "Bodenansicht  ·  2 m",
                "Orbit",     "Verlauf",  "Frühkörper",       "Zeitpunkt zeigen"};
            if (testStep == 0)
                firstSeed = lab.world->cfg.seed;
            if (Clock::now() - testStart > std::chrono::seconds(40))
                throw std::runtime_error("Bedienprüfung: Zeitlimit erreicht");
            if (testStep < 9 && !(testStep == 3 && (lab.task.valid() || lab.world->cfg.seed == firstSeed)) &&
                !(testStep == 8 && lab.task.valid())) {
                if (testStep == 8) {
                    if (testFrame == 0 && lab.world->cfg.steps != 0)
                        throw std::runtime_error("Frühkörper wurde nicht geladen");
                    lab.selectedEpoch = epochs / 2;
                }
                auto pos = targets.find(actions[testStep]);
                if (pos != targets.end()) {
                    auto &io = ImGui::GetIO();
                    io.AddFocusEvent(true);
                    io.AddMousePosEvent(pos->second.x, pos->second.y);
                    if (testFrame == 2)
                        io.AddMouseButtonEvent(0, true);
                    if (testFrame == 3)
                        io.AddMouseButtonEvent(0, false);
                    if (++testFrame == 7) {
                        bool ok = testStep == 0   ? lab.tab == 1
                                  : testStep == 1 ? (uint32_t)lab.seed != firstSeed
                                  : testStep == 2 ? (lab.task.valid() || lab.world->cfg.seed != firstSeed)
                                  : testStep == 3 ? lab.desiredAlt == lab.world->siteAltitude[lab.site]
                                  : testStep == 4 ? lab.desiredAlt == 2
                                  : testStep == 5 ? lab.desiredAlt > lab.world->cfg.radius
                                  : testStep == 6 ? lab.tab == 2
                                  : testStep == 7 ? (lab.task.valid() || lab.world->cfg.steps == 0)
                                                  : (lab.task.valid() || lab.world->cfg.steps == epochs / 2);
                        if (!ok)
                            throw std::runtime_error(std::string("Bedienprüfung: ") + actions[testStep]);
                        uiLog << "OK  " << actions[testStep] << "\n";
                        testFrame = 0;
                        ++testStep;
                    }
                }
            } else if (testStep == 9 && !lab.task.valid()) {
                if (lab.world->cfg.steps != epochs / 2)
                    throw std::runtime_error("Zeitleiste nicht angewandt");
                running = false;
            }
        }
        ImGui::NewFrame();
        if (bench) {
            double alt[] = {lab.world->cfg.radius * 2.08,
                            lab.world->siteAltitude[0],
                            lab.world->siteAltitude[2],
                            2,
                            .03,
                            1000,
                            2,
                            .03,
                            2,
                            2,
                            .03,
                            2};
            if (scene > 0)
                lab.cam.point(lab.world->sites[scene == 2 ? 2 : 0]);
            lab.cam.alt = lab.desiredAlt = alt[scene];
            lab.cam.pitch = scene == 0 ? 0 : scene == 1 ? 1.14 : scene == 2 ? 0. : 1.22;
            if (scene >= 6)
                lab.cam.pitch = 0;
            if (scene == 8)
                lab.cam.point(unit(V{1, .32, 1}));
            if (scene == 9)
                lab.cam.point(unit(V{1, 1, 1}));
            if (scene == 10)
                lab.cam.point(V{0, -1, 0});
            if (scene == 11)
                lab.cam.point(V{0, 1, 0});
            if (scene == 5) {
                lab.cam.alt = lab.desiredAlt = 10000 * exp(-sample / 18.);
                lab.cam.lon += sample * 1e-6;
            }
        } else
            lab.update(dt);
        if (bench)
            timer->start(renderer.ctx.Get());
        renderer.draw(lab.world.get(), lab.cam, 0, (int)lab.top, (int)(width - lab.side),
                      height - (int)(lab.top + lab.foot), lab.mode, lab.sun, lab.quality);
        lab.drawInterface();
        ImGui::Render();
        ImGui_ImplDX11_RenderDrawData(ImGui::GetDrawData());
        if (bench) {
            double ms = timer->stop(renderer.ctx.Get());
            double elapsed = std::chrono::duration<double, std::milli>(Clock::now() - now).count();
            if (sample >= 10 && ms >= 0) {
                gpu.push_back(ms);
                wall.push_back(elapsed);
            }
            if (sample == 24 && scene >= 6) {
                unsigned holes = 0;
                double z =
                    renderer.depthAt((int)((width - lab.side) / 2), (int)((height + lab.top - lab.foot) / 2),
                                     (int)(width - lab.side), (int)lab.top, height - (int)lab.foot, holes);
                std::ofstream(report / "Tiefenprobe.txt", std::ios::app)
                    << names[scene] << " GPU-Abstand: " << std::max(.0005, lab.cam.alt * .009) / z
                    << " m, offene Pixel: " << holes << "\n";
                if (holes || abs(std::max(.0005, lab.cam.alt * .009) / z - lab.cam.alt) > .01)
                    throw std::runtime_error("Tiefen- oder Nahttest fehlgeschlagen: " +
                                             std::string(names[scene]));
            }
            if (sample == 24)
                renderer.capture(report / (std::string(names[scene]) + ".ppm"));
            renderer.present(false);
            if (++sample == 70) {
                if (gpu.empty())
                    throw std::runtime_error("Keine gültigen GPU-Messwerte");
                std::sort(gpu.begin(), gpu.end());
                std::sort(wall.begin(), wall.end());
                size_t mid = gpu.size() / 2, p95 = (gpu.size() - 1) * 95 / 100;
                results << renderer.gpu << "," << width << "x" << height << "," << int(width - lab.side)
                        << "x" << int(height - lab.top - lab.foot) << "," << names[scene] << ","
                        << std::setprecision(9) << lab.cam.alt << "," << gpu.size() << "," << gpu[mid] << ","
                        << gpu[p95] << "," << wall[mid] << "," << wall[p95] << "," << renderer.level << ","
                        << renderer.patches << "," << renderer.triangles << "," << renderer.spacing << "\n";
                results.flush();
                gpu.clear();
                wall.clear();
                sample = 0;
                if (++scene == 12)
                    running = false;
            }
        } else {
            renderer.present(!uiTest);
            if (uiTest)
                Sleep(3);
        }
    }
    if (bench) {
        // Follow a real eruption generated late enough to show the same terrain
        // before, immediately after, and at the selected body's present age.
        // Seit Phase 1 sind nicht alle Körper vulkanisch (Eiskrusten, kalte
        // Körper): erster Seed einer festen Folge mit passender Eruption.
        Config c{686395u, epochs};
        std::shared_ptr<Field> mature;
        size_t chosen = 0;
        for (int attempt = 0; attempt < 40; attempt++, c.seed += 137279u) {
            mature = std::make_shared<Field>(c);
            chosen = mature->forms.size();
            double best = -1;
            for (size_t i = 0; i < mature->forms.size(); ++i) {
                auto &shape = mature->forms[i];
                int e = mature->records[i].epoch;
                if (shape.axisV.w < 2 || shape.axisV.w >= 4 || e < 6 || e > 33)
                    continue;
                double score = shape.low.w * shape.axisU.w;
                if (score > best) {
                    chosen = i;
                    best = score;
                }
            }
            if (chosen < mature->forms.size())
                break;
        }
        if (chosen == mature->forms.size())
            throw std::runtime_error("Zeitvergleich ohne Eruption");
        const auto form = mature->forms[chosen];
        V n = unit(V{form.centre.x, form.centre.y, form.centre.z});
        int eruption = mature->records[chosen].epoch;
        std::ofstream track(report / "Zeitvergleich.csv");
        track << "Seed,Step,Age_Gyr,Lat_deg,Lon_deg,Height_m,Lava_deposited_m,Ejecta_deposited_m,Eroded_m,"
                 "Sediment_deposited_m,Layer_count\n";
        for (int epoch : {eruption - 1, eruption, epochs}) {
            c.steps = epoch;
            lab.world = epoch == epochs ? mature : std::make_shared<Field>(c);
            renderer.upload(*lab.world);
            lab.cam.point(n);
            lab.cam.alt = form.centre.w * mature->cfg.radius * 6.;
            lab.cam.az = 0;
            lab.cam.pitch = .20;
            lab.tab = 2;
            lab.selectedEpoch = epoch;
            lab.mode = 0;
            ImGui_ImplDX11_NewFrame();
            ImGui_ImplWin32_NewFrame();
            ImGui::NewFrame();
            renderer.draw(lab.world.get(), lab.cam, 0, (int)lab.top, (int)(lab.width - lab.side),
                          lab.height - (int)(lab.top + lab.foot), 0, lab.sun, lab.quality);
            lab.drawInterface();
            ImGui::Render();
            ImGui_ImplDX11_RenderDrawData(ImGui::GetDrawData());
            renderer.capture(report / ("Epoche-" + std::to_string(epoch) + ".ppm"));
            const auto &col = lab.world->column(n);
            track << std::setprecision(10) << c.seed << "," << epoch << ","
                  << mature->origin.state[epoch].ageGyr << "," << lab.cam.lat * 180 / pi << ","
                  << lab.cam.lon * 180 / pi << "," << lab.world->height(n) << "," << col.lava << ","
                  << col.ejecta << "," << col.eroded << "," << col.sediment << "," << col.beds.size() << "\n";
        }
    }
    ImGui_ImplDX11_Shutdown();
    ImGui_ImplWin32_Shutdown();
    ImGui::DestroyContext();
    DestroyWindow(hwnd);
    return 0;
}
int WINAPI wWinMain(HINSTANCE instance, HINSTANCE, PWSTR, int) {
    auto path = fs::absolute(__wargv[0]).parent_path();
    std::wstring mode = __argc > 1 ? __wargv[1] : L"";
    auto report = __argc > 2 ? fs::absolute(__wargv[2]) : path / L"Pruefungen";
    fs::current_path(path);
    try {
        if (mode == L"--self-test")
            return selfTest(report);
        return run(instance, mode == L"--benchmark", mode == L"--ui-test", report);
    } catch (const std::exception &e) {
        if (mode.empty())
            MessageBoxA(nullptr, e.what(), "Planetentechnologie", MB_OK | MB_ICONERROR);
        else {
            fs::create_directories(report);
            std::ofstream(report / "Fehler.txt") << e.what();
        }
        return 1;
    }
}
