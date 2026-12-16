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
    sets = {
        "declared robots only": (both[both.family != "composed"], F),
        "declared and composed": (both, F),
        "declared and composed, no page extras or referrers": (both, [c for c in F if c not in ("image_share", "code_share", "extras_per_page", "page_share", "call_share", "burst_max", "visit_ratio", "no_referrer", "follows_links", "unchanged_share")]),
    }
    for name, (train, cols) in sets.items():
        print("\n\n########", name, len(cols))
        a = fit(train[train.source == "shop"], cols); b = fit(train[train.source == "library"], cols); m = fit(train, cols)
        table("learned on the shop, tested on the library", lib, a.predict(lib[cols]))
        table("learned on the library, tested on the shop", shop, b.predict(shop[cols]))
        table("learned on both, tested on the study", study, m.predict(study[cols]))
        table("learned on both, tested on the study after 20 requests", study, m.predict(study[cols]), ("at", 20))
    print("\n\n######## habits left out of training, tested on the other site")
    p = np.full(len(lib), np.nan); plans = sorted(x for x in both.group.unique() if x.startswith("plan:"))
    for g in plans:
        a = fit(shop[shop.group != g], F); q = a.predict(lib[F]); i = (lib.group == g).to_numpy() | (lib.label == 0).to_numpy()
        table(f"never shown {g}", lib[i], q[i])
    print("\n######## learned from phase 1 of the study as well, five parts by visitor")
    q = np.zeros(len(study))
    for tr, te in GroupKFold(5).split(study, groups=study.group):
        q[te] = fit(pd.concat([both, study.iloc[tr]]), F).predict(study.iloc[te][F])
    table("study phase 1, visitors not seen", study, q); table("same, after 20 requests", study, q, ("at", 20))
