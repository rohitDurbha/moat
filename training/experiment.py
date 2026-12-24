"""Measures how much of a result is seed noise, and tests whether an ensemble of seeds catches more bots at the same
false alarm rate.

The published numbers in docs/evaluation.md come from one LightGBM seed and carry no interval. This script trains the
shipped recipe with many seeds on one site, tests on the other site, and reports for every seed the share of ordinary
visits wrongly flagged and the share of each kind of bot recognized at the strict limit (0.999, nominally 0.1% of
ordinary visits) and at the notice limit (0.99, nominally 1%). The limits are set on the training site only, so the
false alarm rate on the test site is a realised rate and not a chosen one.

Hypothesis E1. Averaging the raw scores of five seeds (bagging and feature sampling differ) recognizes more of the
composed bots at the strict limit than one seed. The decision rule was fixed before the run.
  * Primary metric. The mean over composed habits of the share recognized at 0.999, in each direction.
  * Success. The mean over disjoint ensembles beats the mean over single seeds by more than two standard deviations of
    the single seeds, in both directions, and the realised false alarm rate rises by no more than 0.2 points.
Only the shop and the library are used. The controlled study is left alone, because its second phase is already burned.

usage: python training/experiment.py [folder with shop.csv.gz library.csv.gz study.csv.gz]
"""
import json, os, sys, time, zlib
import numpy as np, pandas as pd, lightgbm as lgb
from sklearn.metrics import average_precision_score
from sklearn.model_selection import GroupKFold

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from train import load, compared, weights, visits, USED, PARAMS, ROUNDS, TAILS, CAREFUL, SHARES  # noqa: E402

SEEDS = int(os.environ.get("SEEDS", 15))
GROUP = int(os.environ.get("GROUP", 5))  # seeds per ensemble
BOOT = 1000


def fit(d, x, seed):
    p = dict(PARAMS, seed=seed, bagging_seed=seed, feature_fraction_seed=seed, data_random_seed=seed)
    return lgb.train(p, lgb.Dataset(x, d.label, weight=weights(d)), ROUNDS)


def tails(d, oof):
    """The same table as Scorer in train.py, built from out-of-fold raw scores of ordinary visits on the training site."""
    people = (d.family == "people").to_numpy(); p = d[people]; top = visits(p, oof[people])
    src = p.groupby(p.session + "/" + p["view"])["source"].first(); w = 1 / src.map(src.value_counts()); w = (w / w.sum()).reindex(top.index).to_numpy()
    o = np.argsort(-top.to_numpy()); v = top.to_numpy()[o]; c = np.cumsum(w[o])
    return np.maximum.accumulate([v[min(np.searchsorted(c, q), len(v) - 1)] + 1e-6 * i for i, q in enumerate(TAILS)])


def score(raws, raw):
    r, t = np.r_[2 * raws[0] - raws[2], raws], np.log([1.0] + TAILS)
    beyond = t[-1] + (raw - r[-1]) * (t[-1] - t[-3]) / (r[-1] - r[-3])
    return 1 - np.exp(np.where(raw > r[-1], np.maximum(beyond, np.log(1e-6)), np.interp(raw, r, t)))


def per_visit(t, s):
    """Highest score of each full-view visit, with its kind."""
    m = (t["view"] == "full").to_numpy(); e = t[m]
    top = visits(e, s[m]); info = e.groupby(e.session + "/" + e["view"])[["plan", "label", "family"]].first().reindex(top.index)
    return top.to_numpy(), info


def measure(v, info):
    people = v[(info.label == 0).to_numpy()]
    out = {"false_alarms": float((people >= CAREFUL).mean()), "false_alarms_at_99": float((people >= .99).mean()), "kinds": {}}
    for k in sorted(info.plan[info.family == "composed"].unique()):
        b = v[(info.plan == k).to_numpy()]
        out["kinds"][k] = {"flagged": float((b >= CAREFUL).mean()), "flagged_at_99": float((b >= .99).mean()),
                           "ap": float(average_precision_score(np.r_[np.ones(len(b)), np.zeros(len(people))], np.r_[b, people]))}
    out["macro"] = float(np.mean([r["flagged"] for r in out["kinds"].values()]))
    out["macro_at_99"] = float(np.mean([r["flagged_at_99"] for r in out["kinds"].values()]))
    return out


def boot_diff(va, vb, info, rng):
    """Paired bootstrap over visits of macro recall at 0.999 and of false alarms, model a minus model b."""
    lab = info.label.to_numpy(); fam = info.family.to_numpy(); plan = info.plan.to_numpy()
    groups = [np.flatnonzero(lab == 0)] + [np.flatnonzero((fam == "composed") & (plan == k)) for k in sorted(set(plan[fam == "composed"]))]
    dm, df = [], []
    for _ in range(BOOT):
        idx = [rng.choice(g, len(g)) for g in groups]
        fa = (va[idx[0]] >= CAREFUL).mean() - (vb[idx[0]] >= CAREFUL).mean()
        mr = np.mean([(va[i] >= CAREFUL).mean() - (vb[i] >= CAREFUL).mean() for i in idx[1:]])
        dm.append(mr); df.append(fa)
    q = lambda a: [float(np.quantile(a, .025)), float(np.quantile(a, .975))]
    return {"macro_diff_ci95": q(dm), "false_alarm_diff_ci95": q(df)}


