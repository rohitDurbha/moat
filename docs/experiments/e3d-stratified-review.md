# E3d. Spending 200 reviews well to set the strict limit on an unseen site

Run on 28 December 2026 in the workflow [`experiment.yml`](../../.github/workflows/experiment.yml) with [`training/review.py`](../../training/review.py) (Actions run 52345019030, 4.5 minutes). The training data came from the prepare run of 16 December 2026 at 12:27 UTC, the same data as E1, E3 and E3b. The full numbers for every seed are in [`e3d-stratified-review.json`](e3d-stratified-review.json).

## Why this was run

Experiment [E3b](e3b-weights-and-review.md) showed that reviewing the highest scoring visits restores an honest limit only when a site reviews about as many visits as it has met bots. The reason is that caught bots fill the top of the list, so a short review never reaches the ordinary visits that sit near the limit. This run asks whether the same 200 reviews can do far more when they are drawn from the whole upper part of the ranking and each reviewed visit is weighted by how many visits it stands for.

## What was read first

* Kumar and Raj, "Classifier Risk Estimation under Limited Labeling Resources" (arXiv 1607.02665). Strata built from the classifier score, and a pilot of labels followed by Neyman allocation, cut the labels needed by up to 60% in their tests. They also warn that a small pilot gives a poor allocation.
* Kossen, Farquhar, Gal and Rainforth, "Active Testing" (ICML 2021, arXiv 2103.05331). Choosing which points to label without reweighting them gives a biased estimate, which is exactly what happens when only the top of the list is reviewed.
* Marsigli and Lopez de Haro, "Label-Efficient Monitoring of Classification Models via Stratified Importance Sampling" (arXiv 2601.22326). Stratified sampling with an importance proposal gave between 1.4 and 9 times fewer labels for the same error, and the authors report cases where it lost to plain importance sampling.
* Angelopoulos and others, "Prediction-Powered Inference" (arXiv 2301.09633). Their quantile method needs many more labels than 200 at a rate of one in a thousand, so it was kept as a lead and not used.

## Design, fixed before the run

* The model, the five seeds (1000 to 1004), both directions, the reference half and evaluation half of the new site, the reference sizes of 2,000 and 20,000 visits and the bot shares of 0%, 2%, 10% and 30% are exactly as in E3 and E3b. The fixed, quantile, trim2000 and oracle limits were run again in the same session as the baseline, and they match E3b to within 0.01 points.
* The reference visits are ranked by score and cut into strata at ranks 0, 25, 50, 100, 200, 400, 800, 1,600, 3,200, 6,400 and 12,800. Reviews are drawn uniformly at random inside each stratum of the ranking. The number of ordinary visits above any rank is estimated by weighting each reviewed ordinary visit by the size of its stratum, which keeps the estimate unbiased. The limit flags the largest number of top visits whose estimated ordinary count stays within 0.1% of the estimated ordinary total.
* strat200 spreads 200 reviews evenly over the strata. strat200ub does the same and raises the estimate by 0.84 standard errors, which should make it stricter. adapt200 spends 50 reviews as a pilot, finds a first limit, and then spends the other 150 on the strata that start above twice that rank, in proportion to stratum size times the spread of the pilot's ordinary share.
* The rule is the same rule that E3 and E3b used. A method controls false alarms when its mean realised rate lies between 0.033% and 0.3% in both directions for 0%, 2% and 10% bots with 20,000 reference visits, and stays under 0.3% with 30% bots. The best method that controls must come within 3 points of the oracle's mean recall with 10% bots.
* The prediction written before the run was that strat200 controls on the mean with a wide spread over seeds, that adapt200 passes the rule, that strat200ub comes out too strict, and that trim200 fails once any bots are present.

## Results

Each cell shows the mean realised false alarm rate over five seeds, its standard deviation in brackets, and the mean recall over the seven habits, with 20,000 reference visits. The evaluation half had 22,555 ordinary visits at the library and 27,431 at the shop.

| Learned on the shop, tested on the library | No bots | 2% bots | 10% bots | 30% bots |
| --- | --- | --- | --- | --- |
| quantile | 0.099% (0.040) and 0.477 | 0.000% and 0.060 | 0.000% and 0.011 | 0.000% and 0.004 |
| trim200 | 0.099% (0.040) and 0.477 | 0.085% (0.039) and 0.470 | 0.000% and 0.114 | 0.000% and 0.037 |
| trim2000 | 0.099% (0.040) and 0.477 | 0.105% (0.035) and 0.478 | 0.106% (0.036) and 0.481 | 0.003% (0.004) and 0.338 |
| strat200 | 0.101% (0.043) and 0.478 | 0.121% (0.039) and 0.484 | 0.101% (0.141) and 0.456 | 1.809% (1.495) and 0.708 |
| strat200ub | 0.091% (0.042) and 0.472 | 0.068% (0.044) and 0.459 | 0.273% (0.287) and 0.495 | 1.548% (1.571) and 0.664 |
| adapt200 | 0.099% (0.040) and 0.477 | 0.073% (0.027) and 0.464 | 0.137% (0.134) and 0.474 | 0.972% (0.830) and 0.618 |
| oracle | 0.102% and 0.482 | 0.102% and 0.482 | 0.102% and 0.482 | 0.102% and 0.482 |

