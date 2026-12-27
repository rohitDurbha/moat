"""Experiments E3b and E3c. Can the strict limit on a new site be moved by reweighting the training site's ordinary
visits, or by reviewing a few of the new site's highest scoring visits?

Experiment E3 (training/limits.py) found that the 99.9th percentile of the visitors a new site has met is exact when
none of them are bots, and useless once 2% of them are, because the bots that Moat catches fill the top of the list.
This script keeps the E3 harness and adds two ideas.

  weighted  A classifier learns to tell the training site's ordinary visits from the new site's visitors (bots
            included, unlabelled) using the per-visit timing and page features. Its odds become weights on the
            training site's ordinary visits, clipped to [1/20, 20], and the limit is their weighted 99.9th percentile,
            as in Tibshirani, Barber, Candes and Ramdas (NeurIPS 2019). Bots on the new site can only change the
            weights of training site visits that look like them, so they should not set the limit directly.
  trimM     Someone reviews the M highest scoring visits the new site has met and removes the confirmed bots, and the
            limit is the 99.9th percentile of what is left. This is Label-Trim from Bashari, Sesia and Romano (ICML
            2025), and M is the review budget a site would have to pay. M is 100, 500 or 2,000.

fixed, quantile and oracle are the same as in E3, so the run reproduces E3's baseline in the same session.

Hypothesis, fixed before the run. (a) weighted controls false alarms under bots where quantile did not. The prior is
weak, because Mahmoudi and Liu (arXiv 2612.31553) saw weighted conformal miss its target in 172 of 960 cells under a
large shift, and the shop and the library are far apart. (b) trim100 fails with 10% bots, since about a thousand of
20,000 reference visits are bots above an honest limit, and trim2000 passes.
The rule is E3's rule.
  * A method controls false alarms when its mean realised rate over seeds lies between 0.033% and 0.3% in both
    directions for 0%, 2% and 10% bots with 20,000 reference visits, and stays under 0.3% with 30% bots.
  * Among methods that control, the best has the highest mean recall over the seven habits with 10% bots, and the run
    passes only when that recall is within 3 points of the oracle in both directions.
Reported beside the rule and not part of it. The smallest review budget on a fixed grid that controls at each bot
share, the effective sample size of the weights, and the domain classifier's AUC.
Both sites were used to choose the model, so a pass gives a candidate and not a shipped change.

usage: python training/weights.py [folder with shop.csv.gz library.csv.gz study.csv.gz]
"""
import json, os, sys, time, zlib
import numpy as np, pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import GroupKFold, StratifiedKFold

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from train import load, compared, visits, USED, SHARES, CAREFUL  # noqa: E402
from experiment import fit, tails, score, per_visit  # noqa: E402
from limits import measure, mean_sd  # noqa: E402

SEEDS = int(os.environ.get("SEEDS", 5))
SIZES = (2000, 20000)
BOTS = (0.0, 0.02, 0.1, 0.3)
ALPHA = 1 - CAREFUL
CLIP = 20.0
BUDGETS = (100, 500, 2000)
GRID = (0, 20, 50, 100, 200, 500, 1000, 2000, 5000)
METHODS = ("fixed", "quantile", "weighted") + tuple(f"trim{m}" for m in BUDGETS) + ("oracle",)


def visit_features(t):
    """The timing and page features of the last row of each full-view visit, keyed like per_visit."""
    e = t[t["view"] == "full"]; key = e.session + "/" + e["view"]
    last = e.loc[e["at"].groupby(key).idxmax().to_numpy()]
    return pd.DataFrame(last[USED].to_numpy(), index=(last.session + "/" + last["view"]).to_numpy(), columns=USED)


def domain_weights(xs, xr, seed):
    """Odds that a training site visit looks like the new site's visitors, cross-fitted, scaled and clipped."""
    x = np.vstack([xs, xr]); y = np.r_[np.zeros(len(xs)), np.ones(len(xr))]; p = np.zeros(len(x))
    for a, b in StratifiedKFold(5, shuffle=True, random_state=seed).split(x, y):
        clf = HistGradientBoostingClassifier(max_iter=150, learning_rate=0.1, max_leaf_nodes=15, min_samples_leaf=100, random_state=seed)
        p[b] = clf.fit(x[a], y[a]).predict_proba(x[b])[:, 1]
    p = np.clip(p, 1e-6, 1 - 1e-6)
    w = np.clip(p[:len(xs)] / (1 - p[:len(xs)]) * len(xs) / len(xr), 1 / CLIP, CLIP)
    return w, float(roc_auc_score(y, p)), float(w.sum() ** 2 / (w ** 2).sum())


