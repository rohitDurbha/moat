"""Experiment E3d. Can a site set an honest strict limit from about 200 reviewed visits, if it chooses which visits
to review well?

Experiment E3b (training/weights.py) found that reviewing the highest scoring visits restores an honest limit only
when the site reviews about as many visits as it has met bots, because caught bots fill the top of the list and a
short review never reaches the ordinary visits near the limit. This script spends a fixed review budget on uniform
draws inside strata of the score ranking, and weights each reviewed visit by the size of its stratum, so the count
of ordinary visits above any candidate limit is estimated without bias.

  stratM    The reference visits are ranked by score and cut into strata at ranks 0, 25, 50, 100, 200, 400, 800,
            1,600, 3,200, 6,400 and 12,800. The M reviews are spread evenly over the strata (no more than a stratum
            holds, the remainder passed on to the deeper strata) and drawn uniformly inside each one. The number of
            ordinary visits above rank r is estimated as the sum over strata of the stratum size times the share of
            its reviewed visits that are ordinary and rank above r, as in stratified sampling by classifier score
            (Kumar and Raj, arXiv 1607.02665). The limit flags the largest number of top visits whose estimated
            ordinary count stays within ALPHA of the estimated ordinary total.
  stratMub  The same, with the estimate raised by 0.84 standard errors (one-sided 80 percent), so it is stricter.
  adaptM    A pilot of M/4 reviews spread evenly gives a first limit rank r1. The remaining reviews go to the strata
            that start above rank 2 r1, in proportion to stratum size times the pilot's standard deviation of the
            ordinary share (Neyman allocation after a pilot, Kumar and Raj), and the estimate is formed as in stratM
            from all reviews. Draws stay uniform inside each stratum, which keeps the estimate unbiased (Kossen and
            others, ICML 2021, show what happens otherwise).
  trimM     Label-Trim from E3b, the M highest scoring visits reviewed and bots removed.

fixed, quantile, trim2000 and oracle are the same as in E3b, so the run reproduces its baseline in the same session.

Hypothesis, fixed before the run. strat200 controls false alarms on the mean, with a large spread over seeds, because
about 18 ordinary visits sit among 1,000 to 3,000 caught bots above an honest limit. adapt200 passes the rule.
strat200ub comes out too strict at 2% and 10% bots. trim200 fails above 0% bots, as in E3b.
The rule is E3's rule.
  * A method controls false alarms when its mean realised rate over seeds lies between 0.033% and 0.3% in both
    directions for 0%, 2% and 10% bots with 20,000 reference visits, and stays under 0.3% with 30% bots.
  * Among methods that control, the best has the highest mean recall over the seven habits with 10% bots, and the run
    passes only when that recall is within 3 points of the oracle in both directions.
Reported beside the rule and not part of it. The share of seed cells inside the band, recall at 30% bots, and the
smallest budget on the grid 50, 100, 200, 500 that controls at each bot share for strat and adapt.
Both sites were used to choose the model, so a pass gives a candidate and not a shipped change.

usage: python training/review.py [folder with shop.csv.gz library.csv.gz study.csv.gz]
"""
import json, os, sys, time, zlib
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

ALPHA = 0.001
EDGES = (0, 25, 50, 100, 200, 400, 800, 1600, 3200, 6400, 12800)
SEEDS = int(os.environ.get("SEEDS", 5))
SIZES = (2000, 20000)
BOTS = (0.0, 0.02, 0.1, 0.3)
GRID = (50, 100, 200, 500)
METHODS = ("fixed", "quantile", "trim200", "trim2000", "strat200", "strat200ub", "adapt200", "oracle")


def strata(n):
    """Rank boundaries of the strata for a reference set of n visits, the last one ending at n."""
    e = [x for x in EDGES if x < n] + [n]
    return list(zip(e[:-1], e[1:]))


