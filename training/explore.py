"""Development comparison. Every number is replaced by its rank among the visitors of the same site."""
import warnings
import numpy as np, pandas as pd
import train as T
from sklearn.model_selection import GroupKFold
warnings.filterwarnings("ignore")

d, ALL = T.load("."); d = d[(d.label >= 0) & (d.source != "study")].reset_index(drop=True)
SITE = {"depth_mean", "depth_spread", "query_share", "hours_active", "redirect_share", "miss_share", "fault_share", "unchanged_share", "head_share"}
LOOKS = {"image_share", "code_share", "extras_per_page", "page_share", "visit_ratio", "burst_max", "requests", "minutes", "per_minute"}
plain = [f for f in ALL if f not in SITE]
STAGES = [(5, 0, 11), (20, 12, 34), (60, 35, 10**9)]  # measured at, used from, used to
KNOTS = np.linspace(0, 1, 101)

def reference(e, at, bots_share, size, seed=0):
    """The visitors that a site owner has seen. Most are people, some are bots, and nobody says which."""
    r = np.random.default_rng(seed); e = e[e["at"] == at]; p = e[e.label == 0]; b = e[e.label == 1]
    n = min(size, len(p)); k = int(n * bots_share / (1 - bots_share))
    x = np.vstack([p[ALL].to_numpy()[r.choice(len(p), n, replace=False)], b[ALL].to_numpy()[r.choice(len(b), k)]])
    return [np.quantile(c[~np.isnan(c)], KNOTS, method="nearest") if (~np.isnan(c)).sum() > 20 else None for c in x.T]

def ranks(x, ref):
    out = np.full(x.shape, np.nan, "float32")
    for j, s in enumerate(ref):
        if s is None: continue
        out[:, j] = np.where(np.isnan(x[:, j]), np.nan, (np.searchsorted(s, x[:, j], "left") + np.searchsorted(s, x[:, j], "right")) / 2 / len(s))
    return out

def relative(d, bots_share=0.1, size=20000, seed=0):
    g = d.copy()
    for s in d.source.unique():
        for view in ("full", "pages", "bare"):
            e = d[(d.source == s) & (d["view"] == view)]
            for at, lo, hi in STAGES:
                m = e.index[e["at"].between(lo, hi)]
                if len(m): g.loc[m, ALL] = ranks(d.loc[m, ALL].to_numpy(), reference(e, at, bots_share, size, seed))
    return g

def top(x, s, view):
    k = (x["view"] == view).to_numpy(); v = T.visits(x[k], s[k])
    return v.to_numpy(), x[k].groupby(x.session[k] + "/" + x["view"][k])[["plan", "label"]].first().reindex(v.index)

def line(name, v, i, cut):
    print(f"    {name:34s} false alarms {100 * (v[(i.label == 0).to_numpy()] >= cut).mean():5.2f}%  " + " ".join(f"{k}={(v[(i.plan == k).to_numpy()] >= cut).mean():.2f}" for k in sorted(i.plan.unique()) if k != "browser"), flush=True)

base = relative(d); other = {"bots are 2% of the site": relative(d, .02), "bots are 30% of the site": relative(d, .3), "only 300 people seen so far": relative(d, .1, 300), "only 1000 people seen so far": relative(d, .1, 1000)}
print("ready", flush=True)
for title, cols, share in (("no site structure", plain, 0), ("all numbers", ALL, 0), ("timing and choice only", [f for f in plain if f not in LOOKS], 0), ("with some declared robots", plain, .1), ("with more declared robots", plain, .3), ("all numbers and more declared robots", ALL, .3)):
    T.F = cols; T.MIX["declared"] = max(share, 1e-9); print("\n########", title, len(cols))
    for here, there in (("shop", "library"), ("library", "shop")):
        tr = base[(base.source == here) & ((base.family != "declared") | (share > 0))].reset_index(drop=True); te = base[base.source == there].reset_index(drop=True)
        raw = np.zeros(len(tr))
        for a, b in GroupKFold(3).split(tr, groups=tr.group): raw[b] = T.fit(tr.iloc[a]).predict(tr.iloc[b][T.F], raw_score=True)
        m = T.fit(tr); v, i = top(tr, raw, "full"); people = v[(i.label == 0).to_numpy()]; cut, strict = np.quantile(people, [.99, .999])
        p = m.predict(te[T.F], raw_score=True); v, i = top(te, p, "full"); own = v[(i.label == 0).to_numpy()]
        print(f"  learned on the {here}, tested on the {there}, own 1%: " + " ".join(f"{k}={T.recall(v[(i.plan == k).to_numpy()], own, .01):.2f}" for k in sorted(i.plan.unique()) if k != "browser"))
        line("as trained", v, i, cut); line("as trained, strict", v, i, strict)
        for view in ("pages", "bare"): line(view, *top(te, p, view), cut)
        if cols is plain:
            for n, g in other.items():
                x = g[g.source == there].reset_index(drop=True); line(n, *top(x, m.predict(x[T.F], raw_score=True), "full"), cut)
