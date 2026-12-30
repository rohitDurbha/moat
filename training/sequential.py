"""Experiment E3e. Can a site that reviews visits in batches, and stops only when its estimate is sure enough, set an
honest strict limit on every seed and not only on average?

Experiment E3d (training/review.py) found that 200 reviews drawn from strata of the score ranking give an unbiased
estimate of how many ordinary visits sit above each candidate limit, but one site's limit still swings widely. About
20 ordinary visits hide among one to three thousand caught bots above an honest limit, so a fixed budget finds only a
handful of them, and a stratum where none turns up reads as zero, which makes the limit too loose. This script tests two
changes that follow from that finding.

  seqM      A pilot of 50 reviews spread evenly over the strata, then batches of 50 placed by Neyman allocation over the
            strata that start above twice the current limit rank, exactly as adapt200 in E3d. After each batch the
            limit and the standard error of the ordinary count above it are computed again. The variance of a stratum
            uses a share of (c + 0.5) / (m + 1), so a stratum with no ordinary visit found still counts as uncertain.
            Reviewing stops when that standard error falls below 30% of the allowed count (ALPHA times the estimated
            ordinary total) or the budget M runs out. The limit uses the point estimate.
  sequbM    The same stopping rule, with the limit set where the estimate plus one standard error reaches the allowed
            count, so it leans strict.
  iswM      adapt200 from E3d, with the 150 later reviews drawn inside each stratum by importance sampling instead of
            uniformly. The proposal tilts toward the low scoring end of the stratum (weight rising linearly with rank
            inside the stratum), mixed half and half with uniform as a guard against a poor proposal (the geometric
            path of Li, Zrnic and Candes, arXiv 2511.08991). Each reviewed visit is weighted by one over its draw
            probability (Hansen and Hurwitz), so the estimate stays unbiased (Kossen and others, ICML 2021).

fixed, trim2000, adapt200, adapt500 and oracle repeat E3d's methods, so the run reproduces its baseline in the same
session. Only 20,000 reference visits are used, since the rule reads only that size.

Hypothesis, fixed before the run.
  * seq3000 brings the share of seeds whose realised rate lies in the band from 0.033% to 0.3% to at least 80% at 10%
    bots in both directions, where adapt200 managed 40% at the library in E3d, and its mean reviews used at 10% bots
    stays under 1,000.
  * sequb3000 is in band on the mean but has lower recall than seq3000.
  * isw200 gives no clear gain over adapt200, because the rank inside a stratum says little about which visits are
    ordinary once the model already rates them all as unusual.
The rule, E3's rule made stricter as E3b and E3d asked.
  * A method controls false alarms when, with 20,000 reference visits, its mean realised rate over 20 seeds lies in the
    band in both directions at 0%, 2% and 10% bots, at least 80% of its seeds lie in the band at 10% bots in both
    directions, and at 30% bots its mean rate is under 0.3% and its mean recall is within 10 points of the oracle.
  * Among methods that control, the best has the highest mean recall over the seven habits with 10% bots, and the run
    passes only when that recall is within 3 points of the oracle in both directions.
Reported beside the rule. Reviews used by seq and sequb (mean, 90th percentile, share that hit the budget) per bot share.
Both sites were used to choose the model, so a pass gives a candidate and not a shipped change.

usage: SEEDS=20 python training/sequential.py [folder with shop.csv.gz library.csv.gz study.csv.gz]
"""
import json, os, sys, time, zlib
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from review import ALPHA, strata, spread, draw, estimate, limit_from, adapt, trimmed  # noqa: E402

SEEDS = int(os.environ.get("SEEDS", 20))
N = 20000
BOTS = (0.0, 0.02, 0.1, 0.3)
PILOT, BATCH, PRECISION = 50, 50, 0.3
METHODS = ("fixed", "trim2000", "adapt200", "adapt500", "isw200", "seq3000", "sequb3000", "oracle")
BAND = (0.00033, 0.003)


def careful(cuts, drawn, bot):
    """Point estimate of ordinary visits above every rank, its standard error with a half-count share, and the total."""
    n = cuts[-1][1]; above = np.zeros(n + 1); var = np.zeros(n + 1); total = 0.0
    for (a, b), d in zip(cuts, drawn):
        size = b - a
        if len(d) == 0:
            above += np.clip(np.arange(n + 1) - a, 0, size); total += size; continue
        m = len(d); ordinary = d[~bot[d]]
        c = np.searchsorted(ordinary, np.arange(n + 1), side="left")
        above += size * c / m
        p = (c + 0.5) / (m + 1)
        # ranks below the stratum have no ordinary visits of it above them, so they carry no variance from it
        inside = np.arange(n + 1) > a
        var += np.where(inside, size ** 2 * (size - m) / max(size - 1, 1) * p * (1 - p) / m, 0.0)
        total += size * len(ordinary) / m
    return above, np.sqrt(var), max(total, 1.0)


