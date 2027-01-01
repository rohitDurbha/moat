# E5b. Does the model need to know how many pauses stand behind the dwell numbers

Run on 1 January 2027 in the workflow [`experiment.yml`](../../.github/workflows/experiment.yml) with [`training/dwellcount.py`](../../training/dwellcount.py) (Actions run 53173183370, 38 minutes, 5 seeds). The numbers come from [`training/dwell.mjs`](../../training/dwell.mjs), which the prepare workflow ran on all three data sets in run 53172697243. The full numbers for every seed are in [`e5b-dwell-count.json`](e5b-dwell-count.json).

## Why this was run

Experiment [E5](e5-dwell-coupling.md) gave the model two numbers that ask whether a visitor pauses longer on the pages where other visitors of the same site pause longer. They raised recall at a 1% false alarm rate and cost recall at the strict 0.1% limit at the shop. A correlation built from four pauses has a Fisher z standard error of one, so for most people the value is close to noise. People also lack the numbers far more often than bots that follow links. The model could see whether a number was missing, because LightGBM sends missing values down their own branch, but it could not see how many pauses stood behind a number that was present.

## What was read first

* Van Ness and others, "The Missing Indicator Method. From Low to High Dimensions" (KDD 2023, arXiv 2211.09259). Telling a model which values are missing helps when missingness depends on the label, and in their tests trees already captured most of that signal without help.
* Perez-Lebel and others, "Benchmarking missing-values approaches for predictive models on health databases" (GigaScience 2022, arXiv 2202.10580). Gradient boosted trees that handle missing values natively predicted better than careful imputation, so the dwell numbers stay missing when unknown.
* Stempfle and others, "Prediction Models That Learn to Avoid Missing Values" (arXiv 2505.03393). Boosted trees with native handling leaned on missing features for most of their predictions, which is a shortcut that can break when the share of missing values changes between sites.
* Lenz and others, "No Imputation without Representation" (arXiv 2206.14254). Missing indicators generally helped, but for single trees and random forests the gain was not significant or had no usable threshold, so the prior for a count on LightGBM was weak.

## What the new number is

`dwell_n` is the number of pauses with a known usual pause behind a visitor's `dwell_corr` and `dwell_slope` at each snapshot. It is known even when the other two are not, so a visit with two pauses has the count two and no correlation.

## Design, fixed before the run

* base is the shipped list of numbers. both is the E5 candidate. count is both plus `dwell_n`. base_n is base plus `dwell_n`, an ablation that shows what the count does by itself. Every number also gets its rank among the visitors of the same site.
* Seeds 1000 to 1004, learned on the shop and tested on the library, and the other way round, with the harness of E5 unchanged.
* The strict rule is the rule of E5 with count in place of both. It asks for a gain in mean recall at 0.1% above two base seed deviations with a paired interval above zero, a gain of 5 points for the bots that pause like a person at 1%, and a rise of no more than 0.2 points in realised false alarms at the shipped limit, in both directions.
* The notice rule is new and was applied to both and count. It asks, in both directions, for a gain in mean recall at 1% above two base seed deviations with a paired interval at 1% above zero, a paired interval at 0.1% whose lower end stays above -0.01, and the same limit on realised false alarms. Study phase 1 ROC-AUC must also stay within 0.02 of base.
* The predictions written before the run said that count would fail the strict rule, both would fail the notice rule at the shop, count would pass the notice rule with a chance of about 40%, and base_n would gain nothing.
* A synthetic check on the session machine tested the code before the real data was read, and nothing was changed after it. Two new candidates were tried, count and base_n, and both was rerun as a reference.

## How many pauses visits have

This is the median count of pauses at the last snapshot of each full view.

| Site | Ordinary visits | Bots that pause like a person | Bots that follow links on a timer | Collectors | Watchers of a list |
| --- | --- | --- | --- | --- | --- |
| Library | 12 | 26 | 37 | 77 | 65 |
| Shop | 2 | 27 | 38 | 77 | 63 |
| Study phase 1 | 11 for people | 12.5 for advanced scripted browsers | 11 for moderate ones | | |

The composed bots have the same counts at both sites, because they are built the same way, while ordinary visits at the shop are six times shorter than at the library.

## Results

