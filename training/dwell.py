"""Experiment E5. Does it help the model to know whether a visitor pauses longer on the pages where other visitors of the
same site pause longer?

training/dwell.mjs learns, without labels, the usual pause after every address of a site, and gives each visitor two
numbers. dwell_corr is the correlation between the visitor's own log pauses and the usual log pauses of those pages.
dwell_slope is the least squares slope of one on the other. People read, so their pauses should follow the page.
compose.mjs draws the waits of its link-following bots without looking at the page, so a gain on them is partly built
in and counts as an upper bound. The real scripted browsers of study phase 1 are reported beside it as development data.

Variants. base is the shipped list of numbers. corr adds dwell_corr. both adds dwell_corr and dwell_slope. Every number
also gets its rank among the site's visitors through compared(), as the shipped model does.

Decision rule, fixed before the run.
  * Primary metric. Macro recall over the composed habits at a limit that flags exactly 0.1% of the test site's
    ordinary visits (the oracle limit of E3), per visit, full view.
  * "both" passes if, in both directions, its macro recall at 0.1% beats base by more than two base seed sds and the
    paired bootstrap 95% interval of the seed-mean difference excludes zero, imitate recall at 1% rises by at least
    0.05, and the realised false alarm rate at the shipped 0.999 limit rises by no more than 0.2 points.
  * Study phase 1 is reported and not part of the rule, but a ROC-AUC drop of more than 0.02 there blocks shipping.
Phase 2 of the study is never read here.

usage: python training/dwell.py [folder with shop.csv.gz library.csv.gz study.csv.gz and their .dwell.csv.gz files]
"""
import json, os, sys, time, zlib
import numpy as np, pandas as pd, lightgbm as lgb
from sklearn.metrics import average_precision_score, roc_auc_score
from sklearn.model_selection import GroupKFold

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import train  # noqa: E402
from train import load, compared, weights, visits, PARAMS, ROUNDS, CAREFUL, SHARES  # noqa: E402
from experiment import tails, score, per_visit  # noqa: E402

SEEDS = int(os.environ.get("SEEDS", 5))
BOOT = int(os.environ.get("BOOT", 500))
BASE = list(train.USED)
VARIANTS = {"base": BASE, "corr": BASE + ["dwell_corr"], "both": BASE + ["dwell_corr", "dwell_slope"]}
FPRS = (0.001, 0.01)


def with_dwell(folder, d):
    parts = []
    for s in ("shop", "library", "study"):
        w = pd.read_csv(f"{folder}/{s}.dwell.csv.gz", dtype={"session": str}); w["source"] = s; parts.append(w)
    w = pd.concat(parts, ignore_index=True)
    n = len(d); d = d.merge(w, on=["source", "session", "view", "at"], how="left", validate="many_to_one")
    assert len(d) == n
    d[["dwell_corr", "dwell_slope"]] = d[["dwell_corr", "dwell_slope"]].astype("float32")
    return d


def features(d, used, share=None, seen=None):
    """The numbers and their site ranks for one list of numbers. Training mixes the three bot shares as train.py does."""
    train.USED = used
    if share is not None: return compared(d, share, seen=seen)
    rels = {s: compared(d, s) for s in SHARES}
    pick = d.session.map(lambda s: zlib.crc32(s.encode()) % len(SHARES)).to_numpy()
    return np.choose(pick[:, None], [rels[s] for s in SHARES])


def fit(d, x, seed):
    p = dict(PARAMS, seed=seed, bagging_seed=seed, feature_fraction_seed=seed, data_random_seed=seed)
    return lgb.train(p, lgb.Dataset(x, d.label, weight=weights(d)), ROUNDS)


def raw_visits(t, raw):
    m = (t["view"] == "full").to_numpy(); e = t[m]
    top = visits(e, raw[m]); info = e.groupby(e.session + "/" + e["view"])[["plan", "label", "family"]].first().reindex(top.index)
    return top.to_numpy(), info


def at_fpr(v, groups, fpr):
    """Recall of each habit at the limit that flags exactly `fpr` of ordinary visits. groups[0] are the people."""
    people = v[groups[0]]; lim = np.quantile(people, 1 - fpr, method="higher")
    return [float((v[g] > lim).mean()) for g in groups[1:]], float((people > lim).mean())


def groups_of(info):
    plan, fam, lab = info.plan.to_numpy(), info.family.to_numpy(), info.label.to_numpy()
    kinds = sorted(set(plan[fam == "composed"]))
    return kinds, [np.flatnonzero(lab == 0)] + [np.flatnonzero((fam == "composed") & (plan == k)) for k in kinds]


