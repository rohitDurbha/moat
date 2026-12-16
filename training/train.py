"""Trains the model, tests it and writes src/model.json, docs/results.json and test/fixtures/model-samples.json.

Every number in the report comes from visitors, sites, robot families or habits that the tested model had not seen.
Phase 2 of the controlled study is only read when FINAL=1, so nothing could be tuned on it.
"""
import json, os, sys, warnings
import numpy as np, pandas as pd, lightgbm as lgb
from sklearn.ensemble import IsolationForest
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import GroupKFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
F = []  # names of the numbers, filled in when the data is read
warnings.filterwarnings("ignore")

FINAL = os.environ.get("FINAL") == "1"
META = ["source", "session", "group", "label", "kind", "view", "at", "last", "total", "family", "plan"]
PARAMS = dict(objective="binary", learning_rate=0.06, num_leaves=31, min_data_in_leaf=80, feature_fraction=0.6, max_bin=127,
              bagging_fraction=0.8, bagging_freq=1, lambda_l2=5, verbose=-1, num_threads=4, seed=7)
ROUNDS = 280
TAILS = [0.5, 0.2, 0.1, 0.05, 0.02, 0.01, 0.005, 0.002, 0.001, 0.0005, 0.0002]
HEADS = {"simple": ("declared",), "scripted": ("composed", "study")}
MIX = {"people": 1.0, "declared": 0.5, "composed": 0.5, "study": 0.1}

def load(folder="."):
    d = pd.concat([pd.read_csv(f"{folder}/{s}.csv.gz", dtype={"group": str, "session": str}) for s in ("shop", "library", "study")], ignore_index=True)
    composed = d.kind.str.startswith("composed")
    d["family"] = np.where(composed, "composed", np.where(d.source == "study", "study", np.where(d.label == 1, "declared", "people")))
    d["plan"] = np.where(composed, d.kind.str.split(":").str[1], d.kind)
    f = [c for c in d.columns if c not in META]
    d[f] = d[f].astype("float32")
    return d, f

def weights(d):
    """Every session counts once, large robot families are damped, and each kind of visitor gets its share."""
    w = 1 / d.groupby("session")["at"].transform("size")
    fam = d.groupby(["source", "group"])["session"].transform("nunique")
    w = np.where(d.family == "declared", w / np.sqrt(fam), w)
    part = d.source + "/" + d.family + "/" + d.label.astype(str)
    total = pd.Series(w, index=d.index).groupby(part).transform("sum")
    share = d.family.map(MIX) / d.groupby("family")["source"].transform("nunique")
    return (w / total * share * len(d)).to_numpy()

def fit(d):
    return lgb.train(PARAMS, lgb.Dataset(d[F], d.label, weight=weights(d)), ROUNDS)

def visits(d, raw, upto=10**9):
    """The highest value each visit reached, which is what matters when a visitor is judged again and again."""
    m = (d["at"] <= upto).to_numpy()
    return pd.Series(raw[m]).groupby((d.session[m] + "/" + d["view"][m]).to_numpy()).max()

class Scorer:
    """Both heads, each with a table that says how rare a value is among ordinary visits."""
    def __init__(self, train, heads=HEADS, folds=3):
        self.heads = {}
        for name, families in heads.items():
            t = train[(train.family == "people") | train.family.isin(families)].reset_index(drop=True)
            raw = np.zeros(len(t))
            for a, b in GroupKFold(folds).split(t, groups=t.group):
                raw[b] = fit(t.iloc[a]).predict(t.iloc[b][F], raw_score=True)
            people = (t.family == "people").to_numpy()
            p = t[people]; top = visits(p, raw[people]); src = p.groupby(p.session + "/" + p["view"])["source"].first()
            w = 1 / src.map(src.value_counts()); w = (w / w.sum()).reindex(top.index).to_numpy()
            o = np.argsort(-top.to_numpy()); v = top.to_numpy()[o]; c = np.cumsum(w[o])
            knots = np.maximum.accumulate([v[min(np.searchsorted(c, q), len(v) - 1)] + 1e-6 * i for i, q in enumerate(TAILS)])
            self.heads[name] = (fit(t), knots)
    def tail(self, raw, knots):
        r = np.concatenate([[knots[0] - (knots[2] - knots[0])], knots]); t = np.log([1.0] + TAILS)
        return np.exp(np.interp(raw, r, t))
    def score(self, d):
        rare = np.min([self.tail(m.predict(d[F], raw_score=True), k) for m, k in self.heads.values()], axis=0)
        return 1 - np.minimum(1, len(self.heads) * rare)

