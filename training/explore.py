"""Development runs. Compares feature groups and settings on robots and sites the model has not seen.

Phase 2 of the controlled study is never printed here. It is kept for the final report.
"""
import sys, itertools, warnings
import numpy as np, pandas as pd, lightgbm as lgb
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import GroupKFold
warnings.filterwarnings("ignore")
META = ["source", "session", "group", "label", "kind", "at", "last", "total"]

def load(folder="."):
    d = pd.concat([pd.read_csv(f"{folder}/{s}.csv.gz") for s in ("shop", "library", "study")], ignore_index=True)
    return d, [c for c in d.columns if c not in META]

def weights(d):
    """Every session counts once, large robot families are damped, and each site and class weighs the same."""
    per = d.groupby("session")["at"].transform("size")
    w = 1 / per
    fam = d.groupby(["source", "group"])["session"].transform("nunique")
    w = np.where(d.label == 1, w / np.sqrt(fam), w)
    total = pd.Series(w, index=d.index).groupby([d.source, d.label]).transform("sum")
    return (w / total * len(d) / 4).to_numpy()

PARAMS = dict(objective="binary", learning_rate=0.06, num_leaves=24, min_data_in_leaf=60, feature_fraction=0.6,
              bagging_fraction=0.8, bagging_freq=1, lambda_l2=5, verbose=-1, num_threads=4, seed=7)

def fit(d, cols, rounds=220, **kw):
    return lgb.train({**PARAMS, **kw}, lgb.Dataset(d[cols], d.label, weight=weights(d)), rounds)

def recall_at(y, p, fpr):
    h = np.sort(p[y == 0])[::-1]
    k = int(np.floor(fpr * len(h)))
    return float((p[y == 1] > h[min(k, len(h) - 1)]).mean())

def line(name, d, p):
    last = (d["last"] == 1).to_numpy(); y = d.label.to_numpy()
    out = [name.ljust(44)]
    for lab, m in (("end", last), ("after 5", (d["at"] == 5).to_numpy()), ("after 20", (d["at"] == 20).to_numpy())):
        if y[m].sum() < 10 or (1 - y[m]).sum() < 10: continue
        out.append(f"{lab}: n={m.sum()} auc={roc_auc_score(y[m], p[m]):.4f} r@1%={recall_at(y[m], p[m], .01):.3f} r@.1%={recall_at(y[m], p[m], .001):.3f}")
    print(" | ".join(out), flush=True)

def unseen_robots(d, cols, **kw):
    p = np.zeros(len(d))
    for tr, te in GroupKFold(5).split(d, groups=d.group):
        p[te] = fit(d.iloc[tr], cols, **kw).predict(d.iloc[te][cols])
    return p

if __name__ == "__main__":
    d, F = load(sys.argv[1] if len(sys.argv) > 1 else ".")
    e = d[d["last"] == 1]
    print(e.groupby(["source", "kind"]).size().to_string())
    for s in ("shop", "library"):
        x = e[(e.source == s) & (e.label == 1)].group.value_counts(); print(s, "robot families", len(x), x.head(25).to_dict())
    known = d[d.label >= 0]
    shop, lib = known[known.source == "shop"], known[known.source == "library"]
    both = known[known.source != "study"]
    study = known[(known.source == "study") & known.kind.str.startswith("phase1")]
    groups = {
        "everything": F,
        "no referrer": [c for c in F if c not in ("no_referrer", "follows_links")],
        "no page extras": [c for c in F if c not in ("image_share", "code_share", "extras_per_page", "page_share", "call_share", "burst_max", "visit_ratio")],
        "no path depth": [c for c in F if c not in ("depth_mean", "depth_spread", "query_share")],
        "no depth, no status": [c for c in F if c not in ("depth_mean", "depth_spread", "query_share", "redirect_share", "miss_share", "fault_share", "unchanged_share")],
        "timing and repetition only": ["requests", "minutes", "per_minute", "visit_ratio", "gap_median", "gap_spread", "gap_cv", "gap_even", "burst_max", "distinct_pages", "top_page_share", "top_page_run", "beat_cv", "beat_gap", "shapes", "top_shape_share", "walk_share", "hours_active"],
    }
    for name, cols in groups.items():
        print("\n#", name, len(cols))
        for s, x in (("shop", shop), ("library", lib)):
            line(f"{s}, robots never seen", x, unseen_robots(x, cols))
        a, b = fit(shop, cols), fit(lib, cols)
        line("learned on shop, tested on library", lib, a.predict(lib[cols]))
        line("learned on library, tested on shop", shop, b.predict(shop[cols]))
        m = fit(both, cols); p = m.predict(study[cols]); line("learned on both, tested on study phase 1", study, p)
        for k in ("phase1:moderate_bot", "phase1:advanced_bot", "phase1:moderate", "phase1:advanced"):
            q = study.kind.isin([k, "phase1:human"]).to_numpy()
            if (study.kind == k).any(): line("   " + k, study[q], p[q])
        rented = d[(d.label == -1) & (d["last"] == 1)]
        if len(rented):
            o = unseen_robots(shop, cols); h = o[((shop.label == 0) & (shop["last"] == 1)).to_numpy()]; t = np.quantile(h, .99)
            print(f"rented servers with a browser name flagged {(a.predict(rented[cols]) > t).mean():.3f}, home visitors {np.mean(h > t):.3f}")
    m = fit(both, F); g = pd.Series(m.feature_importance("gain"), F).sort_values(ascending=False); print("\n", (g / g.sum()).round(3).head(20).to_string())
