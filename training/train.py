"""Trains the model, tests it and writes src/model.json, docs/results.json and test/fixtures/model-samples.json.

The model reads each number twice, once as it is and once as its rank among the visitors of the same site, because
"two seconds between pages" is odd on one site and ordinary on another. The comparison group is what a real site owner
has, which is a mix of people and some bots that nobody has labelled.

Every result comes from visitors, sites, robot families or habits that the tested model had not seen.
Phase 2 of the controlled study is only read when FINAL=1, so nothing could be tuned on it.
"""
import json, os, sys, warnings, zlib
import numpy as np, pandas as pd, lightgbm as lgb
from sklearn.ensemble import IsolationForest
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import GroupKFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
warnings.filterwarnings("ignore")

FINAL = os.environ.get("FINAL") == "1"
META = ["source", "session", "group", "label", "kind", "view", "at", "last", "total", "family", "plan"]
# Timing and the choice of pages. How a site is built (images, scripts, depth of addresses) is measured but left out,
# because it made the score worse on sites that were not in training.
USED = ["gap_median", "gap_spread", "gap_cv", "gap_even", "gap_tail", "gap_floor", "gap_mix", "no_referrer", "follows_links", "post_share",
        "distinct_pages", "top_page_share", "top_page_run", "returns", "beat_cv", "beat_even", "beat_gap", "shapes", "top_shape_share", "walk_share"]
STAGES = [(5, 0, 11), (20, 12, 34), (60, 35, 10**9)]  # compared with visitors measured at, for visits from, to
KNOTS = np.r_[0, .001, .002, .004, .007, np.arange(.01, .991, .01), .993, .996, .998, .999, 1].round(4)  # finer where it is rare
SHARES = (0.02, 0.1, 0.3)  # how much of the comparison group is bots. Unknown in real life, so training sees all three.
PARAMS = dict(objective="binary", learning_rate=0.06, num_leaves=31, min_data_in_leaf=80, feature_fraction=0.6, max_bin=127,
              bagging_fraction=0.8, bagging_freq=1, lambda_l2=5, verbose=-1, num_threads=4, seed=7)
ROUNDS = 280
TAILS = [0.5, 0.2, 0.1, 0.05, 0.02, 0.01, 0.005, 0.002, 0.001, 0.0005, 0.0002]
MIX = {"people": 1.0, "declared": 0.3, "composed": 0.6, "study": 0.1}
CAREFUL = 0.999

def load(folder="."):
    d = pd.concat([pd.read_csv(f"{folder}/{s}.csv.gz", dtype={"group": str, "session": str}) for s in ("shop", "library", "study")], ignore_index=True)
    composed = d.kind.str.startswith("composed")
    d["family"] = np.where(composed, "composed", np.where(d.source == "study", "study", np.where(d.label == 1, "declared", np.where(d.label == 0, "people", "rented"))))
    d["plan"] = np.where(composed, d.kind.str.split(":").str[1], d.kind)
    f = [c for c in d.columns if c not in META]
    d[f] = d[f].astype("float32")
    return d, f

# The comparison with other visitors of the same site

def knots(rows):
    return [np.quantile(c[~np.isnan(c)], KNOTS, method="nearest") if (~np.isnan(c)).sum() >= 20 else None for c in rows.T]

def reference(e, at, share, size=20000, seed=0):
    r = np.random.default_rng(seed); e = e[e["at"] == at]; p = e[e.label == 0]; b = e[e.label == 1]
    n = min(size, len(p)); k = min(int(n * share / (1 - share)), 4 * len(b))
    x = [p[USED].to_numpy()[r.choice(len(p), n, replace=False)]] + ([b[USED].to_numpy()[r.choice(len(b), k)]] if k else [])
    return knots(np.vstack(x))

def ranks(x, ref):
    out = np.full(x.shape, np.nan, "float32")
    for j, s in enumerate(ref):
        if s is not None: out[:, j] = np.where(np.isnan(x[:, j]), np.nan, (np.searchsorted(s, x[:, j], "left") + np.searchsorted(s, x[:, j], "right")) / 2 / len(s))
    return out

def compared(d, share, size=20000, seed=0, seen=None):
    """The numbers and their ranks. `seen` holds the visitors that the site has already met, by default those in `d`."""
    out = np.full((len(d), len(USED)), np.nan, "float32"); seen = d if seen is None else seen; x = d[USED].to_numpy()
    for s in d.source.unique():
        for view in ("full", "pages", "bare"):
            here = ((d.source == s) & (d["view"] == view)).to_numpy(); e = seen[(seen.source == s) & (seen["view"] == view) & (seen.label >= 0)]
            for at, lo, hi in STAGES:
                m = here & d["at"].between(lo, hi).to_numpy()
                if m.any(): out[m] = ranks(x[m], reference(e, at, share, size, seed))
    return np.hstack([x, out])

