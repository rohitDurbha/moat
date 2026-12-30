# E3e. Reviewing in batches until the limit is known well enough

Run on 30 December 2026 in the workflow [`experiment.yml`](../../.github/workflows/experiment.yml) with [`training/sequential.py`](../../training/sequential.py) (Actions run 52823084543, 29 minutes, 20 seeds). The prepared data from 16 December had expired, so the prepare workflow was run again first (run 52822270170) on the same code. It produced the same number of page loads, shapes and starting pages at both sites, and the baselines below match E3b and E3d closely. The full numbers for every seed are in [`e3e-sequential-review.json`](e3e-sequential-review.json).

## Why this was run

Experiment [E3d](e3d-stratified-review.md) showed that reviews drawn from strata of the score ranking give an unbiased count of the ordinary visits above each candidate limit. One site's limit still swung widely, because about twenty ordinary visits hide among one to three thousand caught bots above an honest limit. A fixed budget of 200 reviews finds only a handful of them, and a stratum where none turns up reads as zero, so the errors all ran loose. This run tests two answers to that finding. The first keeps reviewing in batches until the estimate is precise enough. The second keeps 200 reviews and draws them inside each stratum where ordinary visits are thought to be more common.

## What was read first

* Zrnic and Candes, "Active Statistical Inference" (ICML 2024, arXiv 2403.03208). Labels are drawn with a probability that follows the model's uncertainty, and each label is weighted by one over that probability so the estimate stays unbiased.
* Li, Zrnic and Candes, "Robust Sampling for Active Statistical Inference" (arXiv 2511.08991). Plain active sampling can give wider intervals than uniform sampling when the uncertainty scores are poor. The fix mixes the active rule with uniform sampling, which is the half and half geometric mix used here.
* Poms and others, "Low-Shot Validation" (ICCV 2021, arXiv 2109.05720). Importance sampling from calibrated scores cut the labels needed by up to ten times. Calibration alone was no better than uniform sampling below about 100 labels.
* Marchant and Rubinstein, "Needle in a Haystack" (KDD 2021, arXiv 2006.06963). Adaptive importance sampling with a floor on every probability helps on most but not all of their tests, and its intervals hold only for large samples.
* Waudby-Smith and Ramdas, "Confidence sequences for sampling without replacement" (NeurIPS 2020, arXiv 2006.04347). Their intervals stay valid at any stopping time, but only for uniform draws from one population. They do not cover strata or importance weights, so the stopping rule here is a practical rule and carries no exact guarantee.

## Design, fixed before the run

* The model, both directions, the hash split of the new site into a reference half and an evaluation half, and the bot shares of 0%, 2%, 10% and 30% are as in E3d. Only the reference size of 20,000 visits was run, since the rule reads only that size. The seeds are 1000 to 1019.
* seq3000 starts with 50 reviews spread evenly over the strata. It then adds batches of 50, placed by the same Neyman allocation that adapt200 used, over the strata that start above twice the current limit rank. After each batch it computes the limit and the standard error of the ordinary count above that limit. The variance of each stratum uses a share of (c + 0.5) / (m + 1), so a stratum where no ordinary visit was found still counts as uncertain. Reviewing stops once the standard error is below 30% of the allowed count, or after 3,000 reviews.
* sequb3000 uses the same stopping rule and places the limit where the estimate plus one standard error reaches the allowed count, so it leans strict.
* isw200 is adapt200 from E3d, with its 150 later reviews drawn inside each stratum with a probability that rises toward the low scoring end of the stratum, mixed half and half with uniform. Each reviewed visit is weighted by one over its draw probability.
* fixed, trim2000, adapt200, adapt500 and oracle repeat the methods of E3b and E3d as the baseline.
* The rule is the E3 rule with two additions that E3b and E3d asked for. A method controls false alarms when its mean realised rate lies between 0.033% and 0.3% in both directions at 0%, 2% and 10% bots, at least 80% of its seeds land in that band at 10% bots in both directions, and at 30% bots its mean rate stays under 0.3% while its mean recall over the seven habits stays within 10 points of the oracle. The best method that controls must come within 3 points of the oracle's mean recall at 10% bots.
* The prediction written before the run was that seq3000 puts at least 80% of seeds in the band at 10% bots while using fewer than 1,000 reviews on average, that sequb3000 is in band with lower recall, and that isw200 gives no clear gain over adapt200.
* A synthetic check with two normal distributions was run on the session machine to test the code before the real data was read. No setting was changed after it.