def recall(bots, people, rate):
    h = np.sort(people)[::-1]
    return float((bots > h[min(int(rate * len(h)), len(h) - 1)]).mean())

def table(title, d, s, view="full", upto=10**9, careful=0.99, quiet=False):
    d = d.reset_index(drop=True); m = (d["view"] == view).to_numpy(); e = d[m]
    top = visits(e, s[m], upto); key = e.session + "/" + e["view"]
    info = e.groupby(key)[["plan", "label"]].first().reindex(top.index); v = top.to_numpy()
    people = v[(info.label == 0).to_numpy()]
    out = {"people": len(people), "false_alarms": float((people >= careful).mean()), "kinds": {}}
    if not quiet: print(f"\n{title}\n  people {len(people)}, wrongly flagged at {careful} = {100 * out['false_alarms']:.2f}%")
    for k in sorted(info.plan[info.label != 0].unique()):
        b = v[(info.plan == k).to_numpy()]
        if len(b) < 10: continue
        r = {"n": len(b), "auc": float(roc_auc_score(np.r_[np.ones(len(b)), np.zeros(len(people))], np.r_[b, people])),
             "flagged": float((b >= careful).mean()), "at_1pct": recall(b, people, .01), "at_0_1pct": recall(b, people, .001)}
        out["kinds"][k] = r
        if not quiet: print(f"  {k:22s} n={r['n']:5d} auc={r['auc']:.3f} flagged={r['flagged']:.3f} at own 1%={r['at_1pct']:.3f} at own 0.1%={r['at_0_1pct']:.3f}", flush=True)
    return out

def export(scorer, path, about):
    heads = []
    for name, (m, knots) in scorer.heads.items():
        trees = []
        for t in m.dump_model()["tree_info"]:
            f, th, l, r, d, v = [], [], [], [], [], []
            def walk(n):
                if "leaf_value" in n:
                    v.append(float(f"{n['leaf_value']:.6g}")); return -len(v)
                i = len(f); f.append(n["split_feature"]); th.append(float(f"{n['threshold']:.8g}")); l.append(0); r.append(0)
                d.append(int(n["default_left"]) if n["missing_type"] == "NaN" else int(0 <= n["threshold"]))
                l[i] = walk(n["left_child"]); r[i] = walk(n["right_child"]); return i
            walk(t["tree_structure"]); trees.append(dict(f=f, t=th, l=l, r=r, d=d, v=v))
        heads.append({"name": name, "raws": [round(float(knots[0] - (knots[2] - knots[0])), 5)] + [round(float(k), 5) for k in knots], "tails": [1.0] + TAILS, "trees": trees})
    json.dump({"features": F, "heads": heads, "thresholds": {"careful": 0.99, "strict": 0.999}, "about": about}, open(path, "w"), separators=(",", ":"))

