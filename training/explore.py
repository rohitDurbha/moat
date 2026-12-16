"""Development comparison. Raw numbers, ranks within the site, or both?"""
import numpy as np, pandas as pd
import train as T

T.KNOTS = np.r_[0, .001, .002, .004, .007, np.arange(.01, .991, .01), .993, .996, .998, .999, 1]
d, ALL = T.load("."); d = d[~d.kind.str.startswith("phase2") & (d.label >= 0)].reset_index(drop=True)
raw = d[T.USED].to_numpy(); rel = {s: T.relative(d, s) for s in T.SHARES}
pick = d.session.map(lambda s: T.zlib.crc32(s.encode()) % 3).to_numpy(); X = np.choose(pick[:, None], [rel[s] for s in T.SHARES])
site = {s: (d.source == s).to_numpy() for s in ("shop", "library", "study")}; names = list(T.USED)
CUTS = (.99, .997, .999)

def tops(e, s, view):
    m = (e["view"] == view).to_numpy(); t = T.visits(e[m], s[m]); i = e[m].groupby(e.session[m] + "/" + e["view"][m])[["plan", "label"]].first().reindex(t.index); return t.to_numpy(), i

def show(name, e, s, view="full"):
    v, i = tops(e, s, view); p = v[(i.label == 0).to_numpy()]
    for c in CUTS: print(f"    {name:30s} {view:5s} at {c:.3f} false alarms {100 * (p >= c).mean():5.2f}%  " + " ".join(f"{k.split(':')[-1]}={(v[(i.plan == k).to_numpy()] >= c).mean():.2f}" for k in sorted(i.plan.unique()) if k not in ("browser", "phase1:human")), flush=True)
    print(f"    {name:30s} {view:5s} at own 1%                    " + " ".join(f"{k.split(':')[-1]}={T.recall(v[(i.plan == k).to_numpy()], p, .01):.2f}" for k in sorted(i.plan.unique()) if k not in ("browser", "phase1:human")), flush=True)

def build(train):
    out = {}
    T.USED = names; out["ranks"] = T.Scorer(d[train], X[train]); out["raw"] = T.Scorer(d[train], raw[train])
    T.USED = names + ["r_" + n for n in names]; out["both"] = T.Scorer(d[train], np.hstack([raw[train], X[train]])); T.USED = names
    return out

def scores(m, sel, share=.1):
    r = rel[share][sel]; a, b = m["ranks"].score(r), m["raw"].score(raw[sel])
    return {"ranks": a, "raw": b, "both": m["both"].score(np.hstack([raw[sel], r])), "lower of the two": np.minimum(a, b), "average": 1 - np.exp((np.log(np.maximum(1 - a, 1e-6)) + np.log(np.maximum(1 - b, 1e-6))) / 2)}

for here, there in (("shop", "library"), ("library", "shop")):
    m = build(site[here]); e = d[site[there]].reset_index(drop=True); print(f"\n######## learned on the {here}, tested on the {there}")
    s = scores(m, site[there])
    for view in ("full", "pages", "bare"):
        for n, v in s.items(): show(n, e, v, view)
    for share in (.02, .3):
        print("  share of bots", share)
        for n, v in scores(m, site[there], share).items(): show(n, e, v)
m = build(site["shop"] | site["library"]); e = d[site["study"]].reset_index(drop=True); print("\n######## learned on both, tested on phase 1 of the study")
for n, v in scores(m, site["study"]).items(): show(n, e, v)