## Results

Each cell shows the mean realised false alarm rate over 20 seeds with its standard deviation in brackets, then the share of seeds inside the band, then the mean recall over the seven habits. The evaluation half had 22,555 ordinary visits at the library and 27,431 at the shop.

| Learned on the shop, tested on the library | No bots | 2% bots | 10% bots | 30% bots |
| --- | --- | --- | --- | --- |
| fixed (shipped) | 1.441% (0.091), 0.00, 0.704 | 1.441% (0.091), 0.00, 0.704 | 1.441% (0.091), 0.00, 0.704 | 1.441% (0.091), 0.00, 0.704 |
| trim2000 | 0.111% (0.032), 1.00, 0.487 | 0.111% (0.034), 1.00, 0.487 | 0.114% (0.035), 1.00, 0.488 | 0.002% (0.003), 0.00, 0.337 |
| adapt200 | 0.111% (0.032), 1.00, 0.487 | 0.107% (0.043), 0.95, 0.483 | 0.258% (0.242), 0.70, 0.515 | 0.613% (0.650), 0.35, 0.567 |
| adapt500 | 0.111% (0.032), 1.00, 0.487 | 0.115% (0.032), 1.00, 0.490 | 0.119% (0.086), 0.85, 0.479 | 0.264% (0.219), 0.50, 0.509 |
| isw200 | 0.111% (0.038), 1.00, 0.486 | 0.137% (0.053), 1.00, 0.492 | 0.234% (0.222), 0.65, 0.508 | 0.659% (0.638), 0.30, 0.574 |
| seq3000 | 0.118% (0.032), 1.00, 0.490 | 0.122% (0.050), 1.00, 0.488 | 0.111% (0.037), 1.00, 0.486 | 0.153% (0.085), 0.90, 0.494 |
| sequb3000 | 0.065% (0.036), 0.80, 0.458 | 0.088% (0.040), 0.90, 0.474 | 0.093% (0.028), 1.00, 0.478 | 0.026% (0.044), 0.25, 0.181 |
| oracle | 0.102%, 1.00, 0.483 | 0.102%, 1.00, 0.483 | 0.102%, 1.00, 0.483 | 0.102%, 1.00, 0.483 |

| Learned on the library, tested on the shop | No bots | 2% bots | 10% bots | 30% bots |
| --- | --- | --- | --- | --- |
| fixed (shipped) | 0.071% (0.012), 1.00, 0.647 | 0.071% (0.012), 1.00, 0.647 | 0.071% (0.012), 1.00, 0.647 | 0.071% (0.012), 1.00, 0.647 |
| trim2000 | 0.101% (0.016), 1.00, 0.658 | 0.101% (0.015), 1.00, 0.659 | 0.103% (0.014), 1.00, 0.659 | 0.000% (0.001), 0.00, 0.337 |
| adapt200 | 0.101% (0.016), 1.00, 0.658 | 0.103% (0.042), 1.00, 0.658 | 0.176% (0.185), 0.70, 0.654 | 0.471% (0.521), 0.30, 0.646 |
| adapt500 | 0.101% (0.016), 1.00, 0.658 | 0.105% (0.015), 1.00, 0.659 | 0.135% (0.102), 0.85, 0.657 | 0.176% (0.157), 0.75, 0.646 |
| isw200 | 0.100% (0.016), 1.00, 0.658 | 0.108% (0.038), 1.00, 0.658 | 0.187% (0.171), 0.75, 0.657 | 0.677% (0.631), 0.25, 0.699 |
| seq3000 | 0.106% (0.022), 1.00, 0.661 | 0.098% (0.028), 1.00, 0.656 | 0.099% (0.015), 1.00, 0.658 | 0.105% (0.042), 1.00, 0.656 |
| sequb3000 | 0.058% (0.026), 0.80, 0.628 | 0.079% (0.022), 1.00, 0.648 | 0.068% (0.015), 1.00, 0.643 | 0.019% (0.027), 0.20, 0.348 |
| oracle | 0.103%, 1.00, 0.659 | 0.103%, 1.00, 0.659 | 0.103%, 1.00, 0.659 | 0.103%, 1.00, 0.659 |