| Learned on the library, tested on the shop | No bots | 2% bots | 10% bots | 30% bots |
| --- | --- | --- | --- | --- |
| quantile | 0.097% (0.012) and 0.658 | 0.000% and 0.055 | 0.000% and 0.009 | 0.000% and 0.004 |
| trim200 | 0.097% (0.012) and 0.658 | 0.019% (0.003) and 0.528 | 0.000% and 0.110 | 0.000% and 0.037 |
| trim2000 | 0.097% (0.012) and 0.658 | 0.093% (0.024) and 0.654 | 0.111% (0.019) and 0.662 | 0.000% and 0.335 |
| strat200 | 0.098% (0.012) and 0.658 | 0.115% (0.071) and 0.651 | 0.128% (0.169) and 0.604 | 0.307% (0.214) and 0.670 |
| strat200ub | 0.094% (0.015) and 0.656 | 0.088% (0.037) and 0.645 | 0.252% (0.273) and 0.642 | 1.148% (1.513) and 0.706 |
| adapt200 | 0.097% (0.012) and 0.658 | 0.079% (0.019) and 0.649 | 0.116% (0.033) and 0.663 | 0.420% (0.299) and 0.693 |
| oracle | 0.103% and 0.659 | 0.103% and 0.659 | 0.103% and 0.659 | 0.103% and 0.659 |

With 10% bots, adapt200 came within 0.8 points of the oracle's mean recall at the library and matched it at the shop, and the recall for each habit was within three points of the oracle in both directions. It did this with one tenth of the reviews that trim2000 needed. Its mean rate stayed in the band at 0%, 2% and 10% bots in both directions, so it failed the rule only at 30% bots.

### The spread from one site to the next is the real problem

A mean over five seeds hides how far a single site can land from the target. At the library with 10% bots the five adapt200 limits realised 0.004%, 0.000%, 0.306%, 0.155% and 0.217%, so only two of the five fell inside the band. At the shop all five fell inside it (0.087% to 0.158%). With 30% bots the library limits ranged from 0.04% to 1.87%. The cause is simple arithmetic about how rare ordinary visits are near the limit. Above an honest limit there are about 20 ordinary visits mixed in with one to three thousand caught bots, so 200 reviews spread over that region find only a handful of ordinary visits, and one more or one fewer moves the limit a long way. When no ordinary visit turns up in a stratum, the estimate says there are none and the limit slides too low, which is why the errors at 30% bots are all on the loose side.

strat200ub was meant to be stricter, but its draws are independent of strat200's, and with a spread this wide the 0.84 standard error margin made no visible difference. The prediction that it would come out too strict was wrong.

### How many reviews each method needed

The run also measured strat and adapt on a fixed grid of 50, 100, 200 and 500 reviews out of 20,000 visits, each with fresh draws. The table gives the smallest budget whose mean realised rate lies in the band from 0.033% to 0.3% in both directions.

| Bots among the visits the site has met | 0% | 2% | 10% | 30% |
| --- | --- | --- | --- | --- |
| Top of the list only (trim, from E3b) | 0 | 500 | 2,000 | 5,000 |
| Strata, even spread (strat) | 50 | 50 | 200 | none up to 500 |
| Strata, pilot then Neyman (adapt) | 50 | 50 | 500 | 500 |

The fresh adapt200 draw on the grid realised 0.308% at the library with 10% bots, just outside the band, which is the same seed to seed spread showing up again. So 500 reviews is the honest figure for adapt at 10% bots, and that is still four times fewer than reviewing the top of the list.

## Decision

No method with 200 reviews controlled false alarms under the rule, so the hypothesis that adapt200 passes is rejected. trim2000 again passed, and it stays the only candidate. The shipped limit stays as it is, because Moat has no way for a site owner to review visits and both sites are development data. The run still moves the review cost a long way. With strata and a pilot, a site with 10% bots needs about 500 reviews to get an honest limit on average, against about 2,000 by reviewing the top of the list. Eight methods were run, four of which were baselines from E3b.

## Weaknesses of the result

* Five seeds are too few to judge a method whose own spread is as large as its target. The in-band share per seed is in the JSON file, and any follow-up should use at least twenty seeds.
* The review is perfect, because it uses the composed labels. A person checking a few hundred visits would make some mistakes.
* The bots in the reference set are composed by `training/compose.mjs` and are spread evenly over seven habits. A real site would see a different mix.

## What comes next

The estimate is unbiased, and the trouble is how few ordinary visits the reviews find above the limit. Two changes to the design follow directly from that finding. The first is to draw reviews in proportion to how likely each visit is to be ordinary, using the model's own score inside each stratum as the importance weight (Marsigli and Lopez de Haro), so that reviews land on the ordinary visits near the limit. The second is to stop when the estimate is not yet sure enough and ask for more reviews, so a site with many bots learns that it needs a larger budget instead of getting a loose limit.