def neyman(cuts, drawn, bot, r1, m):
    """Where the next m reviews go, as adapt in E3d. Strata that start above twice the limit rank, size times spread."""
    sizes = np.array([b - a for a, b in cuts])
    use = np.array([a < 2 * max(r1, 1) for a, b in cuts])
    sd = np.array([np.sqrt(((~bot[d]).sum() + .5) / (len(d) + 1) * ((bot[d]).sum() + .5) / (len(d) + 1)) for d in drawn])
    weight = np.where(use, sizes * sd, 0.0)
    room = sizes - np.array([len(d) for d in drawn]); take = np.zeros(len(cuts), int); left = m
    while left > 0 and (weight * (room - take > 0)).sum() > 0:
        w = weight * (room - take > 0); share = w / w.sum()
        add = np.minimum(np.floor(share * left).astype(int), room - take)
        if add.sum() == 0: add[int(np.argmax(w))] = 1
        take += add; left -= int(add.sum())
    return take


def sequential(ref, is_bot, cap, rng, lean=0.0):
    """Returns the limit and the number of reviews used."""
    o = np.argsort(-ref); s = ref[o]; bot = is_bot[o]; cuts = strata(len(ref))
    drawn = draw(rng, cuts, spread([b - a for a, b in cuts], PILOT))
    while True:
        above, se, total = careful(cuts, drawn, bot)
        allowed = ALPHA * total
        _, r = limit_from(s, above + lean * se, total)
        used = sum(len(d) for d in drawn)
        if se[r] <= PRECISION * allowed or used >= cap: break
        take = neyman(cuts, drawn, bot, r, min(BATCH, cap - used))
        if take.sum() == 0: break
        drawn = draw(rng, cuts, take, drawn)
    return limit_from(s, above + lean * se, total)[0], used


