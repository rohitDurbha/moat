"""Experiment E5b. Does the model need to know how many pauses stand behind the dwell numbers of E5?

E5 gave the model dwell_corr and dwell_slope. They raised recall at a 1% false alarm rate and cost recall at 0.1% at
the shop. A correlation from four pauses has a Fisher z standard error of one, so most people's value is close to
noise, and people lack the numbers far more often than link-following bots do. dwell_n is the count of pauses with a
known usual pause at each snapshot. It is known even when the other two are not.

Variants. base is the shipped list of numbers. both is the E5 candidate. count is both plus dwell_n. base_n is base
plus dwell_n, an ablation that shows what the count does alone. Every number also gets its rank among the site's
visitors through compared(), as the shipped model does.

Two decision rules, fixed before the run.
  * Strict rule, as E5 with count in place of both. In both directions, macro recall at an exact 0.1% false alarm
    rate on the test site's ordinary visits beats base by more than two base seed sds, the paired bootstrap 95%
    interval of the difference excludes zero, imitate recall at 1% rises by at least 0.05, and the realised false
    alarm rate at the shipped 0.999 limit rises by no more than 0.2 points.
  * Notice rule, applied to both and count. In both directions, macro recall at 1% beats base by more than two base
    seed sds with a paired interval at 1% above zero, the paired interval at 0.1% has a lower end above -0.01, and the
    realised false alarm rate at the shipped limit rises by no more than 0.2 points. Study phase 1 ROC-AUC must also
    not fall more than 0.02 below base.
Also measured, not part of any rule. The share of test-site people above the oracle base limits whose last full row
lacks dwell_corr. Phase 2 of the study is never read here. All three data sets are development data.

usage: python training/dwellcount.py [folder with shop.csv.gz library.csv.gz study.csv.gz and their .dwell.csv.gz files]
"""
import json, os, sys, time
import numpy as np, pandas as pd
from sklearn.metrics import average_precision_score, roc_auc_score
from sklearn.model_selection import GroupKFold

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import dwell  # noqa: E402
from dwell import features, fit, raw_visits, measure, boot, summarise, groups_of, BASE, SEEDS  # noqa: E402
from experiment import tails, score, per_visit  # noqa: E402
from train import load  # noqa: E402

VARIANTS = {"base": BASE, "both": BASE + ["dwell_corr", "dwell_slope"], "count": BASE + ["dwell_corr", "dwell_slope", "dwell_n"],
            "base_n": BASE + ["dwell_n"]}
FULL = BASE + ["dwell_corr", "dwell_slope", "dwell_n"]


def with_dwell(folder, d):
    parts = []
    for s in ("shop", "library", "study"):
        w = pd.read_csv(f"{folder}/{s}.dwell.csv.gz", dtype={"session": str}); w["source"] = s; parts.append(w)
    w = pd.concat(parts, ignore_index=True)
    assert "dwell_n" in w.columns, "the prepare run predates dwell_n, rerun prepare.yml"
    n = len(d); d = d.merge(w, on=["source", "session", "view", "at"], how="left", validate="many_to_one")
    assert len(d) == n
    d[["dwell_corr", "dwell_slope", "dwell_n"]] = d[["dwell_corr", "dwell_slope", "dwell_n"]].astype("float32")
    return d


def unknown_at_top(v_raw, info, last_known):
    """Share of ordinary visits above the oracle base limits whose last full row has no dwell_corr, and among all."""
    _, g = groups_of(info); people = v_raw[g[0]]; known = last_known.reindex(info.index).to_numpy()[g[0]]
    out = {"all_people": float(1 - np.nanmean(known))}
    for fpr in (0.001, 0.01):
        top = people > np.quantile(people, 1 - fpr, method="higher")
        out[f"above_{fpr}"] = {"n": int(top.sum()), "unknown": float(1 - known[top].mean()) if top.any() else None}
    return out


def notice(summary, ci1, ci01, base_key="base", key="count"):
    b, c = summary[base_key], summary[key]
    return {"gain_1pct": c["macro_1pct"]["mean"] - b["macro_1pct"]["mean"], "two_sd_1pct": 2 * b["macro_1pct"]["sd"], "ci95_1pct": ci1,
            "ci95_0.1pct": ci01, "false_alarm_rise": c["realised_false_alarms"]["mean"] - b["realised_false_alarms"]["mean"]}


