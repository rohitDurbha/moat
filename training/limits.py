"""Experiment E3. Can the strict limit be set on the new site itself, without labels, so that the share of ordinary
visits wrongly flagged lands near the 0.1% that the limit promises?

The shipped limit is learned on the training site. Experiment E1 showed that it flags 1.46% of ordinary visits at the
library when it was learned on the shop, a gap that comes from the move between sites and not from seed noise. Here the
model is trained exactly as in train.py, and the strict limit is then set in five ways.

  fixed     the shipped limit, from ordinary visits of the training site
  quantile  the 99.9th percentile of the visitors that the new site has met, bots included
  shift50   the shipped limit, moved by the gap between the medians of the new site and of the training site
  locscale  the new site's median plus the training site's distance from median to limit, scaled by the ratio of
            the spreads from the 50th to the 90th percentile
  oracle    the 99.9th percentile of labelled ordinary visits in the evaluation half, which no real site would have

The visits of the new site are split by a hash into a reference half, which plays the visitors the site has already met,
and an evaluation half, which is only measured. The reference set holds 2,000 or 20,000 visits, of which 0%, 2%, 10% or
30% are composed bots from the reference half, because nobody knows how many bots a real site has met. Bots in the
reference set are expected to push the quantile limit up, as Bashari, Sesia and Romano (ICML 2025) show for conformal
tests with contaminated reference data.

Hypothesis E3. A limit set on the new site brings the realised false alarm rate at the library from about 1.46% to
within a factor of three of 0.1%, and keeps recall within 3 points of the oracle. The decision rule was fixed before
the run.
  * A method controls false alarms when its mean realised rate over seeds lies between 0.033% and 0.3% in both
    directions for 0%, 2% and 10% bots with 20,000 reference visits, and stays under 0.3% with 30% bots.
  * Among methods that control, the best has the highest mean recall over the seven habits with 10% bots, and the
    experiment passes only when that recall is within 3 points of the oracle in both directions.
Both sites were used to choose the model, so a pass gives a candidate and not a shipped change. Only the shop and the
library are used, and the controlled study is left alone.

usage: python training/limits.py [folder with shop.csv.gz library.csv.gz study.csv.gz]
"""
import json, os, sys, time, zlib
import numpy as np, pandas as pd
from sklearn.model_selection import GroupKFold

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from train import load, compared, visits, SHARES, CAREFUL  # noqa: E402
from experiment import fit, tails, score, per_visit  # noqa: E402

SEEDS = int(os.environ.get("SEEDS", 5))
SIZES = (2000, 20000)
BOTS = (0.0, 0.02, 0.1, 0.3)
ALPHA = 1 - CAREFUL
METHODS = ("fixed", "quantile", "shift50", "locscale", "oracle")


def limits(src_people, src_limit, ref, eval_people):
    """Every limit on the raw score scale. A visit is flagged when its highest raw score reaches the limit."""
    s50, s90 = np.quantile(src_people, [.5, .9]); r50, r90 = np.quantile(ref, [.5, .9])
    return {"fixed": src_limit, "quantile": float(np.quantile(ref, 1 - ALPHA)), "shift50": src_limit + r50 - s50,
            "locscale": r50 + (src_limit - s50) * (r90 - r50) / (s90 - s50), "oracle": float(np.quantile(eval_people, 1 - ALPHA))}


def measure(limit, people, bots):
    kinds = {k: float((b >= limit).mean()) for k, b in bots.items()}
    return {"false_alarms": float((people >= limit).mean()), "macro": float(np.mean(list(kinds.values()))), "kinds": kinds}


def mean_sd(a):
    a = np.asarray(a, float); return [float(a.mean()), float(a.std(ddof=1)) if len(a) > 1 else 0.0]


def decide(cells):
    """The rule written before the run. cells[direction][size][bots][method] holds the summaries."""
    out = {}
    for m in METHODS[:-1]:
        ok = True
        for dirn in cells.values():
            c = dirn["20000"]
            for b in ("0.0", "0.02", "0.1"):
                ok &= 0.00033 <= c[b][m]["false_alarms"][0] <= 0.003
            ok &= c["0.3"][m]["false_alarms"][0] <= 0.003
        gap = [dirn["20000"]["0.1"]["oracle"]["macro"][0] - dirn["20000"]["0.1"][m]["macro"][0] for dirn in cells.values()]
        recall = float(np.mean([dirn["20000"]["0.1"][m]["macro"][0] for dirn in cells.values()]))
        out[m] = {"controls": bool(ok), "recall_at_10pct_bots": recall, "gap_to_oracle": [float(g) for g in gap], "within_3_points": bool(max(gap) <= 0.03)}
    good = [m for m in out if out[m]["controls"]]
    out["best"] = max(good, key=lambda m: out[m]["recall_at_10pct_bots"]) if good else None
    out["passes"] = bool(out["best"] and out[out["best"]]["within_3_points"])
    return out