def measure(v_raw, v_score, info):
    kinds, g = groups_of(info)
    out = {"realised_false_alarms": float((v_score[g[0]] >= CAREFUL).mean())}
    for fpr in FPRS:
        rec, real = at_fpr(v_raw, g, fpr)
        out[f"fpr_{fpr}"] = {"macro": float(np.mean(rec)), "realised": real, "kinds": dict(zip(kinds, rec))}
    people = v_raw[g[0]]
    out["ap"] = {k: float(average_precision_score(np.r_[np.ones(len(b)), np.zeros(len(people))], np.r_[v_raw[b], people])) for k, b in zip(kinds, g[1:])}
    return out


def boot(va_list, vb_list, info, rng, fpr=0.001):
    """Paired bootstrap over visits of the seed-mean difference in macro recall at the oracle limit, a minus b."""
    _, g = groups_of(info); diffs = []

    def macro(v, idx):
        lim = np.quantile(v[idx[0]], 1 - fpr, method="higher")
        return np.mean([(v[i] > lim).mean() for i in idx[1:]])

    for _ in range(BOOT):
        idx = [rng.choice(x, len(x)) for x in g]
        diffs.append(np.mean([macro(a, idx) - macro(b, idx) for a, b in zip(va_list, vb_list)]))
    return [float(np.quantile(diffs, .025)), float(np.quantile(diffs, .975))]


def summarise(runs):
    pick = lambda f: np.array([f(r) for r in runs])
    out = {}
    for key, f in (("macro_0.1pct", lambda r: r["fpr_0.001"]["macro"]), ("macro_1pct", lambda r: r["fpr_0.01"]["macro"]),
                   ("imitate_1pct", lambda r: r["fpr_0.01"]["kinds"]["imitate"]), ("imitate_0.1pct", lambda r: r["fpr_0.001"]["kinds"]["imitate"]),
                   ("wander_0.1pct", lambda r: r["fpr_0.001"]["kinds"]["wander"]), ("wander_1pct", lambda r: r["fpr_0.01"]["kinds"]["wander"]),
                   ("realised_false_alarms", lambda r: r["realised_false_alarms"])):
        a = pick(f); out[key] = {"mean": float(a.mean()), "sd": float(a.std(ddof=1)) if len(a) > 1 else 0.0}
    out["kinds_0.1pct"] = {k: float(np.mean([r["fpr_0.001"]["kinds"][k] for r in runs])) for k in runs[0]["fpr_0.001"]["kinds"]}
    out["kinds_1pct"] = {k: float(np.mean([r["fpr_0.01"]["kinds"][k] for r in runs])) for k in runs[0]["fpr_0.01"]["kinds"]}
    return out