if __name__ == "__main__":
    t0 = time.time(); folder = sys.argv[1] if len(sys.argv) > 1 else "."
    d, _ = load(folder); d = with_dwell(folder, d)
    d = d[~((d.source == "study") & d.kind.str.startswith("phase2"))].reset_index(drop=True)  # never read here
    keep = (d.label >= 0).to_numpy(); site = {s: (d.source == s).to_numpy() & keep for s in ("shop", "library", "study")}
    last = d[(d["last"] == 1) & (d["view"] == "full") & keep]
    n_by = last.groupby(["source", "plan"]).dwell_n.describe(percentiles=[.5, .9])[["mean", "50%", "90%"]]
    print("pauses behind the numbers at the last full row\n", n_by.round(1).to_string(), flush=True)
    last_known = last.assign(k=last.dwell_corr.notna()).set_index(last.session + "/" + last["view"]).k
    res = {"seeds": SEEDS, "boot": dwell.BOOT, "variants": {k: v[len(BASE):] for k, v in VARIANTS.items()},
           "pauses_last_row": {f"{s}/{p}": {k: float(x) for k, x in r.items()} for (s, p), r in n_by.iterrows()}, "directions": {}}
    rng = np.random.default_rng(20270101)
    cols = {k: [FULL.index(c) for c in u] + [len(FULL) + FULL.index(c) for c in u] for k, u in VARIANTS.items()}
    XB, RB = features(d, FULL), features(d, FULL, .1)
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
                print(f"{here} to {there}, {name}, seed {seed} done after {time.time() - t0:.0f}s, macro 0.1% {runs[name][-1]['fpr_0.001']['macro']:.4f} 1% {runs[name][-1]['fpr_0.01']['macro']:.4f}", flush=True)
        summary = {k: summarise(v) for k, v in runs.items()}
        ci01 = {k: boot(raws[k], raws["base"], info, rng, 0.001) for k in ("both", "count", "base_n")}
        ci1 = {k: boot(raws[k], raws["base"], info, rng, 0.01) for k in ("both", "count", "base_n")}
        out = {"people": int((info.label == 0).sum()), "kinds_n": {k: int((info.plan == k).sum()) for k in runs["base"][0]["fpr_0.001"]["kinds"]},
               "summary": summary, "runs": runs, "paired_ci95_vs_base_0.1pct": ci01, "paired_ci95_vs_base_1pct": ci1,
               "unknown_at_top_base": unknown_at_top(np.mean(raws["base"], axis=0), info, last_known)}
        b, c = summary["base"], summary["count"]
        strict = {"gain_0.1pct": c["macro_0.1pct"]["mean"] - b["macro_0.1pct"]["mean"], "two_sd": 2 * b["macro_0.1pct"]["sd"], "ci95": ci01["count"],
                  "imitate_gain_1pct": c["imitate_1pct"]["mean"] - b["imitate_1pct"]["mean"], "false_alarm_rise": c["realised_false_alarms"]["mean"] - b["realised_false_alarms"]["mean"]}
        strict["passes"] = bool(strict["gain_0.1pct"] > strict["two_sd"] and strict["ci95"][0] > 0 and strict["imitate_gain_1pct"] >= 0.05 and strict["false_alarm_rise"] <= 0.002)
        out["strict_rule_count"] = strict
        out["notice_rule"] = {}
        for k in ("both", "count"):
            n_ = notice(summary, ci1[k], ci01[k], key=k)
            n_["passes_here"] = bool(n_["gain_1pct"] > n_["two_sd_1pct"] and n_["ci95_1pct"][0] > 0 and n_["ci95_0.1pct"][0] > -0.01 and n_["false_alarm_rise"] <= 0.002)
            out["notice_rule"][k] = n_
        res["directions"][f"{here}_to_{there}"] = out
        print(f"\nlearned on the {here}, tested on the {there}: {out['people']} people")
        for k, sm in summary.items():
            print(f"  {k:6s} macro 0.1% {sm['macro_0.1pct']['mean']:.4f} sd {sm['macro_0.1pct']['sd']:.4f}  1% {sm['macro_1pct']['mean']:.4f} sd {sm['macro_1pct']['sd']:.4f}  imitate {sm['imitate_0.1pct']['mean']:.3f}/{sm['imitate_1pct']['mean']:.3f}  wander {sm['wander_0.1pct']['mean']:.3f}/{sm['wander_1pct']['mean']:.3f}  realised FA {100 * sm['realised_false_alarms']['mean']:.3f}%")
            print("         per habit 0.1%", {h: round(x, 3) for h, x in sm["kinds_0.1pct"].items()})
            print("         per habit 1%  ", {h: round(x, 3) for h, x in sm["kinds_1pct"].items()})
        print("  paired 95% at 0.1%", ci01, "\n  paired 95% at 1%", ci1)
        print("  unknown at the top (base)", out["unknown_at_top_base"])
        print("  strict rule, count", strict, "\n  notice rule", out["notice_rule"], flush=True)
    # Study phase 1, real scripted browsers. Trained on the shop and the library together, never on the study.
    both_sites = site["shop"] | site["library"]; tr = d[both_sites].reset_index(drop=True); st = d[site["study"]].reset_index(drop=True)
    res["study_phase1"] = {}
    XS = features(st, FULL, .1)
    for name in VARIANTS:
        xs = XS[:, cols[name]]; aucs, aps = [], []
        for s in range(SEEDS):
            r = fit(tr, XB[both_sites][:, cols[name]], 1000 + s).predict(xs, raw_score=True); v, inf = raw_visits(st, r); y = (inf.label == 1).to_numpy()
            aucs.append(roc_auc_score(y, v)); aps.append(average_precision_score(y, v))
        res["study_phase1"][name] = {"people": int((~y).sum()), "bots": int(y.sum()), "roc_auc": [float(np.mean(aucs)), float(np.std(aucs, ddof=1))], "pr_auc": [float(np.mean(aps)), float(np.std(aps, ddof=1))]}
        print(f"study phase 1, {name}: ROC-AUC {np.mean(aucs):.4f} sd {np.std(aucs, ddof=1):.4f}, PR-AUC {np.mean(aps):.4f}", flush=True)
    base_auc = res["study_phase1"]["base"]["roc_auc"][0]
    res["notice_rule_passes"] = {k: bool(all(o["notice_rule"][k]["passes_here"] for o in res["directions"].values()) and res["study_phase1"][k]["roc_auc"][0] >= base_auc - 0.02) for k in ("both", "count")}
    res["strict_rule_passes_count"] = bool(all(o["strict_rule_count"]["passes"] for o in res["directions"].values()) and res["study_phase1"]["count"]["roc_auc"][0] >= base_auc - 0.02)
    res["minutes"] = round((time.time() - t0) / 60, 1)
    os.makedirs("out", exist_ok=True); json.dump(res, open("out/dwellcount.json", "w"), indent=1)
    print("\nRESULT " + json.dumps({"strict_count": res["strict_rule_passes_count"], "notice": res["notice_rule_passes"]}))
