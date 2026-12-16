"""Print the first records of the library logs, so the parser is written against the real file."""
import urllib.request
BASE = "https://zenodo.org/api/records/3477932/files/"
for name, n in (("public_v2.json", 6000), ("simple_features.csv", 1500), ("semantic_features.csv", 500)):
    req = urllib.request.Request(f"{BASE}{name}/content", headers={"User-Agent": "moat-research (+https://github.com/rohitDurbha/moat)", "Range": f"bytes=0-{n}"})
    with urllib.request.urlopen(req, timeout=120) as r:
        print("=====", name, r.status); print(r.read(n).decode("utf8", "replace"))