def weighted_limit(s, w):
    """Smallest limit whose weighted share of training site visits at or above it stays within ALPHA. As in weighted
    conformal, the new visit itself adds one more weight, here the mean weight, to the total."""
    o = np.argsort(-s); s, w = s[o], w[o]
    k = int(np.argmax(np.cumsum(w) > ALPHA * (w.sum() + w.mean())))
    return float(np.nextafter(s[k], np.inf))


def trimmed(ref, is_bot, m):
    """Label-Trim. Remove the confirmed bots among the m highest reference scores, then take the quantile."""
    if m == 0: return float(np.quantile(ref, 1 - ALPHA))
    top = np.argsort(-ref)[:m]; drop = np.zeros(len(ref), bool); drop[top[is_bot[top]]] = True
    return float(np.quantile(ref[~drop], 1 - ALPHA))


def decide(cells, methods):
    out = {}
    for m in methods:
        ok = True
        for dirn in cells.values():
            c = dirn["20000"]
            for b in ("0.0", "0.02", "0.1"):
                ok &= 0.00033 <= c[b][m]["false_alarms"][0] <= 0.003
            ok &= c["0.3"][m]["false_alarms"][0] <= 0.003
        gap = [dirn["20000"]["0.1"]["oracle"]["macro"][0] - dirn["20000"]["0.1"][m]["macro"][0] for dirn in cells.values()]
        recall = float(np.mean([dirn["20000"]["0.1"][m]["macro"][0] for dirn in cells.values()]))
        out[m] = {"controls": bool(ok), "recall_at_10pct_bots": recall, "gap_to_oracle": [float(g) for g in gap], "within_3_points": bool(max(gap) <= 0.03)}
    good = [m for m in methods if out[m]["controls"]]
    out["best"] = max(good, key=lambda m: out[m]["recall_at_10pct_bots"]) if good else None
    out["passes"] = bool(out["best"] and out[out["best"]]["within_3_points"])
    return out


def budget_table(runs_by_dir):
    """For each bot share with 20,000 reference visits, the smallest review budget whose mean realised rate lies in
    the E3 band in both directions."""
    out = {}
    for share in BOTS:
        need = None
        for m in GRID:
            fa = [np.mean([r["budget"][f"20000/{share}"][str(m)]["false_alarms"] for r in runs]) for runs in runs_by_dir.values()]
            if all(0.00033 <= f <= 0.003 for f in fa): need = m; break
        out[str(share)] = need
    return out


