"""Assemble the two browser contexts into a single offline application."""
import base64
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
# JS fragments use comment directives so editors and linters can parse their host files.
TOKEN = re.compile(r"/\*{{(src/[a-zA-Z0-9_./-]+\.js)}}\*/|{{(viewer64|(?:src|vendor)/[a-zA-Z0-9_./-]+)}}")


def render(name, stack=()):
    if name in stack:
        raise ValueError(f"Circular include: {stack} -> {name}")
    if name == "viewer64":
        viewer = render("src/viewer/index.html.in", stack + (name,))
        return base64.b64encode(viewer.encode()).decode("ascii")
    path = (ROOT / name).resolve()
    if not path.is_relative_to(ROOT):
        raise ValueError(name)
    return TOKEN.sub(lambda match: render(match[1] or match[2], stack + (name,)),
                     path.read_text(encoding="utf-8"))


if __name__ == "__main__":
    target = ROOT / "dist/PlanetSim.html"
    content = render("src/forge/index.html.in")
    target.parent.mkdir(exist_ok=True)
    target.write_bytes(content.encode())
    print(target)