def isw(ref, is_bot, m, rng):
    """adapt200 with importance sampling inside each stratum for the reviews after the pilot (with replacement)."""
    o = np.argsort(-ref); s = ref[o]; bot = is_bot[o]; cuts = strata(len(ref)); n = len(ref)
    pilot = draw(rng, cuts, spread([b - a for a, b in cuts], m // 4))
    above, total = estimate(cuts, pilot, bot)
    _, r1 = limit_from(s, above, total)
    take = neyman(cuts, pilot, bot, r1, m - sum(len(d) for d in pilot))
    est = np.zeros(n + 1); tot = 0.0
    for (a, b), d, k in zip(cuts, pilot, take):
        size = b - a; m1 = len(d)
        # pilot part, uniform without replacement, written as a count of ordinary visits above every rank
        h1 = np.zeros(n + 1); t1 = 0.0
        if m1:
            ordinary = d[~bot[d]]; c = np.searchsorted(ordinary, np.arange(n + 1), side="left"); h1 = size * c / m1; t1 = size * len(ordinary) / m1
        if k == 0:
            if m1 == 0: h1 = np.clip(np.arange(n + 1) - a, 0, size).astype(float); t1 = size
            est += h1; tot += t1; continue
        tilt = np.arange(1, size + 1, dtype=float); tilt /= tilt.sum()
        q = np.sqrt(tilt * (1.0 / size)); q /= q.sum()  # geometric middle of tilted and uniform
        j = rng.choice(size, int(k), p=q)
        w = np.where(~bot[a + j], 1.0 / q[j], 0.0)
        h2 = np.zeros(n + 2); np.add.at(h2, a + j + 1, w); h2 = np.cumsum(h2)[: n + 1] / k
        t2 = w.sum() / k
        est += (m1 * h1 + k * h2) / (m1 + k); tot += (m1 * t1 + k * t2) / (m1 + k)
    return limit_from(s, est, max(tot, 1.0))[0]


def decide(summ, methods):
    out = {}
    for m in methods:
        ok = True
        for c in summ.values():
            for b in ("0.0", "0.02", "0.1"):
                ok &= BAND[0] <= c[b][m]["false_alarms"][0] <= BAND[1]
            ok &= c["0.1"][m]["in_band"] >= 0.8
            ok &= c["0.3"][m]["false_alarms"][0] <= BAND[1]
            ok &= c["0.3"]["oracle"]["macro"][0] - c["0.3"][m]["macro"][0] <= 0.10
        gap = [c["0.1"]["oracle"]["macro"][0] - c["0.1"][m]["macro"][0] for c in summ.values()]
        recall = float(np.mean([c["0.1"][m]["macro"][0] for c in summ.values()]))
        out[m] = {"controls": bool(ok), "recall_at_10pct_bots": recall, "gap_to_oracle": [float(g) for g in gap],
                  "within_3_points": bool(max(gap) <= 0.03), "in_band_at_10pct": [c["0.1"][m]["in_band"] for c in summ.values()]}
    good = [m for m in methods if out[m]["controls"]]
    out["best"] = max(good, key=lambda m: out[m]["recall_at_10pct_bots"]) if good else None
    out["passes"] = bool(out["best"] and out[out["best"]]["within_3_points"])
    return out


if __name__ == "__main__":
    from sklearn.model_selection import GroupKFold
    from train import load, compared, SHARES, CAREFUL  # noqa: E402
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
    res = {"seeds": SEEDS, "size": N, "bots": BOTS, "alpha": ALPHA, "pilot": PILOT, "batch": BATCH, "precision": PRECISION, "directions": {}}
    summ_all = {}
    for here, there in (("shop", "library"), ("library", "shop")):
        tr = d[site[here]].reset_index(drop=True); xtr = X[site[here]]
        te = d[site[there]].reset_index(drop=True); xte = rel[site[there]]
        folds = list(GroupKFold(3).split(tr, groups=tr.group))
        runs = []
        for k in range(SEEDS):
            seed = 1000 + k; o = np.zeros(len(tr))
            for a, b in folds: o[b] = fit(tr.iloc[a], xtr[a], seed).predict(xtr[b], raw_score=True)
            raw = fit(tr, xtr, seed).predict(xte, raw_score=True)
            t = tails(tr, o)
            grid = np.linspace(t[0], t[-1] + 3 * (t[-1] - t[-3]), 200001); src_limit = float(grid[np.argmax(score(t, grid) >= CAREFUL)])
            v, info = per_visit(te, raw)
            key = np.array([zlib.crc32(f"{seed}/{x}".encode()) % 2 for x in info.index])
            lab, fam, plan = info.label.to_numpy(), info.family.to_numpy(), info.plan.to_numpy()
            ip = np.flatnonzero((lab == 0) & (key == 0)); ib = np.flatnonzero((fam == "composed") & (key == 0))
            ev_p = v[(lab == 0) & (key == 1)]
            ev_b = {x: v[(fam == "composed") & (plan == x) & (key == 1)] for x in sorted(set(plan[fam == "composed"]))}
            rng = np.random.default_rng(seed)
            run = {"seed": seed, "eval_people": int(len(ev_p)), "cells": {}}
            for share in BOTS:
                nb = int(round(N * share)); np_ = N - nb
                idx = np.r_[rng.choice(ip, np_, replace=np_ > len(ip)), rng.choice(ib, nb, replace=nb > len(ib)) if nb else np.array([], int)].astype(int)
                ref = v[idx]; is_bot = np.r_[np.zeros(np_, bool), np.ones(nb, bool)]
                seq_lim, seq_used = sequential(ref, is_bot, 3000, rng)
                ub_lim, ub_used = sequential(ref, is_bot, 3000, rng, lean=1.0)
                lim = {"fixed": src_limit, "trim2000": trimmed(ref, is_bot, 2000), "adapt200": adapt(ref, is_bot, 200, rng),
                       "adapt500": adapt(ref, is_bot, 500, rng), "isw200": isw(ref, is_bot, 200, rng),
                       "seq3000": seq_lim, "sequb3000": ub_lim, "oracle": float(np.quantile(ev_p, 1 - ALPHA))}
                cell = {m: dict(measure(lim[m], ev_p, ev_b), limit=float(lim[m])) for m in METHODS}
                cell["seq3000"]["reviews"] = int(seq_used); cell["sequb3000"]["reviews"] = int(ub_used)
                run["cells"][str(share)] = cell
            runs.append(run)
            print(f"{here} to {there}, seed {seed} done after {time.time() - t0:.0f}s", flush=True)
        summ = {}
        for share in BOTS:
            c = {}
            for m in METHODS:
                rs = [r["cells"][str(share)][m] for r in runs]
                c[m] = {"false_alarms": mean_sd([r["false_alarms"] for r in rs]), "macro": mean_sd([r["macro"] for r in rs]),
                        "in_band": float(np.mean([BAND[0] <= r["false_alarms"] <= BAND[1] for r in rs])),
                        "kinds": {x: mean_sd([r["kinds"][x] for r in rs]) for x in rs[0]["kinds"]}}
                if "reviews" in rs[0]:
                    u = np.array([r["reviews"] for r in rs])
                    c[m]["reviews"] = {"mean": float(u.mean()), "p90": float(np.quantile(u, .9)), "hit_cap": float((u >= 3000).mean())}
            summ[str(share)] = c
        summ_all[f"{here}_to_{there}"] = summ
        res["directions"][f"{here}_to_{there}"] = {"summary": summ, "runs": runs}
        print(f"\nlearned on the {here}, tested on the {there}")
        for share in BOTS:
            c = summ[str(share)]
            line = "  ".join(f"{m} {100 * c[m]['false_alarms'][0]:.3f}%({100 * c[m]['false_alarms'][1]:.3f}) in {c[m]['in_band']:.2f} / {c[m]['macro'][0]:.3f}" for m in METHODS)
            print(f"  bots {share:4.2f}  {line}", flush=True)
            print(f"            reviews seq {c['seq3000']['reviews']}  sequb {c['sequb3000']['reviews']}", flush=True)
    res["decision"] = decide(summ_all, METHODS[:-1])
    res["minutes"] = round((time.time() - t0) / 60, 1)
    os.makedirs("out", exist_ok=True); json.dump(res, open("out/sequential.json", "w"), indent=1)
    print("\nRESULT " + json.dumps(res["decision"]))