if __name__ == "__main__":
    t0 = time.time(); folder = sys.argv[1] if len(sys.argv) > 1 else "."
    d, _ = load(folder); d = with_dwell(folder, d)
    d = d[~((d.source == "study") & d.kind.str.startswith("phase2"))].reset_index(drop=True)  # never read here
    keep = (d.label >= 0).to_numpy(); site = {s: (d.source == s).to_numpy() & keep for s in ("shop", "library", "study")}
    # How often the numbers exist at all, per kind of visitor, last row of each full view.
    last = d[(d["last"] == 1) & (d["view"] == "full") & keep]
    coverage = last.groupby(["source", "plan"])[["dwell_corr", "dwell_slope"]].agg(lambda c: [round(float(c.notna().mean()), 3), round(float(c.median()), 3) if c.notna().any() else None])
    print("share known and median, last full row\n", coverage.to_string(), flush=True)
    res = {"seeds": SEEDS, "boot": BOOT, "rounds": ROUNDS, "variants": {k: v[len(BASE):] for k, v in VARIANTS.items()},
           "coverage": {f"{s}/{p}": {"corr": r.dwell_corr, "slope": r.dwell_slope} for (s, p), r in coverage.iterrows()}, "directions": {}}
    rng = np.random.default_rng(20261231)
    # Ranks are computed per number, so the columns of the smaller variants are a selection of the largest one.
    full = VARIANTS["both"]; cols = {k: [full.index(c) for c in u] + [len(full) + full.index(c) for c in u] for k, u in VARIANTS.items()}
    XB, RB = features(d, full), features(d, full, .1)
    for here, there in (("shop", "library"), ("library", "shop")):
        tr = d[site[here]].reset_index(drop=True); te = d[site[there]].reset_index(drop=True)
        folds = list(GroupKFold(3).split(tr, groups=tr.group))
        runs, raws, info = {}, {}, None
        for name in VARIANTS:
            xtr, xte = XB[site[here]][:, cols[name]], RB[site[there]][:, cols[name]]; runs[name], raws[name] = [], []
            for s in range(SEEDS):
                seed = 1000 + s; o = np.zeros(len(tr))
                for a, b in folds: o[b] = fit(tr.iloc[a], xtr[a], seed).predict(xtr[b], raw_score=True)
                r = fit(tr, xtr, seed).predict(xte, raw_score=True)
                vr, info = raw_visits(te, r); vs, _ = per_visit(te, score(tails(tr, o), r))
                runs[name].append(measure(vr, vs, info)); raws[name].append(vr)
                print(f"{here} to {there}, {name}, seed {seed} done after {time.time() - t0:.0f}s, macro at 0.1% {runs[name][-1]['fpr_0.001']['macro']:.4f}", flush=True)
        out = {"people": int((info.label == 0).sum()), "kinds_n": {k: int((info.plan == k).sum()) for k in runs["base"][0]["fpr_0.001"]["kinds"]},
               "summary": {k: summarise(v) for k, v in runs.items()}, "runs": runs,
               "paired_ci95_vs_base": {k: boot(raws[k], raws["base"], info, rng) for k in ("corr", "both")}}
        b, c = out["summary"]["base"], out["summary"]["both"]
        out["decision"] = {"gain_0.1pct": c["macro_0.1pct"]["mean"] - b["macro_0.1pct"]["mean"], "two_sd": 2 * b["macro_0.1pct"]["sd"],
                           "ci95": out["paired_ci95_vs_base"]["both"], "imitate_gain_1pct": c["imitate_1pct"]["mean"] - b["imitate_1pct"]["mean"],
                           "false_alarm_rise": c["realised_false_alarms"]["mean"] - b["realised_false_alarms"]["mean"]}
        dd = out["decision"]
        dd["passes"] = bool(dd["gain_0.1pct"] > dd["two_sd"] and dd["ci95"][0] > 0 and dd["imitate_gain_1pct"] >= 0.05 and dd["false_alarm_rise"] <= 0.002)
        res["directions"][f"{here}_to_{there}"] = out
        print(f"\nlearned on the {here}, tested on the {there}: {out['people']} people")
        for k, sm in out["summary"].items():
            print(f"  {k:5s} macro 0.1% {sm['macro_0.1pct']['mean']:.4f} sd {sm['macro_0.1pct']['sd']:.4f}  1% {sm['macro_1pct']['mean']:.4f}  imitate 0.1%/1% {sm['imitate_0.1pct']['mean']:.3f}/{sm['imitate_1pct']['mean']:.3f}  wander {sm['wander_0.1pct']['mean']:.3f}/{sm['wander_1pct']['mean']:.3f}  realised FA {100 * sm['realised_false_alarms']['mean']:.3f}%")
            print("        per habit 0.1%", {h: round(x, 3) for h, x in sm["kinds_0.1pct"].items()})
        print("  paired 95% intervals against base", out["paired_ci95_vs_base"])
        print("  decision", dd, flush=True)
    # Study phase 1, real scripted browsers. Trained on the shop and the library together, never on the study.
    both_sites = site["shop"] | site["library"]; tr = d[both_sites].reset_index(drop=True); st = d[site["study"]].reset_index(drop=True)
    res["study_phase1"] = {}
    XS = features(st, full, .1)
    for name in VARIANTS:
        xs = XS[:, cols[name]]; aucs, aps = [], []
        for s in range(SEEDS):
            r = fit(tr, XB[both_sites][:, cols[name]], 1000 + s).predict(xs, raw_score=True); v, info = raw_visits(st, r); y = (info.label == 1).to_numpy()
            aucs.append(roc_auc_score(y, v)); aps.append(average_precision_score(y, v))
        res["study_phase1"][name] = {"people": int((~y).sum()), "bots": int(y.sum()), "roc_auc": [float(np.mean(aucs)), float(np.std(aucs, ddof=1))], "pr_auc": [float(np.mean(aps)), float(np.std(aps, ddof=1))]}
        print(f"study phase 1, {name}: ROC-AUC {np.mean(aucs):.4f} sd {np.std(aucs, ddof=1):.4f}, PR-AUC {np.mean(aps):.4f}", flush=True)
    res["study_phase1_auc_drop_both"] = res["study_phase1"]["base"]["roc_auc"][0] - res["study_phase1"]["both"]["roc_auc"][0]
    res["minutes"] = round((time.time() - t0) / 60, 1)
    os.makedirs("out", exist_ok=True); json.dump(res, open("out/dwell.json", "w"), indent=1)
    print("\nRESULT " + json.dumps({k: v["decision"] for k, v in res["directions"].items()} | {"study_auc_drop": res["study_phase1_auc_drop_both"]}))
