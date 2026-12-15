"""Run PlanetSim checks from a Windows checkout with Python 3.12+."""
import argparse
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]


def run(folder, *command):
    print(f"[{folder}] {' '.join(command)}", flush=True)
    subprocess.run(command, cwd=ROOT / folder, check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--target", choices=["web", "native", "all"], default="all")
    parser.add_argument("--browser", action="store_true", help="Include Edge and SwiftShader")
    args = parser.parse_args()
    if args.target == "native" and args.browser:
        parser.error("--browser requires web or all")
    if args.target in ("web", "all"):
        run("web", sys.executable, "tools/build.py")
        run("web", "node", "tests/model/referenz.cjs")
        if args.browser:
            run("web", "npm.cmd", "ci", "--prefix", "tests/browser", "--ignore-scripts")
            for test in ("planet-clouds", "cloud-lab"):
                run("web", "node", f"tests/browser/{test}.cjs")
    if args.target in ("native", "all"):
        run("native", sys.executable, "prepare.py")
        run("native", "cmd.exe", "/d", "/c", "build.cmd")
        try:
            run("native", str(ROOT / "native/Planetentechnologie.exe"),
                "--self-test", "Prueflauf-Kern")
        finally:
            report = ROOT / "native/Prueflauf-Kern/Selbsttest.txt"
            if report.is_file():
                print(report.read_text(encoding="utf-8"))


if __name__ == "__main__":
    main()
