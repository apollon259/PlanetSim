#include "tools.hpp"
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <atomic>
#include <fstream>
#include <sstream>
#include <stdexcept>

namespace fs = std::filesystem;
namespace tools {
namespace {
// Erhöhen, wenn sich Aufrufformat oder Programmstand ändern.
constexpr const char *revision = "PT-TOOLS-1 Magrathea bb606e3c VPLanet 3a1c5cf0";
uint64_t fnv(const std::string &s, uint64_t h = 1469598103934665603ull) {
    for (unsigned char c : s)
        h = (h ^ c) * 1099511628211ull;
    return h;
}
std::string readAll(const fs::path &p) {
    std::ifstream in(p, std::ios::binary);
    std::ostringstream s;
    s << in.rdbuf();
    return s.str();
}
std::string replaceAll(std::string s, const std::string &from, const std::string &to) {
    for (size_t at = s.find(from); at != std::string::npos; at = s.find(from, at + to.size()))
        s.replace(at, from.size(), to);
    return s;
}
std::wstring widen(const std::string &s) {
    int n = MultiByteToWideChar(CP_UTF8, 0, s.data(), (int)s.size(), nullptr, 0);
    std::wstring w(n, L'\0');
    MultiByteToWideChar(CP_UTF8, 0, s.data(), (int)s.size(), w.data(), n);
    return w;
}
std::atomic<unsigned> counter{0};
} // namespace

fs::path root() { return fs::current_path(); }

std::string run(const std::string &exe, const std::wstring &workdir,
                const std::map<std::string, std::string> &inputs, const std::string &args,
                const std::string &result) {
    uint64_t h = fnv(revision);
    h = fnv(exe, h);
    h = fnv(args, h);
    h = fnv(result, h);
    for (auto &[name, text] : inputs)
        h = fnv(text, fnv(name, h));
    char key[17];
    snprintf(key, sizeof key, "%016llx", (unsigned long long)h);
    auto cacheDir = root() / L"Zwischenspeicher";
    auto cached = cacheDir / (std::string(key) + ".txt");
    if (fs::exists(cached) && fs::file_size(cached) > 0)
        return readAll(cached);

    auto program = root() / L"tools" / widen(exe);
    if (!fs::exists(program))
        throw std::runtime_error("Hilfsprogramm fehlt: tools\\" + exe + " (build.cmd ausführen)");
    auto dir = fs::temp_directory_path() / L"Planetentechnologie" /
               (std::string(key) + "-" + std::to_string(GetCurrentProcessId()) + "-" +
                std::to_string(counter++));
    fs::create_directories(dir);
    std::string slashDir = dir.generic_u8string();
    for (auto &[name, text] : inputs)
        std::ofstream(dir / widen(name), std::ios::binary) << replaceAll(text, "{DIR}", slashDir);

    std::wstring cmd = L"\"" + program.wstring() + L"\" " + widen(replaceAll(args, "{DIR}", slashDir));
    SECURITY_ATTRIBUTES sa{sizeof sa, nullptr, TRUE};
    HANDLE log = CreateFileW((dir / L"ausgabe.log").c_str(), GENERIC_WRITE, FILE_SHARE_READ, &sa,
                             CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    STARTUPINFOW si{sizeof si};
    si.dwFlags = STARTF_USESTDHANDLES;
    si.hStdOutput = si.hStdError = log;
    si.hStdInput = nullptr;
    PROCESS_INFORMATION pi{};
    std::wstring cwd = workdir.empty() ? dir.wstring() : (root() / workdir).wstring();
    if (!CreateProcessW(nullptr, cmd.data(), nullptr, nullptr, TRUE, CREATE_NO_WINDOW, nullptr,
                        cwd.c_str(), &si, &pi)) {
        CloseHandle(log);
        throw std::runtime_error("Start fehlgeschlagen: tools\\" + exe);
    }
    WaitForSingleObject(pi.hProcess, INFINITE);
    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);
    CloseHandle(log);

    auto produced = dir / widen(replaceAll(result, "{DIR}", slashDir));
    std::string out = fs::exists(produced) ? readAll(produced) : std::string();
    std::error_code ec;
    if (out.empty()) {
        fs::remove_all(dir, ec);
        return out;
    }
    fs::create_directories(cacheDir, ec);
    auto temp = cacheDir / (std::string(key) + "." + std::to_string(GetCurrentThreadId()) + ".tmp");
    std::ofstream(temp, std::ios::binary) << out;
    fs::rename(temp, cached, ec);
    if (ec)
        fs::remove(temp, ec);
    fs::remove_all(dir, ec);
    return out;
}
} // namespace tools
