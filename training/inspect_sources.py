"""Print what each public data set holds, so the parsers are written against real files."""
import io, json, os, subprocess, sys, urllib.request, zipfile

def get(url, path=None):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (research download)"})
    with urllib.request.urlopen(req, timeout=120) as r:
        if path is None:
            return r.read()
        with open(path, "wb") as f:
            while chunk := r.read(1 << 20):
                f.write(chunk)

def section(name):
    print("\n=====", name, flush=True)

section("library logs (Zenodo 3477932)")
try:
    rec = json.loads(get("https://zenodo.org/api/records/3477932"))
    print(rec["metadata"]["title"], rec["metadata"].get("license"))
    for f in rec["files"]:
        print(f["key"], round(f["size"] / 1e6, 1), "MB", f["links"]["self"])
except Exception as e:
    print("failed", e)

section("controlled study with human and scripted visitors (Kaggle mirror)")
try:
    get("https://www.kaggle.com/api/v1/datasets/download/subradeepdas02/web-bot-detection-datsset", "study.zip")
    z = zipfile.ZipFile("study.zip")
    names = z.namelist()
    print(len(names), "files")
    for n in [n for n in names if "mouse_movements" not in n][:60]:
        print(z.getinfo(n).file_size, n)
    for n in [n for n in names if "annotations" in n][:3]:
        print(n, z.read(n)[:300])
    for n in [n for n in names if n.endswith(".log")][:4]:
        print(n, z.read(n)[:900].decode("utf8", "replace"))
    subprocess.run([sys.executable, "-m", "pip", "install", "-q", "python-docx"])
    import docx
    print("\n".join(p.text for p in docx.Document(io.BytesIO(z.read("README.docx"))).paragraphs)[:6000])
except Exception as e:
    print("failed", repr(e))

section("online shop logs (Kaggle, CC0)")
try:
    get("https://www.kaggle.com/api/v1/datasets/download/eliasdabbas/web-server-access-logs", "shop.zip")
    z = zipfile.ZipFile("shop.zip")
    for i in z.infolist():
        print(i.filename, round(i.file_size / 1e6, 1), "MB")
    with z.open("access.log") as f:
        for _ in range(4):
            print(f.readline().decode("utf8", "replace").strip()[:400])
except Exception as e:
    print("failed", repr(e))