if __name__ == "__main__":
    t0 = time.time()
    d, _ = load(sys.argv[1] if len(sys.argv) > 1 else ".")
    d = d[d.source.isin(["shop", "library"])].reset_index(drop=True)
    rels = {s: compared(d, s) for s in SHARES}; rel = rels[.1]
    pick = d.session.map(lambda s: zlib.crc32(s.encode()) % len(SHARES)).to_numpy()
    X = np.choose(pick[:, None], [rels[s] for s in SHARES])
    keep = (d.label >= 0).to_numpy(); site = {s: (d.source == s).to_numpy() & keep for s in ("shop", "library")}
    res = {"seeds": SEEDS, "sizes": SIZES, "bots": BOTS, "alpha": ALPHA, "clip": CLIP, "grid": GRID, "directions": {}}
    cells, all_runs = {}, {}
    for here, there in (("shop", "library"), ("library", "shop")):
        tr = d[site[here]].reset_index(drop=True); xtr = X[site[here]]
        te = d[site[there]].reset_index(drop=True); xte = rel[site[there]]
        folds = list(GroupKFold(3).split(tr, groups=tr.group))
        people_tr = (tr.family == "people").to_numpy(); full_tr = (tr["view"] == "full").to_numpy()
        f_src = visit_features(tr[people_tr]); f_te = visit_features(te)
        runs = []
        for s in range(SEEDS):
            seed = 1000 + s; o = np.zeros(len(tr))
            for a, b in folds: o[b] = fit(tr.iloc[a], xtr[a], seed).predict(xtr[b], raw_score=True)
            raw = fit(tr, xtr, seed).predict(xte, raw_score=True)
            t = tails(tr, o)
            grid = np.linspace(t[0], t[-1] + 3 * (t[-1] - t[-3]), 200001); src_limit = float(grid[np.argmax(score(t, grid) >= CAREFUL)])
            sp = visits(tr[people_tr & full_tr], o[people_tr & full_tr]); src_people = sp.to_numpy(); xs = f_src.reindex(sp.index).to_numpy()
            v, info = per_visit(te, raw); xv = f_te.reindex(info.index).to_numpy()
            key = np.array([zlib.crc32(f"{seed}/{k}".encode()) % 2 for k in info.index])
            lab, fam, plan = info.label.to_numpy(), info.family.to_numpy(), info.plan.to_numpy()
            ip = np.flatnonzero((lab == 0) & (key == 0)); ib = np.flatnonzero((fam == "composed") & (key == 0))
            ev_p = v[(lab == 0) & (key == 1)]
            ev_b = {k: v[(fam == "composed") & (plan == k) & (key == 1)] for k in sorted(set(plan[fam == "composed"]))}
            rng = np.random.default_rng(seed)
            run = {"seed": seed, "src_limit": src_limit, "src_people": int(len(src_people)), "ref_people": int(len(ip)), "ref_bots": int(len(ib)),
                   "eval_people": int(len(ev_p)), "eval_bots": {k: int(len(b)) for k, b in ev_b.items()}, "cells": {}, "weights": {}, "budget": {}}
            for n in SIZES:
                for share in BOTS:
                    nb = int(round(n * share)); np_ = n - nb
                    idx = np.r_[rng.choice(ip, np_, replace=np_ > len(ip)), rng.choice(ib, nb, replace=nb > len(ib)) if nb else np.array([], int)].astype(int)
                    ref = v[idx]; is_bot = np.r_[np.zeros(np_, bool), np.ones(nb, bool)]
                    w, auc, ess = domain_weights(xs, xv[idx], seed)
                    lim = {"fixed": src_limit, "quantile": trimmed(ref, is_bot, 0), "weighted": weighted_limit(src_people, w),
                           "oracle": float(np.quantile(ev_p, 1 - ALPHA))} | {f"trim{m}": trimmed(ref, is_bot, m) for m in BUDGETS}
                    run["cells"][f"{n}/{share}"] = {m: dict(measure(lim[m], ev_p, ev_b), limit=float(lim[m])) for m in METHODS}
                    run["weights"][f"{n}/{share}"] = {"domain_auc": auc, "ess": ess, "clipped_high": float((w >= CLIP).mean()), "clipped_low": float((w <= 1 / CLIP).mean())}
                    if n == 20000:
                        run["budget"][f"{n}/{share}"] = {str(m): measure(trimmed(ref, is_bot, m), ev_p, ev_b) for m in GRID}
            runs.append(run)
            wk = run["weights"]["20000/0.1"]
            print(f"{here} to {there}, seed {seed} done after {time.time() - t0:.0f}s, domain auc {wk['domain_auc']:.3f} ess {wk['ess']:.0f} of {len(src_people)}", flush=True)
        summ = {}
        for n in SIZES:
            summ[str(n)] = {}
            for share in BOTS:
                c = {}
                for m in METHODS:
                    rs = [r["cells"][f"{n}/{share}"][m] for r in runs]
                    c[m] = {"false_alarms": mean_sd([r["false_alarms"] for r in rs]), "macro": mean_sd([r["macro"] for r in rs]),
                            "kinds": {k: mean_sd([r["kinds"][k] for r in rs]) for k in rs[0]["kinds"]}}
                ws = [r["weights"][f"{n}/{share}"] for r in runs]
                c["weights"] = {k: mean_sd([x[k] for x in ws]) for k in ws[0]}
                summ[str(n)][str(share)] = c
        bsum = {}
        for share in BOTS:
            bsum[str(share)] = {str(m): {"false_alarms": mean_sd([r["budget"][f"20000/{share}"][str(m)]["false_alarms"] for r in runs]),
                                         "macro": mean_sd([r["budget"][f"20000/{share}"][str(m)]["macro"] for r in runs])} for m in GRID}
        cells[f"{here}_to_{there}"] = summ; all_runs[f"{here}_to_{there}"] = runs
        res["directions"][f"{here}_to_{there}"] = {"summary": summ, "budget": bsum, "runs": runs}
        print(f"\nlearned on the {here}, tested on the {there}")
        for n in SIZES:
            for share in BOTS:
                c = summ[str(n)][str(share)]
                line = "  ".join(f"{m} {100 * c[m]['false_alarms'][0]:.3f}%/{c[m]['macro'][0]:.3f}" for m in METHODS)
                print(f"  ref {n:5d} bots {share:4.2f}  {line}  ess {c['weights']['ess'][0]:.0f} auc {c['weights']['domain_auc'][0]:.3f}", flush=True)
        for share in BOTS:
            print(f"  budget, bots {share:4.2f}  " + "  ".join(f"m={m} {100 * bsum[str(share)][str(m)]['false_alarms'][0]:.3f}%/{bsum[str(share)][str(m)]['macro'][0]:.3f}" for m in GRID), flush=True)
    res["decision"] = decide(cells, METHODS[:-1])
    res["smallest_budget"] = budget_table(all_runs)
    res["minutes"] = round((time.time() - t0) / 60, 1)
    os.makedirs("out", exist_ok=True); json.dump(res, open("out/weights.json", "w"), indent=1)
    print("\nRESULT " + json.dumps({"decision": res["decision"], "smallest_budget": res["smallest_budget"]}))