def spread(sizes, m):
    """Spread m reviews evenly over strata of the given sizes, never more than a stratum holds."""
    take = np.zeros(len(sizes), int); left = m
    open_ = [i for i in range(len(sizes))]
    while left > 0 and open_:
        each = max(1, left // len(open_))
        for i in list(open_):
            add = min(each, sizes[i] - take[i], left); take[i] += add; left -= add
            if take[i] >= sizes[i]: open_.remove(i)
            if left == 0: break
    return take


def draw(rng, cuts, take, have=None):
    """Uniform draws without replacement inside each stratum, adding to the ranks already drawn."""
    got = [set() if have is None else set(have[i]) for i in range(len(cuts))]
    for i, (a, b) in enumerate(cuts):
        pool = np.setdiff1d(np.arange(a, b), np.fromiter(got[i], int, len(got[i])))
        k = min(int(take[i]), len(pool))
        if k: got[i].update(rng.choice(pool, k, replace=False).tolist())
    return [np.array(sorted(g), int) for g in got]


def estimate(cuts, drawn, is_bot_rank, z=0.0):
    """For every rank r from 0 to n, the estimated number of ordinary visits among the r top ranks, plus z standard
    errors, and the estimated ordinary total. is_bot_rank holds the review outcome of each rank (read only where drawn)."""
    n = cuts[-1][1]; above = np.zeros(n + 1); var = np.zeros(n + 1); total = 0.0
    for (a, b), d in zip(cuts, drawn):
        size = b - a
        if len(d) == 0:
            # never reviewed, counted as ordinary visits, which can only make the limit stricter
            above += np.clip(np.arange(n + 1) - a, 0, size); total += size; continue
        m = len(d); ordinary = d[~is_bot_rank[d]]
        # c[r] = reviewed ordinary visits in this stratum with rank below r
        c = np.searchsorted(ordinary, np.arange(n + 1), side="left")
        p = c / m; above += size * p
        fpc = (size - m) / max(size - 1, 1)
        var += size ** 2 * fpc * p * (1 - p) / max(m - 1, 1)
        total += size * len(ordinary) / m
    return above + z * np.sqrt(var), max(total, 1.0)


def limit_from(scores_desc, above, total):
    """Limit that flags the largest number of top visits whose estimated ordinary count stays within ALPHA."""
    bad = np.flatnonzero(above > ALPHA * total)
    r = int(bad[0]) - 1 if len(bad) else len(above) - 1
    r = max(r, 0)
    return float(np.nextafter(scores_desc[r], np.inf)) if r < len(scores_desc) else float(scores_desc[-1]), r


def strat(ref, is_bot, m, rng, z=0.0):
    o = np.argsort(-ref); s = ref[o]; bot = is_bot[o]; cuts = strata(len(ref))
    drawn = draw(rng, cuts, spread([b - a for a, b in cuts], m))
    above, total = estimate(cuts, drawn, bot, z)
    return limit_from(s, above, total)[0]


def adapt(ref, is_bot, m, rng):
    o = np.argsort(-ref); s = ref[o]; bot = is_bot[o]; cuts = strata(len(ref)); sizes = np.array([b - a for a, b in cuts])
    pilot = m // 4
    drawn = draw(rng, cuts, spread(list(sizes), pilot))
    above, total = estimate(cuts, drawn, bot)
    _, r1 = limit_from(s, above, total)
    use = np.array([a < 2 * max(r1, 1) for a, b in cuts])
    sd = np.array([np.sqrt(((~bot[d]).sum() + .5) / (len(d) + 1) * ((bot[d]).sum() + .5) / (len(d) + 1)) for d in drawn])
    weight = np.where(use, sizes * sd, 0.0)
    room = sizes - np.array([len(d) for d in drawn]); left = m - sum(len(d) for d in drawn); take = np.zeros(len(cuts), int)
    while left > 0 and (weight * (room - take > 0)).sum() > 0:
        w = weight * (room - take > 0); share = w / w.sum()
        add = np.minimum(np.floor(share * left).astype(int), room - take)
        if add.sum() == 0: add[int(np.argmax(w))] = 1
        take += add; left -= int(add.sum())
    drawn = draw(rng, cuts, take, drawn)
    above, total = estimate(cuts, drawn, bot)
    return limit_from(s, above, total)[0]


def trimmed(ref, is_bot, m):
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


if __name__ == "__main__":
    import pandas as pd
    from sklearn.model_selection import GroupKFold
    from train import load, compared, visits, SHARES, CAREFUL  # noqa: E402
    from experiment import fit, tails, score, per_visit  # noqa: E402
    from limits import measure, mean_sd  # noqa: E402
    assert abs(ALPHA - (1 - CAREFUL)) < 1e-12
    t0 = time.time()
    d, _ = load(sys.argv[1] if len(sys.argv) > 1 else ".")
    d = d[d.source.isin(["shop", "library"])].reset_index(drop=True)
    rels = {s: compared(d, s) for s in SHARES}; rel = rels[.1]
    pick = d.session.map(lambda s: zlib.crc32(s.encode()) % len(SHARES)).to_numpy()
    X = np.choose(pick[:, None], [rels[s] for s in SHARES])
    keep = (d.label >= 0).to_numpy(); site = {s: (d.source == s).to_numpy() & keep for s in ("shop", "library")}
    res = {"seeds": SEEDS, "sizes": SIZES, "bots": BOTS, "alpha": ALPHA, "edges": EDGES, "grid": GRID, "directions": {}}
    cells, all_runs = {}, {}
    for here, there in (("shop", "library"), ("library", "shop")):
        tr = d[site[here]].reset_index(drop=True); xtr = X[site[here]]
        te = d[site[there]].reset_index(drop=True); xte = rel[site[there]]
        folds = list(GroupKFold(3).split(tr, groups=tr.group))
        runs = []
        for s in range(SEEDS):
            seed = 1000 + s; o = np.zeros(len(tr))
            for a, b in folds: o[b] = fit(tr.iloc[a], xtr[a], seed).predict(xtr[b], raw_score=True)
            raw = fit(tr, xtr, seed).predict(xte, raw_score=True)
            t = tails(tr, o)
            grid = np.linspace(t[0], t[-1] + 3 * (t[-1] - t[-3]), 200001); src_limit = float(grid[np.argmax(score(t, grid) >= CAREFUL)])
            v, info = per_visit(te, raw)
            key = np.array([zlib.crc32(f"{seed}/{k}".encode()) % 2 for k in info.index])
            lab, fam, plan = info.label.to_numpy(), info.family.to_numpy(), info.plan.to_numpy()
            ip = np.flatnonzero((lab == 0) & (key == 0)); ib = np.flatnonzero((fam == "composed") & (key == 0))
            ev_p = v[(lab == 0) & (key == 1)]
            ev_b = {k: v[(fam == "composed") & (plan == k) & (key == 1)] for k in sorted(set(plan[fam == "composed"]))}
            rng = np.random.default_rng(seed)
            run = {"seed": seed, "src_limit": src_limit, "ref_people": int(len(ip)), "ref_bots": int(len(ib)),
                   "eval_people": int(len(ev_p)), "eval_bots": {k: int(len(b)) for k, b in ev_b.items()}, "cells": {}, "budget": {}}
            for n in SIZES:
                for share in BOTS:
                    nb = int(round(n * share)); np_ = n - nb
                    idx = np.r_[rng.choice(ip, np_, replace=np_ > len(ip)), rng.choice(ib, nb, replace=nb > len(ib)) if nb else np.array([], int)].astype(int)
                    ref = v[idx]; is_bot = np.r_[np.zeros(np_, bool), np.ones(nb, bool)]
                    lim = {"fixed": src_limit, "quantile": trimmed(ref, is_bot, 0), "trim200": trimmed(ref, is_bot, 200),
                           "trim2000": trimmed(ref, is_bot, 2000), "strat200": strat(ref, is_bot, 200, rng),
                           "strat200ub": strat(ref, is_bot, 200, rng, z=0.84), "adapt200": adapt(ref, is_bot, 200, rng),
                           "oracle": float(np.quantile(ev_p, 1 - ALPHA))}
                    run["cells"][f"{n}/{share}"] = {m: dict(measure(lim[m], ev_p, ev_b), limit=float(lim[m])) for m in METHODS}
                    if n == 20000:
                        run["budget"][f"{n}/{share}"] = {f"strat{m}": measure(strat(ref, is_bot, m, rng), ev_p, ev_b) for m in GRID} | \
                                                        {f"adapt{m}": measure(adapt(ref, is_bot, m, rng), ev_p, ev_b) for m in GRID}
            runs.append(run)
            print(f"{here} to {there}, seed {seed} done after {time.time() - t0:.0f}s", flush=True)
        summ = {}
        for n in SIZES:
            summ[str(n)] = {}
            for share in BOTS:
                c = {}
                for m in METHODS:
                    rs = [r["cells"][f"{n}/{share}"][m] for r in runs]
                    c[m] = {"false_alarms": mean_sd([r["false_alarms"] for r in rs]), "macro": mean_sd([r["macro"] for r in rs]),
                            "in_band": float(np.mean([0.00033 <= r["false_alarms"] <= 0.003 for r in rs])),
                            "kinds": {k: mean_sd([r["kinds"][k] for r in rs]) for k in rs[0]["kinds"]}}
                summ[str(n)][str(share)] = c
        bsum = {}
        for share in BOTS:
            bsum[str(share)] = {k: {"false_alarms": mean_sd([r["budget"][f"20000/{share}"][k]["false_alarms"] for r in runs]),
                                    "macro": mean_sd([r["budget"][f"20000/{share}"][k]["macro"] for r in runs])}
                                for k in runs[0]["budget"][f"20000/{share}"]}
        cells[f"{here}_to_{there}"] = summ; all_runs[f"{here}_to_{there}"] = runs
        res["directions"][f"{here}_to_{there}"] = {"summary": summ, "budget": bsum, "runs": runs}
        print(f"\nlearned on the {here}, tested on the {there}")
        for n in SIZES:
            for share in BOTS:
                c = summ[str(n)][str(share)]
                line = "  ".join(f"{m} {100 * c[m]['false_alarms'][0]:.3f}%({100 * c[m]['false_alarms'][1]:.3f})/{c[m]['macro'][0]:.3f}" for m in METHODS)
                print(f"  ref {n:5d} bots {share:4.2f}  {line}", flush=True)
        for share in BOTS:
            print(f"  budget, bots {share:4.2f}  " + "  ".join(f"{k} {100 * x['false_alarms'][0]:.3f}%/{x['macro'][0]:.3f}" for k, x in bsum[str(share)].items()), flush=True)
    res["decision"] = decide(cells, METHODS[:-1])
    small = {}
    for kind in ("strat", "adapt"):
        small[kind] = {}
        for share in BOTS:
            need = None
            for m in GRID:
                fa = [np.mean([r["budget"][f"20000/{share}"][f"{kind}{m}"]["false_alarms"] for r in runs]) for runs in all_runs.values()]
                if all(0.00033 <= f <= 0.003 for f in fa): need = m; break
            small[kind][str(share)] = need
    res["smallest_budget"] = small
    res["minutes"] = round((time.time() - t0) / 60, 1)
    os.makedirs("out", exist_ok=True); json.dump(res, open("out/review.json", "w"), indent=1)
    print("\nRESULT " + json.dumps({"decision": res["decision"], "smallest_budget": small}))