Means over 5 seeds with the seed standard deviation in brackets. base and both reproduced every published E5 number at three decimals.

| Learned on the shop, tested on the library | base | both | count | base_n |
| --- | --- | --- | --- | --- |
| Mean recall at 0.1% | 0.481 (0.009) | 0.478 (0.007) | 0.459 (0.019) | 0.468 (0.012) |
| Mean recall at 1% | 0.644 (0.011) | 0.706 (0.009) | 0.694 (0.007) | 0.633 (0.009) |
| Paired 95% interval against base at 0.1% | | -0.011 to 0.007 | -0.027 to -0.015 | -0.021 to -0.007 |
| Paired 95% interval against base at 1% | | 0.054 to 0.071 | 0.041 to 0.061 | -0.019 to -0.004 |
| Bots that follow links on a timer, at 1% | 0.168 | 0.428 | 0.382 | 0.134 |
| Realised false alarms at the shipped limit | 1.440% | 1.425% | 1.732% | 1.784% |

| Learned on the library, tested on the shop | base | both | count | base_n |
| --- | --- | --- | --- | --- |
| Mean recall at 0.1% | 0.656 (0.004) | 0.636 (0.010) | 0.637 (0.009) | 0.624 (0.014) |
| Mean recall at 1% | 0.721 (0.006) | 0.751 (0.006) | 0.761 (0.009) | 0.747 (0.011) |
| Paired 95% interval against base at 0.1% | | -0.029 to -0.007 | -0.027 to -0.007 | -0.046 to -0.018 |
| Paired 95% interval against base at 1% | | 0.026 to 0.033 | 0.035 to 0.044 | 0.023 to 0.030 |
| Bots that follow links on a timer, at 1% | 0.158 | 0.276 | 0.329 | 0.255 |
| Realised false alarms at the shipped limit | 0.077% | 0.143% | 0.138% | 0.144% |

| Study phase 1, real scripted browsers | base | both | count | base_n |
| --- | --- | --- | --- | --- |
| ROC-AUC | 0.269 (0.029) | 0.458 (0.027) | 0.468 (0.026) | 0.226 (0.043) |
| PR-AUC | 0.590 | 0.650 | 0.638 | 0.558 |

### Who sits at the top among ordinary visits

E5 guessed that the ordinary visits with the highest scores lack the dwell numbers. This run measured it with the base model.

| Test site | All ordinary visits without the numbers | Above the 0.1% limit | Above the 1% limit |
| --- | --- | --- | --- |
| Library | 32% | 45 of 45 (100%) | 59% |
| Shop | 65% | 4 of 54 (7%) | 60% |

## Decision

Rejected under both rules, and the shipped model is unchanged. count lost about 2 points of mean recall at 0.1% in both directions with intervals that exclude zero, and it raised realised false alarms at the library from 1.44% to 1.73%. Under the notice rule both and count gained at 1% in both directions, but neither kept the strict limit whole, and at the library both missed the notice rule only because the lower end of its interval at 0.1% was -0.011. The count by itself hurt at 0.1% in both directions.

Three of the four predictions held. count failed the strict rule, both failed the notice rule at the shop, and count did not pass the notice rule. base_n was predicted to do nothing, and it did harm at 0.1% and at the library at 1%, which points to a shortcut that does not travel between sites. Ordinary visits at the shop have a median of two pauses against twelve at the library, while the composed bots have the same counts at both sites, so a model that learns what a normal count looks like on one site is wrong about the other.

The guess from E5 held at the library and failed at the shop. Every ordinary visit above the strict library limit lacks the numbers, so no dwell number can help there, whatever the model is told about it. At the shop almost all of them have the numbers, so the loss at the shop comes from people whose pauses do not follow the page, which a count cannot fix.

## What this means for the next experiment

* The dwell numbers help at the notice level and cannot help at the strict library limit, because the people at the top of that ranking have no numbers at all. The natural next test keeps the shipped model for the strict decision and uses a second model with the dwell numbers only for the notice level, which leaves the strict limit unchanged by construction and costs twice the trees.
* The ordinary shop visits at the top that do have the numbers deserve a closer look, since they are what both and count lose to at 0.1%.
* Counts that differ between sites should enter the model only as ranks among the visitors of the same site, or not at all.
