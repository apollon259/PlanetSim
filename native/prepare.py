"""Fetch pinned solver sources for the Windows build. Python 3.12+."""
from hashlib import file_digest
from pathlib import Path
from urllib.request import urlopen
import shutil
import tarfile
import tempfile

ROOT = Path(__file__).resolve().parent
CACHE = ROOT / "build"
SOURCES = {
    "gsl-src": ("gsl", "https://ftp.gnu.org/gnu/gsl/gsl-2.9.tar.gz",
                "9af74cd9f2dde82f36eb9bab12b6c56e408f2f635f56e0b117cb29ba6dd1b31e"),
    "Magrathea": ("mag", "https://codeload.github.com/Magrathea-model/Magrathea/tar.gz/bb606e3c6d659507a0ce0bfb6b6cbc315dfe7ac4",
                  "a46fd557209cf1c64fddad9502b612a24e7d8cbb3f38eb9cfc883ea4b1c389c0"),
    "vplanet-src": ("vpl", "https://codeload.github.com/VirtualPlanetaryLaboratory/vplanet/tar.gz/3a1c5cf08b5cbb2557c63c3b7629204ae7331c14",
                    "cbe3fc1887631d19c5cda9acda39e5eb3ff00d3331ca9bd18c6f71d19221bfb9"),
}


def install(folder, key, url, checksum):
    target = ROOT / "third_party" / folder
    marker = ".source-sha256"
    if target.exists():
        if (target / marker).is_file() and (target / marker).read_text() == checksum:
            return
        raise RuntimeError(f"Existing tree, refusing to overwrite: {target}")
    archive = CACHE / (key + ".tar.gz")
    with tempfile.TemporaryDirectory(dir=CACHE) as tmp:
        if not archive.exists():
            part = Path(tmp) / "download"
            with urlopen(url, timeout=120) as response, part.open("wb") as stream:
                shutil.copyfileobj(response, stream)
            part.rename(archive)
        with archive.open("rb") as stream:
            if file_digest(stream, "sha256").hexdigest() != checksum:
                raise RuntimeError(f"SHA256 mismatch, check cached file: {archive}")
        with tarfile.open(archive) as source:
            members = [m for m in source if key == "gsl" or
                       m.name.partition("/")[2].startswith(("src/", "LICENSE", "tabulated/"))]
            source.extractall(tmp, members=members, filter="data")
        tree, = Path(tmp).iterdir()
        (tree / marker).write_text(checksum)
        tree.rename(target)
    print(f"Installed {folder}")


if __name__ == "__main__":
    CACHE.mkdir(exist_ok=True)
    for name, spec in SOURCES.items():
        install(name, *spec)
        if name == "Magrathea":
            # Match the Windows checkout. The solver seeks within this text
            # table and can feed invalid interpolation points to GSL with LF.
            table = ROOT / "third_party/Magrathea/tabulated/SiPREM.txt"
            data = table.read_bytes()
            windows = data.replace(b"\r\n", b"\n").replace(b"\n", b"\r\n")
            if windows != data:
                table.write_bytes(windows)