### Reviews the sequential methods used

| Bots among the visits the site has met | 0% | 2% | 10% | 30% |
| --- | --- | --- | --- | --- |
| seq3000 at the library, mean and 90th percentile | 50 and 50 | 355 and 450 | 2,683 and 2,750 | 3,000 (every seed hit the cap) |
| seq3000 at the shop, mean and 90th percentile | 50 and 50 | 310 and 350 | 2,675 and 2,705 | 3,000 (every seed hit the cap) |
| sequb3000 at the library, mean and share at the cap | 50 and 0% | 238 and 0% | 2,668 and 0% | 1,115 and 35% |
| sequb3000 at the shop, mean and share at the cap | 50 and 0% | 253 and 0% | 2,328 and 0% | 1,840 and 60% |

## What the numbers say

seq3000 landed every one of its 40 seeds in the band at 10% bots, and 38 of 40 at 30% bots, with recall within about one point of the oracle in every cell. That is the first method in this series that holds the promised rate for each single site and not only on average. The stopping rule is the reason, because a site that has met many bots keeps reviewing until it has found enough ordinary visits above the limit. The price is high. At 10% bots it used about 2,700 reviews, which is more than the 2,000 that trim2000 needs, and at 30% bots it never reached its precision target before the cap of 3,000. The prediction that it would use fewer than 1,000 reviews was wrong. Its real gain over trim2000 is at 30% bots, where trim2000 became far too strict and lost a third of its recall.

adapt500 was a baseline here, but with twenty seeds it also met every part of the rule. With a fixed 500 reviews it kept the mean rate in the band at every bot share in both directions, put 85% of seeds in the band at 10% bots, and kept recall within 3 points of the oracle. Its single sites still spread more, from 0.00% to 0.29% at the library and from 0.03% to 0.43% at the shop with 10% bots. For a site that accepts a wider spread, it is about five times cheaper than seq3000.

isw200 gave no gain over adapt200, as predicted. Its share of seeds in the band at 10% bots was 0.65 and 0.75 against 0.70 and 0.70, because the position inside a stratum says almost nothing about which visits are ordinary once the model rates them all as unusual. sequb3000 leaned too strict at 30% bots, where its recall fell to 0.18 at the library and 0.35 at the shop.

With 20 seeds, adapt200 put 70% of seeds in the band at 10% bots in both directions, against two of five at the library in E3d. The E3d verdict on adapt200 stands, and its spread is now measured more precisely.

## Decision

seq3000 controls false alarms under the rule and has the highest recall among the methods that control (0.572 against 0.568 for adapt500), so the run passes. It is a candidate only. Both sites were used to choose the model, the reviews use perfect composed labels, and Moat has no way for a site owner to review visits yet, so the shipped limit stays as it is. If a review step is built, these numbers suggest offering adapt500 as the default and the sequential rule for sites that need the rate held on their own site. Eight methods were run, five of which were baselines.

## Weaknesses of the result

* The stopping rule rests on a large sample standard error, and Waudby-Smith and Ramdas show that stopping on such a rule can break an interval's coverage. Here the realised rates stayed in the band, but nothing guarantees that on a third site.
* The review is perfect, because it uses the composed labels. A person checking a few thousand visits would make mistakes and would tire.
* The bots in the reference set come from `training/compose.mjs` and are spread evenly over seven habits. A real site would see a different mix.
* The cost figures depend on the precision target of 30%, which was fixed before the run and was not tuned. A looser target would cost fewer reviews and give a wider spread.

## What comes next

This thread has shown how a site could set an honest limit, and every answer depends on a review step that Moat does not have. The bigger weakness is in the model itself. At an honest limit the library recognizes about 0.2% of bots that pause like a person and about 1% of bots that follow links on a timer. The next experiments should work on the model's signals for those two habits, judged on the first phase of the controlled study as development data and on a fresh test set.