if __name__ == "__main__":
    d, F = load(sys.argv[1] if len(sys.argv) > 1 else ".")
    phase2 = d[(d.source == "study") & d.kind.str.startswith("phase2")]; d = d.drop(phase2.index)
    rented = d[d.label < 0]; d = d[d.label >= 0]
    shop, lib, study = (d[d.source == s].reset_index(drop=True) for s in ("shop", "library", "study"))
    sites = {"shop": shop, "library": lib}; res = {"sessions": d.groupby(["source", "family"]).session.nunique().rename_axis(["s", "f"]).reset_index().pipe(lambda x: {f"{a}/{b}": int(c) for a, b, c in x.to_numpy()})}
    print(res["sessions"], "rows", len(d))

    print("\n######## a site that was not in training")
    for here, there in (("shop", "library"), ("library", "shop")):
        s = Scorer(sites[here]); t = sites[there]; p = s.score(t); r = res[f"{here}_to_{there}"] = {}
        r["full"] = table(f"learned on the {here}, tested on the {there}", t, p)
        r["pages"] = table("same, when the log has no images or scripts", t, p, "pages")
        r["bare"] = table("same, when it has no referrers either", t, p, "bare")
        for k in (5, 8, 12, 20, 35):
            e = table("", t, p, upto=k, quiet=True); r[f"after_{k}"] = e
            print(f"  after {k:3d} requests, at own 1%: " + " ".join(f"{a}={b['at_1pct']:.2f}" for a, b in e["kinds"].items()) + f" false alarms {100 * e['false_alarms']:.2f}%")
        if there == "shop":
            q = s.score(rented); m = (rented["view"] == "full").to_numpy(); v = visits(rented[m], q[m]); r["rented_flagged"] = float((v >= .99).mean()); r["rented"] = len(v)
            print(f"  rented servers that use a browser name, {len(v)} visits, flagged {100 * r['rented_flagged']:.1f}%")

        # What simpler methods catch, on the same visits
        tr = sites[here]; tr = tr[(tr["view"] == "full") & (tr["last"] == 1)]; te = t[(t["view"] == "full") & (t["last"] == 1)]
        med = tr[F].median(); lr = make_pipeline(StandardScaler(), LogisticRegression(max_iter=500, class_weight="balanced")).fit(tr[F].fillna(med), tr.label)
        iso = IsolationForest(n_estimators=200, random_state=1, n_jobs=-1).fit(tr[F].fillna(med))
        simple = {"requests per minute": te.per_minute, "requests in total": te.requests, "even timing": -te.gap_cv.fillna(9), "no images loaded": -te.extras_per_page, "no referrer": te.no_referrer,
                  "logistic regression": lr.decision_function(te[F].fillna(med)), "isolation forest": -iso.score_samples(te[F].fillna(med))}
        r["baselines"] = {}
        print("  simpler methods at their own 1%")
        for name, v in simple.items():
            v = np.asarray(v, float); pe = v[(te.label == 0).to_numpy()]
            r["baselines"][name] = {k: recall(v[(te.plan == k).to_numpy()], pe, .01) for k in sorted(te.plan[te.label == 1].unique())}
            print(f"    {name:22s} " + " ".join(f"{k}={x:.2f}" for k, x in r["baselines"][name].items()), flush=True)

    print("\n######## a habit that was not in training, and a site that was not either")
    res["unseen_habit"] = {}
    for plan in sorted(shop.plan[shop.family == "composed"].unique()):
        row = {}
        for here, there in (("shop", "library"), ("library", "shop")):
            tr = sites[here]; m = fit(tr[((tr.family == "people") | (tr.family == "composed")) & (tr.plan != plan)].reset_index(drop=True))
            te = sites[there]; te = te[(te.family == "people") | (te.plan == plan)].reset_index(drop=True)
            row[there] = table("", te, m.predict(te[F], raw_score=True), quiet=True)["kinds"][plan]["at_1pct"]
        res["unseen_habit"][plan] = row; print(f"  {plan:12s} " + " ".join(f"on the {k} {v:.3f}" for k, v in row.items()), flush=True)

    print("\n######## robot families that were not in training")
    t = d[d.family.isin(["people", "declared"])].reset_index(drop=True); raw = np.zeros(len(t))
    for a, b in GroupKFold(5).split(t, groups=t.group): raw[b] = fit(t.iloc[a]).predict(t.iloc[b][F], raw_score=True)
    res["unseen_family"] = {s: table(f"robot families, {s}", t[t.source == s], raw[(t.source == s).to_numpy()], careful=99)["kinds"]["declared"] for s in sites}

    print("\n######## the controlled study")
    zero = Scorer(d[d.source != "study"])
    res["study_phase1_without_study"] = table("phase 1, the study was not in training", study, zero.score(study))
    raw = np.zeros(len(study)); base = d[(d.source != "study") & d.family.isin(["people", "composed"])]
    for a, b in GroupKFold(5).split(study, groups=study.group): raw[b] = fit(pd.concat([base, study.iloc[a]], ignore_index=True)).predict(study.iloc[b][F], raw_score=True)
    res["study_phase1_by_visitor"] = table("phase 1, other visitors of the study were in training", study, raw, careful=99)
    final = Scorer(d)
    if FINAL:
        phase2 = phase2.reset_index(drop=True)
        res["study_phase2_without_study"] = table("PHASE 2, the study was not in training", phase2, zero.score(phase2))
        res["study_phase2"] = table("PHASE 2, phase 1 was in training", phase2, final.score(phase2))

    g = pd.DataFrame({n: pd.Series(m.feature_importance("gain"), F) for n, (m, _) in final.heads.items()}); g = g / g.sum()
    print("\n", g.sort_values("scripted", ascending=False).round(3).head(20).to_string()); res["importance"] = g.round(4).to_dict()
    os.makedirs("out", exist_ok=True)
    export(final, "out/model.json", {"trained_on": ["online shop 2019", "university library 2018", "controlled study phase 1"], "visits": int(d.session.nunique())})
    pick = d[(d.family == "composed") | (d.source == "study")].sample(60, random_state=3)
    json.dump([{"x": [None if np.isnan(v) else round(float(v), 5) for v in x], "score": round(float(s), 5)} for x, s in zip(pick[F].to_numpy(), final.score(pick))], open("out/model-samples.json", "w"))
    json.dump(res, open("out/results.json", "w"), indent=1)
