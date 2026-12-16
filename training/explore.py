"""Development runs. Compares training mixes and feature groups on robots, habits and sites the model has not seen.

Phase 2 of the controlled study is never printed here. It is kept for the final report.
"""
import sys, warnings
import numpy as np, pandas as pd, lightgbm as lgb
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import GroupKFold
warnings.filterwarnings("ignore")
META = ["source", "session", "group", "label", "kind", "at", "last", "total"]

def load(folder="."):
    d = pd.concat([pd.read_csv(f"{folder}/{s}.csv.gz") for s in ("shop", "library", "study")], ignore_index=True)
    d["family"] = np.where(d.kind.str.startswith("composed"), "composed", np.where(d.source == "study", "study", np.where(d.label == 1, "declared", "people")))
    return d, [c for c in d.columns if c not in META + ["family"]]

def weights(d, mix):
    """Every session counts once, large robot families are damped, and each kind of visitor gets its share."""
    w = 1 / d.groupby("session")["at"].transform("size")
    fam = d.groupby(["source", "group"])["session"].transform("nunique")
    w = np.where((d.label == 1) & (d.family == "declared"), w / np.sqrt(fam), w)
    part = d.source + "/" + d.family + "/" + d.label.astype(str)
    total = pd.Series(w, index=d.index).groupby(part).transform("sum")
    share = d.family.map(mix) / d.groupby("family")["source"].transform("nunique")
    return (w / total * share * len(d)).to_numpy()

MIX = {"people": 1.0, "declared": 0.5, "composed": 0.5, "study": 0.05}
PARAMS = dict(objective="binary", learning_rate=0.06, num_leaves=24, min_data_in_leaf=60, feature_fraction=0.6,
              bagging_fraction=0.8, bagging_freq=1, lambda_l2=5, verbose=-1, num_threads=4, seed=7)

def fit(d, cols, rounds=260, mix=MIX, **kw):
    return lgb.train({**PARAMS, **kw}, lgb.Dataset(d[cols], d.label, weight=weights(d, mix)), rounds)

def recall(p, bots, people, rate):
    h = np.sort(p[people])[::-1]
    return float((p[bots] > h[min(int(rate * len(h)), len(h) - 1)]).mean())

def table(title, d, p, when=("last", 1)):
    """Each kind of bot against the people on the same site."""
    m = (d[when[0]] == when[1]).to_numpy(); y = d.label.to_numpy(); people = m & (y == 0)
    kinds = d.kind.str.replace(r":(browser|cached|light)$", "", regex=True).to_numpy()
    print(f"\n{title}  (people {people.sum()})")
    for k in sorted(set(kinds[m & (y == 1)])):
        b = m & (kinds == k)
        if b.sum() < 10: continue
        z = b | people
        print(f"  {k:24s} n={b.sum():5d} auc={roc_auc_score(y[z], p[z]):.3f} caught at 1%={recall(p, b, people, .01):.3f} at 0.1%={recall(p, b, people, .001):.3f}", flush=True)

if __name__ == "__main__":
    d, F = load(sys.argv[1] if len(sys.argv) > 1 else ".")
    known = d[(d.label >= 0) & ~((d.source == "study") & d.kind.str.startswith("phase2"))]
    shop, lib, study = (known[known.source == s] for s in ("shop", "library", "study"))
    both = known[known.source != "study"]
    print("\n== what separates people from scripted browsers in the study (median)")
    e = study[study["last"] == 1]; med = e.groupby("kind")[F].median().T; med["people elsewhere"] = both[(both["last"] == 1) & (both.label == 0)][F].median(); print(med.round(2).to_string())
    sizes = {"24 leaves, 260 trees": {}, "48 leaves, 400 trees": dict(num_leaves=48, rounds=400), "more weight on declared": dict(mix={**MIX, "declared": 1.0})}
    for name, kw in sizes.items():
        print("\n\n########", name)
        a = fit(shop, F, **kw); b = fit(lib, F, **kw); m = fit(both, F, **kw)
        table("learned on the shop, tested on the library", lib, a.predict(lib[F]))
        table("learned on the library, tested on the shop", shop, b.predict(shop[F]))
        table("same, after 20 requests", shop, b.predict(shop[F]), ("at", 20))
        table("learned on both, tested on the study", study, m.predict(study[F]))
        table("learned on both, tested on the study after 20 requests", study, m.predict(study[F]), ("at", 20))
    print("\n######## two models, one for simple clients and one for scripted browsers, the higher rank counts")
    def pair(train, test):
        out = []
        for f in ("declared", "composed"):
            t = train[(train.family == f) | (train.label == 0)]; q = fit(t, F)
            ref = np.sort(q.predict(train[(train.label == 0)][F])); out.append(np.searchsorted(ref, q.predict(test[F])) / len(ref) + 1e-3 * q.predict(test[F]))
        return np.max(out, 0)
    table("learned on the shop, tested on the library", lib, pair(shop, lib)); table("learned on the library, tested on the shop", shop, pair(lib, shop)); table("learned on both, tested on the study", study, pair(both, study))
    print("\n######## learned from phase 1 of the study as well, five parts by visitor")
    q = np.zeros(len(study))
    for tr, te in GroupKFold(5).split(study, groups=study.group):
        q[te] = fit(pd.concat([both, study.iloc[tr]]), F).predict(study.iloc[te][F])
    table("study phase 1, visitors not seen", study, q); table("same, after 20 requests", study, q, ("at", 20))
    m = fit(both, F); g = pd.Series(m.feature_importance("gain"), F).sort_values(ascending=False); print("\n", (g / g.sum()).round(3).head(24).to_string())
