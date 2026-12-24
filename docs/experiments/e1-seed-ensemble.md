# E1. Seed noise and a five seed ensemble

Run on 24 December 2026 in the workflow [`experiment.yml`](../../.github/workflows/experiment.yml) with [`training/experiment.py`](../../training/experiment.py). The training data came from the prepare run of 16 December 2026 at 12:27 UTC. The full numbers are in [`e1-seed-ensemble.json`](e1-seed-ensemble.json).

## Why this was run

Every rate in [`docs/evaluation.md`](../evaluation.md) comes from one LightGBM seed, so nobody could tell how much of a difference between two versions was real. Work on malware detection by Nguyen and others (IJCAI 2021 workshop, arXiv 2108.04081) found that small ensembles of the same model raised the true positive rate at very low false positive rates by a median of 11% relative, while AUC barely moved. This run measures the seed noise of the shipped recipe and tests whether that gain carries over to Moat.

## Design, fixed before the run

* The recipe is the one in `training/train.py`, with the same features, weights, 280 rounds and mixed comparison groups. Only the seed changes, which moves the bagging and the feature sampling.
* Fifteen seeds (1000 to 1014) were trained on one site and tested on the other, in both directions. The limits come from the training site alone, so the false alarm rate on the test site is a realised rate.
* Three ensembles were made from disjoint groups of five seeds, and each averages the raw scores before the limits are set.
* The primary metric is the mean over the seven composed habits of the share recognized at the strict limit of 0.999.
* The ensemble would count as better only if its mean beat the mean of single seeds by more than two standard deviations of the single seeds in both directions, with no more than 0.2 points more false alarms.
* The controlled study was left out completely, because its second phase was already read once.

## Results

The test site had 45,082 ordinary visits at the library and 54,610 at the shop, and each habit had between 1,140 and 1,200 composed visits.

| Learned on the shop, tested on the library | Single seed, mean | Single seed, sd | Single seed, range | Ensemble of 5, mean | Ensemble of 5, sd |
| --- | --- | --- | --- | --- | --- |
| Ordinary visits wrongly flagged | 1.455% | 0.081 | | 1.451% | 0.041 |
| Mean over habits | 0.705 | 0.008 | | 0.703 | 0.006 |
| Refreshes one page | 0.959 | 0.003 | 0.954 to 0.964 | 0.959 | 0.001 |
| Waits and then books | 0.963 | 0.004 | 0.956 to 0.970 | 0.963 | 0.004 |
| Checks a few pages in a loop | 0.874 | 0.008 | 0.854 to 0.886 | 0.871 | 0.003 |
| Sends the same form | 0.943 | 0.005 | 0.935 to 0.952 | 0.945 | 0.001 |
| Copies every page of one kind | 0.654 | 0.010 | 0.638 to 0.671 | 0.650 | 0.009 |
| Follows links on a timer | 0.307 | 0.018 | 0.274 to 0.340 | 0.303 | 0.017 |
| Follows links and pauses like a person | 0.237 | 0.029 | 0.182 to 0.291 | 0.229 | 0.009 |

| Learned on the library, tested on the shop | Single seed, mean | Single seed, sd | Single seed, range | Ensemble of 5, mean | Ensemble of 5, sd |
| --- | --- | --- | --- | --- | --- |
| Ordinary visits wrongly flagged | 0.076% | 0.010 | | 0.077% | 0.005 |
| Mean over habits | 0.648 | 0.004 | | 0.652 | 0.001 |
| Refreshes one page | 0.956 | 0.005 | 0.946 to 0.963 | 0.960 | 0.001 |
| Waits and then books | 0.986 | 0.002 | 0.983 to 0.988 | 0.989 | 0.000 |
| Checks a few pages in a loop | 0.841 | 0.011 | 0.825 to 0.864 | 0.849 | 0.003 |
| Sends the same form | 0.942 | 0.004 | 0.935 to 0.950 | 0.944 | 0.005 |
| Copies every page of one kind | 0.788 | 0.008 | 0.775 to 0.805 | 0.794 | 0.003 |
| Follows links on a timer | 0.015 | 0.002 | 0.013 to 0.018 | 0.016 | 0.001 |
| Follows links and pauses like a person | 0.009 | 0.003 | 0.003 to 0.014 | 0.010 | 0.002 |

The gain of the ensemble was minus 0.002 at the library and plus 0.003 at the shop. The thresholds of two standard deviations were 0.017 and 0.007, so the ensemble failed the rule in both directions. The paired bootstrap of each ensemble against its own first seed went either way across the three ensembles, which fits the same conclusion.

## Decision

The shipped model stays a single seed. An ensemble only makes the result steadier, and it costs five times the trees in `src/model.json` and five times the scoring time.

## What this teaches about the published numbers

* The shipped seed sits inside the spread of these fifteen seeds for every rate that was checked, so the published tables are typical draws.
* The rate for bots that pause like a person moved between 18% and 29% at the library from the seed alone. Any future claim about that habit needs several seeds and a gain of well over six points.
* The strict limit aims at 0.1% of ordinary visits, but the library saw 1.46% with a spread of only 0.08 across seeds. That gap comes from moving between sites and not from noise, so the limit learned on one site does not carry over to another. This is the most useful lead for the next experiment.
* At 0.1% the library expects about 45 false alarms from 45,082 visits, which is under the rough minimum of 100 that Nguyen and others suggest. Rates at that limit should therefore be read with care.

## Limits

The composed bots were made by `training/compose.mjs`, so these numbers test habits and not real bots in the wild. Fifteen seeds and three ensembles give a rough spread, and the ensemble spread rests on three values only. Both sites were used to choose the model before December 2026, so they count as development data.
