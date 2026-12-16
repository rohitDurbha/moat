"""Development comparison. How can a score learned on some sites be trusted on a new one?"""
import sys, warnings
import numpy as np, pandas as pd
import train as T
from sklearn.model_selection import GroupKFold
warnings.filterwarnings("ignore")

d, ALL = T.load("."); d = d[(d.label >= 0) & (d.source != "study")].reset_index(drop=True)
SITE = {"depth_mean", "depth_spread", "query_share", "hours_active", "redirect_share", "miss_share", "fault_share", "unchanged_share", "head_share"}
LOOKS = {"image_share", "code_share", "extras_per_page", "page_share", "visit_ratio", "burst_max", "requests", "minutes", "per_minute"}
sets = {"all": ALL, "no site structure": [f for f in ALL if f not in SITE], "timing and choice of pages only": [f for f in ALL if f not in SITE | LOOKS]}
MIXED = 0.1  # share of bots among the unlabelled visitors that a new site would show us

def unlabelled(e, v, r):
    """What a site owner has: every visitor, most of them people, and nobody says which."""
    people = np.flatnonzero(e.label == 0); bots = np.flatnonzero(e.label == 1)
    return np.r_[v[people], v[r.choice(bots, int(len(people) * MIXED / (1 - MIXED)))]]

def ranks(x, ref):
    out = np.full(x.shape, np.nan, "float32")
    for j in range(x.shape[1]):
        s = np.sort(ref[:, j][~np.isnan(ref[:, j])])
        if len(s): out[:, j] = np.where(np.isnan(x[:, j]), np.nan, (np.searchsorted(s, x[:, j], "left") + np.searchsorted(s, x[:, j], "right")) / 2 / len(s))
    return out

def run(name, tr, te, families):
    r = np.random.default_rng(0); tr = tr[(tr.family == "people") | tr.family.isin(families)].reset_index(drop=True)
    raw = np.zeros(len(tr))
    for a, b in GroupKFold(3).split(tr, groups=tr.group): raw[b] = T.fit(tr.iloc[a]).predict(tr.iloc[b][T.F], raw_score=True)
    m = T.fit(tr); p = m.predict(te[T.F], raw_score=True)
    def top(x, s):
        k = (x["view"] == "full").to_numpy(); v = T.visits(x[k], s[k]); return v.to_numpy(), x[k].groupby(x.session[k] + "/" + x["view"][k])[["plan", "label"]].first().reindex(v.index)
    a, ai = top(tr, raw); b, bi = top(te, p); home = a[ai.label == 0]; mix = unlabelled(bi, b, r); people = b[bi.label == 0]; cut = np.quantile(home, .99)
    q = lambda x: np.quantile(x, [.25, .5, .8, .9])
    H, S = q(home), q(mix)
    maps = {"as trained": b, "shifted by the median": b - S[1] + H[1], "median and 80%": (b - S[1]) / (S[2] - S[1]) * (H[2] - H[1]) + H[1], "median and 90%": (b - S[1]) / (S[3] - S[1]) * (H[3] - H[1]) + H[1], "25% and median": (b - S[1]) / (S[1] - S[0]) * (H[1] - H[0]) + H[1]}
    kinds = [k for k in sorted(bi.plan.unique()) if k != "browser"]
    print(f"\n{name}  own 1%: " + " ".join(f"{k}={T.recall(b[(bi.plan == k).to_numpy()], people, .01):.2f}" for k in kinds))
    for n, v in maps.items(): print(f"    {n:24s} false alarms {100 * (v[(bi.label == 0).to_numpy()] >= cut).mean():5.2f}%  " + " ".join(f"{k}={(v[(bi.plan == k).to_numpy()] >= cut).mean():.2f}" for k in kinds), flush=True)

for title, cols in sets.items():
    T.F = cols; print("\n########", title, len(cols))
    for here, there in (("shop", "library"), ("library", "shop")):
        for head, fam in T.HEADS.items(): run(f"{head}, learned on the {here}, tested on the {there}", d[d.source == here], d[d.source == there].reset_index(drop=True), fam)

print("\n######## each number replaced by its rank among the visitors of the same site")
T.F = sets["no site structure"]; g = d.copy(); r = np.random.default_rng(1)
for s in ("shop", "library"):
    for view in ("full", "pages", "bare"):
        for lo, hi in ((0, 8), (9, 35), (36, 10**9)):
            m = ((d.source == s) & (d["view"] == view) & d["at"].between(lo, hi)).to_numpy(); e = d[m].reset_index(drop=True)
            if len(e): g.loc[m, T.F] = ranks(e[T.F].to_numpy(), unlabelled(e, e[T.F].to_numpy(), r))
for here, there in (("shop", "library"), ("library", "shop")):
    for head, fam in T.HEADS.items(): run(f"{head}, learned on the {here}, tested on the {there}", g[g.source == here], g[g.source == there].reset_index(drop=True), fam)