if __name__ == "__main__":
    t0 = time.time()
    d, _ = load(sys.argv[1] if len(sys.argv) > 1 else ".")
    d = d[d.source.isin(["shop", "library"])].reset_index(drop=True)
    rels = {s: compared(d, s) for s in SHARES}; rel = rels[.1]
    pick = d.session.map(lambda s: zlib.crc32(s.encode()) % len(SHARES)).to_numpy()
    X = np.choose(pick[:, None], [rels[s] for s in SHARES])
    keep = (d.label >= 0).to_numpy(); site = {s: (d.source == s).to_numpy() & keep for s in ("shop", "library")}
    res = {"seeds": SEEDS, "sizes": SIZES, "bots": BOTS, "alpha": ALPHA, "directions": {}}
    cells = {}
    for here, there in (("shop", "library"), ("library", "shop")):
        tr = d[site[here]].reset_index(drop=True); xtr = X[site[here]]
        te = d[site[there]].reset_index(drop=True); xte = rel[site[there]]
        folds = list(GroupKFold(3).split(tr, groups=tr.group))
        people_tr = (tr.family == "people").to_numpy()
        runs = []
        for s in range(SEEDS):
            seed = 1000 + s; o = np.zeros(len(tr))
            for a, b in folds: o[b] = fit(tr.iloc[a], xtr[a], seed).predict(xtr[b], raw_score=True)
            raw = fit(tr, xtr, seed).predict(xte, raw_score=True)
            t = tails(tr, o)
            src_people = visits(tr[people_tr], o[people_tr]).to_numpy()
            # The shipped limit on the raw scale is the raw score whose score is exactly the strict limit.
            grid = np.linspace(t[0], t[-1] + 3 * (t[-1] - t[-3]), 200001); src_limit = float(grid[np.argmax(score(t, grid) >= CAREFUL)])
            v, info = per_visit(te, raw)
            key = np.array([zlib.crc32(f"{seed}/{k}".encode()) % 2 for k in info.index])
            lab, fam, plan = info.label.to_numpy(), info.family.to_numpy(), info.plan.to_numpy()
            ref_p = v[(lab == 0) & (key == 0)]; ref_b = v[(fam == "composed") & (key == 0)]
            ev_p = v[(lab == 0) & (key == 1)]
            ev_b = {k: v[(fam == "composed") & (plan == k) & (key == 1)] for k in sorted(set(plan[fam == "composed"]))}
            check = measure(src_limit, ev_p, ev_b)  # the shipped scorer must give the same answer as the raw limit
            rng = np.random.default_rng(seed)
            run = {"seed": seed, "src_limit": src_limit, "ref_people": int(len(ref_p)), "ref_bots": int(len(ref_b)), "eval_people": int(len(ev_p)),
                   "eval_bots": {k: int(len(b)) for k, b in ev_b.items()},
                   "shipped_scorer": {"false_alarms": float((score(t, ev_p) >= CAREFUL).mean()), "raw_limit_false_alarms": check["false_alarms"]}, "cells": {}}
            for n in SIZES:
                for share in BOTS:
                    nb = int(round(n * share)); np_ = n - nb
                    ref = np.r_[rng.choice(ref_p, np_, replace=np_ > len(ref_p)), rng.choice(ref_b, nb, replace=nb > len(ref_b)) if nb else []]
                    lim = limits(src_people, src_limit, ref, ev_p)
                    run["cells"][f"{n}/{share}"] = {m: dict(measure(lim[m], ev_p, ev_b), limit=float(lim[m])) for m in METHODS}
            runs.append(run)
            print(f"{here} to {there}, seed {seed} done after {time.time() - t0:.0f}s, shipped scorer {run['shipped_scorer']}", flush=True)
        summ = {}
        for n in SIZES:
            summ[str(n)] = {}
            for share in BOTS:
                c = {}
                for m in METHODS:
                    rs = [r["cells"][f"{n}/{share}"][m] for r in runs]
                    c[m] = {"false_alarms": mean_sd([r["false_alarms"] for r in rs]), "macro": mean_sd([r["macro"] for r in rs]),
                            "kinds": {k: mean_sd([r["kinds"][k] for r in rs]) for k in rs[0]["kinds"]}}
                summ[str(n)][str(share)] = c
        cells[f"{here}_to_{there}"] = summ
        res["directions"][f"{here}_to_{there}"] = {"summary": summ, "runs": runs}
        print(f"\nlearned on the {here}, tested on the {there}")
        for n in SIZES:
            for share in BOTS:
                line = "  ".join(f"{m} {100 * summ[str(n)][str(share)][m]['false_alarms'][0]:.3f}%/{summ[str(n)][str(share)][m]['macro'][0]:.3f}" for m in METHODS)
                print(f"  ref {n:5d} bots {share:4.2f}  {line}", flush=True)
    res["decision"] = decide(cells)
    res["minutes"] = round((time.time() - t0) / 60, 1)
    os.makedirs("out", exist_ok=True); json.dump(res, open("out/limits.json", "w"), indent=1)
    print("\nRESULT " + json.dumps(res["decision"]))