def summary(runs):
    m = np.array([r["macro"] for r in runs]); f = np.array([r["false_alarms"] for r in runs])
    kinds = {k: [r["kinds"][k]["flagged"] for r in runs] for k in runs[0]["kinds"]}
    return {"n": len(runs), "macro_mean": float(m.mean()), "macro_sd": float(m.std(ddof=1)) if len(m) > 1 else 0.0,
            "false_alarms_mean": float(f.mean()), "false_alarms_sd": float(f.std(ddof=1)) if len(f) > 1 else 0.0,
            "kinds": {k: {"mean": float(np.mean(v)), "sd": float(np.std(v, ddof=1)) if len(v) > 1 else 0.0, "min": float(np.min(v)), "max": float(np.max(v))} for k, v in kinds.items()}}


if __name__ == "__main__":
    t0 = time.time()
    d, _ = load(sys.argv[1] if len(sys.argv) > 1 else ".")
    d = d[d.source.isin(["shop", "library"])].reset_index(drop=True)
    # As in train.py, training sees comparison groups with 2%, 10% and 30% bots, and testing uses 10%.
    rels = {s: compared(d, s) for s in SHARES}; rel = rels[.1]
    pick = d.session.map(lambda s: zlib.crc32(s.encode()) % len(SHARES)).to_numpy()
    X = np.choose(pick[:, None], [rels[s] for s in SHARES])
    keep = (d.label >= 0).to_numpy(); site = {s: (d.source == s).to_numpy() & keep for s in ("shop", "library")}
    res = {"seeds": SEEDS, "group": GROUP, "rounds": ROUNDS, "directions": {}}
    rng = np.random.default_rng(20261224)
    for here, there in (("shop", "library"), ("library", "shop")):
        tr = d[site[here]].reset_index(drop=True); xtr = X[site[here]]
        te = d[site[there]].reset_index(drop=True); xte = rel[site[there]]
        folds = list(GroupKFold(3).split(tr, groups=tr.group))
        oof, raw = [], []
        for s in range(SEEDS):
            seed = 1000 + s; o = np.zeros(len(tr))
            for a, b in folds: o[b] = fit(tr.iloc[a], xtr[a], seed).predict(xtr[b], raw_score=True)
            oof.append(o); raw.append(fit(tr, xtr, seed).predict(xte, raw_score=True))
            print(f"{here} to {there}, seed {seed} done after {time.time() - t0:.0f}s", flush=True)
        single, single_v = [], []
        for o, r in zip(oof, raw):
            v, info = per_visit(te, score(tails(tr, o), r)); single.append(measure(v, info)); single_v.append(v)
        ens, ens_v = [], []
        for g in range(SEEDS // GROUP):
            sl = slice(g * GROUP, (g + 1) * GROUP)
            o = np.mean(oof[sl], axis=0); r = np.mean(raw[sl], axis=0)
            v, info = per_visit(te, score(tails(tr, o), r)); ens.append(measure(v, info)); ens_v.append(v)
        people = int((info.label == 0).sum())
        out = {"people": people, "expected_false_alarms_at_0.1pct": people * 0.001, "kinds_n": {k: int((info.plan == k).sum()) for k in single[0]["kinds"]},
               "single": summary(single), "ensemble": summary(ens), "single_runs": single, "ensemble_runs": ens,
               "paired": [boot_diff(ens_v[g], single_v[g * GROUP], info, rng) for g in range(len(ens_v))]}
        s, e = out["single"], out["ensemble"]
        out["decision"] = {"gain": e["macro_mean"] - s["macro_mean"], "two_sd": 2 * s["macro_sd"], "false_alarm_rise": e["false_alarms_mean"] - s["false_alarms_mean"],
                           "passes": bool(e["macro_mean"] - s["macro_mean"] > 2 * s["macro_sd"] and e["false_alarms_mean"] - s["false_alarms_mean"] <= 0.002)}
        res["directions"][f"{here}_to_{there}"] = out
        print(f"\nlearned on the {here}, tested on the {there}: {people} people, {SEEDS} single seeds and {len(ens)} ensembles of {GROUP}")
        print(f"  single   macro {s['macro_mean']:.4f} sd {s['macro_sd']:.4f}  false alarms {100 * s['false_alarms_mean']:.3f}% sd {100 * s['false_alarms_sd']:.3f}")
        print(f"  ensemble macro {e['macro_mean']:.4f} sd {e['macro_sd']:.4f}  false alarms {100 * e['false_alarms_mean']:.3f}% sd {100 * e['false_alarms_sd']:.3f}")
        for k in s["kinds"]:
            print(f"    {k:12s} n={out['kinds_n'][k]:5d} single {s['kinds'][k]['mean']:.3f} sd {s['kinds'][k]['sd']:.3f} range {s['kinds'][k]['min']:.3f}-{s['kinds'][k]['max']:.3f}  ensemble {e['kinds'][k]['mean']:.3f} sd {e['kinds'][k]['sd']:.3f}")
        print("  paired bootstrap, ensemble minus its first seed", out["paired"])
        print("  decision", out["decision"], flush=True)
    res["minutes"] = round((time.time() - t0) / 60, 1)
    os.makedirs("out", exist_ok=True); json.dump(res, open("out/experiment.json", "w"), indent=1)
    print("\nRESULT " + json.dumps({k: v["decision"] | {"single_sd": v["single"]["macro_sd"]} for k, v in res["directions"].items()}))
