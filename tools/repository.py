"""Check tracked Markdown links and web source coverage without a network connection."""
from pathlib import Path
import posixpath
import re
import subprocess
import sys
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "web/tools"))
from build import TOKEN

tracked = set(subprocess.check_output(
    ["git", "ls-files", "-z"], cwd=ROOT, encoding="utf-8"
).strip("\0").split("\0"))
errors = []
links = 0


def read(name):
    return (ROOT / name).read_text(encoding="utf-8")


def headings(file):
    for text in re.findall(r"^#+\s+(.+)$", read(file), re.M):
        yield re.sub(r"[^\w -]", "", text.lower()).replace(" ", "-")


def check_docs():
    global links
    for name in sorted(tracked):
        if not name.endswith(".md"):
            continue
        for href in re.findall(r"\]\(([^)]+)\)", read(name)):
            url = urlsplit(href)
            if url.scheme or url.netloc:
                continue
            links += 1
            base = posixpath.dirname(name)
            path = posixpath.normpath(posixpath.join(base, unquote(url.path))) if url.path else name
            if path not in tracked and not any(f.startswith(path + "/") for f in tracked):
                errors.append(f"{name}: missing {href}")
            elif path.endswith(".md") and url.fragment and unquote(url.fragment) not in headings(path):
                errors.append(f"{name}: missing heading {href}")


def visit(name, active=()):
    if name in active:
        raise ValueError(f"Circular dependency: {active} -> {name}")
    if name not in tracked:
        errors.append(f"{active}: untracked dependency {name}")
        return
    if name in seen:
        return
    seen.add(name)
    for match in TOKEN.finditer(read(name)):
        key = match[1] or match[2]
        child = "web/src/viewer/index.html.in" if key == "viewer64" else "web/" + key
        visit(child, active + (name,))


seen = set()
check_docs()
visit("web/src/forge/index.html.in")
sources = {f for f in tracked if f.startswith("web/src/") and not f.endswith(".md")}
for name in sorted(sources - seen):
    errors.append(f"Unreferenced web source: {name}")
if errors:
    sys.exit("\n".join(errors))
print(f"OK: {links} internal links, {len(sources)} web sources")