# Training

def weights(d):
    """Every session counts once, large robot families are damped, and each kind of visitor gets its share."""
    w = 1 / d.groupby("session")["at"].transform("size")
    fam = d.groupby(["source", "group"])["session"].transform("nunique")
    w = np.where(d.family == "declared", w / np.sqrt(fam), w)
    part = d.source + "/" + d.family + "/" + d.label.astype(str)
    total = pd.Series(w, index=d.index).groupby(part).transform("sum")
    share = d.family.map(MIX) / d.groupby("family")["source"].transform("nunique")
    return (w / total * share * len(d)).to_numpy()

def fit(d, x):
    return lgb.train(PARAMS, lgb.Dataset(x, d.label, weight=weights(d), feature_name=(USED + ["rank_" + n for n in USED])[:x.shape[1]]), ROUNDS)

def visits(d, raw, upto=10**9):
    """The highest value each visit reached, which is what matters when a visitor is judged again and again."""
    m = (d["at"] <= upto).to_numpy()
    return pd.Series(raw[m]).groupby((d.session[m] + "/" + d["view"][m]).to_numpy()).max()

class Scorer:
    """The trees, and a table that says how rare a value is among ordinary visits."""
    def __init__(self, d, x, folds=3):
        d = d.reset_index(drop=True); raw = np.zeros(len(d))
        for a, b in GroupKFold(folds).split(d, groups=d.group): raw[b] = fit(d.iloc[a], x[a]).predict(x[b], raw_score=True)
        people = (d.family == "people").to_numpy(); p = d[people]; top = visits(p, raw[people])
        src = p.groupby(p.session + "/" + p["view"])["source"].first(); w = 1 / src.map(src.value_counts()); w = (w / w.sum()).reindex(top.index).to_numpy()
        o = np.argsort(-top.to_numpy()); v = top.to_numpy()[o]; c = np.cumsum(w[o])
        self.raws = np.maximum.accumulate([v[min(np.searchsorted(c, q), len(v) - 1)] + 1e-6 * i for i, q in enumerate(TAILS)])
        self.trees = fit(d, x); self.oof = raw
    def score(self, x):
        r, t = np.r_[2 * self.raws[0] - self.raws[2], self.raws], np.log([1.0] + TAILS); raw = self.trees.predict(x, raw_score=True)
        beyond = t[-1] + (raw - r[-1]) * (t[-1] - t[-3]) / (r[-1] - r[-3])  # past the rarest value seen, the line goes on
        return 1 - np.exp(np.where(raw > r[-1], np.maximum(beyond, np.log(1e-6)), np.interp(raw, r, t)))

# Testing

def recall(bots, people, rate):
    h = np.sort(people)[::-1]
    return float((bots > h[min(int(rate * len(h)), len(h) - 1)]).mean())

def table(title, d, s, view="full", upto=10**9, quiet=False):
    d = d.reset_index(drop=True); m = (d["view"] == view).to_numpy(); e = d[m]
    top = visits(e, s[m], upto); info = e.groupby(e.session + "/" + e["view"])[["plan", "label"]].first().reindex(top.index); v = top.to_numpy()
    people = v[(info.label == 0).to_numpy()]
    out = {"people": len(people), "false_alarms": float((people >= CAREFUL).mean()), "false_alarms_at_99": float((people >= .99).mean()), "kinds": {}}
    for k in sorted(info.plan[info.label != 0].unique()):
        b = v[(info.plan == k).to_numpy()]
        if len(b) < 10: continue
        out["kinds"][k] = {"n": len(b), "auc": float(roc_auc_score(np.r_[np.ones(len(b)), np.zeros(len(people))], np.r_[b, people])),
                           "flagged": float((b >= CAREFUL).mean()), "flagged_at_99": float((b >= .99).mean()), "at_1pct": recall(b, people, .01)}
    if not quiet:
        print(f"\n{title}\n  {len(people)} people, wrongly flagged {100 * out['false_alarms']:.2f}% (at 0.99 {100 * out['false_alarms_at_99']:.2f}%)")
        for k, r in out["kinds"].items(): print(f"  {k:22s} n={r['n']:5d} auc={r['auc']:.3f} flagged={r['flagged']:.3f} at 0.99={r['flagged_at_99']:.3f} at own 1%={r['at_1pct']:.3f}", flush=True)
    return out

def brief(t): return f"false alarms {100 * t['false_alarms']:5.2f}%  " + " ".join(f"{a}={b['flagged']:.2f}" for a, b in t["kinds"].items())

def export(scorer, path, about):
    trees = []
    for t in scorer.trees.dump_model()["tree_info"]:
        f, th, l, r, d, v = [], [], [], [], [], []
        def walk(n):
            if "leaf_value" in n:
                v.append(float(f"{n['leaf_value']:.6g}")); return -len(v)
            i = len(f); f.append(n["split_feature"]); th.append(float(f"{n['threshold']:.8g}")); l.append(0); r.append(0)
            d.append(int(n["default_left"]) if n["missing_type"] == "NaN" else int(0 <= n["threshold"]))
            l[i] = walk(n["left_child"]); r[i] = walk(n["right_child"]); return i
        walk(t["tree_structure"]); trees.append(dict(f=f, t=th, l=l, r=r, d=d, v=v))
    raws = np.r_[2 * scorer.raws[0] - scorer.raws[2], scorer.raws]
    json.dump({"features": USED, "stages": [{"at": a, "from": b} for a, b, _ in STAGES], "knots": KNOTS.tolist(), "raws": [round(float(k), 6) for k in raws], "tails": [1.0] + TAILS,
               "thresholds": {"notice": 0.99, "careful": CAREFUL}, "about": about, "trees": trees}, open(path, "w"), separators=(",", ":"))

if __name__ == "__main__":
    d, ALL = load(sys.argv[1] if len(sys.argv) > 1 else ".")
    phase2 = d[(d.source == "study") & d.kind.str.startswith("phase2")].reset_index(drop=True)
    d = d[~((d.source == "study") & d.kind.str.startswith("phase2"))].reset_index(drop=True)
    rel = {s: compared(d, s) for s in SHARES}
    pick = d.session.map(lambda s: zlib.crc32(s.encode()) % len(SHARES)).to_numpy()
    X = np.choose(pick[:, None], [rel[s] for s in SHARES])  # what training sees
    keep = (d.label >= 0).to_numpy(); site = {s: (d.source == s).to_numpy() & keep for s in ("shop", "library", "study")}
    res = {"sessions": {f"{a}/{b}": int(c) for (a, b), c in d.groupby(["source", "family"]).session.nunique().items()}}
    print(res["sessions"], "rows", len(d), flush=True)

    print("\n######## a site that was not in training")
    for here, there in (("shop", "library"), ("library", "shop")):
        s = Scorer(d[site[here]], X[site[here]]); t = d[site[there]].reset_index(drop=True); r = res[f"{here}_to_{there}"] = {}
        p = s.score(rel[.1][site[there]])
        r["full"] = table(f"learned on the {here}, tested on the {there}, where 10% of earlier visitors were bots", t, p)
        r["pages"] = table("same, when the log has no images or scripts", t, p, "pages")
        r["bare"] = table("same, when it has no referrers either", t, p, "bare")
        for share in (.02, .3): r[f"share_{share}"] = table("", t, s.score(rel[share][site[there]]), quiet=True); print(f"  if {100 * share:.0f}% of earlier visitors were bots  ", brief(r[f"share_{share}"]))
        for size in (100, 300, 1000): r[f"seen_{size}"] = table("", t, s.score(compared(t, .1, size, seed=size)), quiet=True); print(f"  after meeting only {size} people  ", brief(r[f"seen_{size}"]))
        for k in (5, 8, 12, 20, 35, 60): r[f"after_{k}"] = table("", t, p, upto=k, quiet=True); print(f"  within {k} requests  ", brief(r[f"after_{k}"]), flush=True)
        if there == "shop":
            m = ((d.family == "rented") & (d["view"] == "full")).to_numpy(); v = visits(d[m], s.score(rel[.1][m])); r["rented"] = {"n": len(v), "flagged": float((v >= CAREFUL).mean()), "flagged_at_99": float((v >= .99).mean())}
            print("  rented servers that use a browser name", r["rented"])

        # What simpler methods catch at their own 1%, on the same visits
        tr = d[site[here] & ((d["view"] == "full") & (d["last"] == 1)).to_numpy()]; te = t[(t["view"] == "full") & (t["last"] == 1)]
        med = tr[ALL].median().fillna(0); lr = make_pipeline(StandardScaler(), LogisticRegression(max_iter=500, class_weight="balanced")).fit(tr[ALL].fillna(med), tr.label)
        iso = IsolationForest(n_estimators=200, random_state=1, n_jobs=-1).fit(te[ALL].fillna(med))
        simple = {"requests per minute": te.per_minute, "even timing": -te.gap_cv.fillna(9), "asks for one page again and again": te.top_page_run, "logistic regression": lr.decision_function(te[ALL].fillna(med)), "isolation forest": -iso.score_samples(te[ALL].fillna(med))}
        r["baselines"] = {}; print("  simpler methods at their own 1%")
        for name, v in simple.items():
            v = np.asarray(v, float); pe = v[(te.label == 0).to_numpy()]
            r["baselines"][name] = {k: recall(v[(te.plan == k).to_numpy()], pe, .01) for k in sorted(te.plan[te.label == 1].unique())}
            print(f"    {name:34s} " + " ".join(f"{k}={x:.2f}" for k, x in r["baselines"][name].items()), flush=True)
        # The same trees on raw numbers, to show what the comparison with other visitors is worth
        raw = Scorer(d[site[here]], d.loc[site[here], USED].to_numpy()); r["without_comparison"] = table("", t, raw.score(t[USED].to_numpy()), quiet=True); print("  same trees on raw numbers  ", brief(r["without_comparison"]))

    print("\n######## a habit that was not in training, on a site that was not either (at 0.1% nominal)")
    res["unseen_habit"] = {}
    for plan in sorted(d.plan[d.family == "composed"].unique()):
        res["unseen_habit"][plan] = {}
        for here, there in (("shop", "library"), ("library", "shop")):
            m = site[here] & (d.plan != plan).to_numpy(); s = Scorer(d[m], X[m], 2); m = site[there] & ((d.family == "people") | (d.plan == plan)).to_numpy()
            q = table("", d[m], s.score(rel[.1][m]), quiet=True); res["unseen_habit"][plan][there] = {**q["kinds"][plan], "false_alarms": q["false_alarms"]}
        print(f"  {plan:12s} " + " ".join(f"on the {k} {v['flagged']:.3f} with {100 * v['false_alarms']:.2f}% false alarms" for k, v in res["unseen_habit"][plan].items()), flush=True)

    print("\n######## robot families that were not in training")
    m = keep & d.family.isin(["people", "declared", "composed"]).to_numpy(); t = d[m].reset_index(drop=True); both = Scorer(t, X[m], 5); r = np.r_[2 * both.raws[0] - both.raws[2], both.raws]
    oof = 1 - np.exp(np.interp(both.oof, r, np.log([1.0] + TAILS))); res["unseen_family"] = {s: table(f"robot families, {s}", t[t.source == s], oof[(t.source == s).to_numpy()] + 1e-9) for s in ("shop", "library")}

    print("\n######## the controlled study")
    study = d[site["study"]].reset_index(drop=True); res["study_phase1_without_study"] = table("phase 1, the study was not in training", study, both.score(rel[.1][site["study"]]))
    raw = np.zeros(len(study)); base = m & (d.family != "declared").to_numpy(); sx = X[site["study"]]
    for a, b in GroupKFold(5).split(study, groups=study.group): raw[b] = fit(pd.concat([d[base], study.iloc[a]], ignore_index=True), np.vstack([X[base], sx[a]])).predict(sx[b], raw_score=True)
    res["study_phase1_by_visitor"] = table("phase 1, other visitors of the study were in training (only the order counts here)", study, raw)
    alone = Scorer(t, t[USED].to_numpy()); res["study_phase1_without_comparison"] = table("phase 1, same trees without the comparison", study, alone.score(study[USED].to_numpy()))
    final = Scorer(d[keep], X[keep])
    if FINAL:
        seen = compared(phase2, .1, seen=study)  # the site had met the visitors of phase 1 before
        res["study_phase2_without_study"] = table("PHASE 2, the study was not in training", phase2, both.score(seen))
        res["study_phase2"] = table("PHASE 2, phase 1 was in training", phase2, final.score(seen))

    g = pd.Series(final.trees.feature_importance("gain"), final.trees.feature_name()); g = (g / g.sum()).sort_values(ascending=False); print("\n", g.round(3).to_string()); res["importance"] = g.round(4).to_dict()
    os.makedirs("out", exist_ok=True)
    export(final, "out/model.json", {"trained_on": ["online shop 2019", "university library 2018", "controlled study phase 1"], "visits": int(d[keep].session.nunique())})
    e = d[(d.source == "library") & (d["view"] == "full") & keep]; ref = reference(e, 20, .1)
    q = e[e["at"].between(12, 34) & (e.family == "composed")].sample(60, random_state=3)[USED].to_numpy(); clean = lambda a: [None if np.isnan(v) else float(f"{v:.6g}") for v in a]
    json.dump({"knots": [None if k is None else clean(k) for k in ref], "samples": [{"x": clean(x), "score": round(float(s), 6)} for x, s in zip(q, final.score(np.hstack([q, ranks(q, ref)])))]}, open("out/model-samples.json", "w"))
    json.dump(res, open("out/results.json", "w"), indent=1)
