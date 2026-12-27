# E3b and E3c. A weighted limit and a review budget for an unseen site

Run on 27 December 2026 in the workflow [`experiment.yml`](../../.github/workflows/experiment.yml) with [`training/weights.py`](../../training/weights.py) (Actions run 52151413150, 7.0 minutes). The training data came from the prepare run of 16 December 2026 at 12:27 UTC, the same data as E1 and E3. The full numbers are in [`e3b-weights-and-review.json`](e3b-weights-and-review.json).

## Why this was run

Experiment [E3](e3-site-limits.md) showed that the strict limit learned on the shop flags 1.43% of ordinary visits at the library, and that every label-free way of moving the limit with the new site's own visitors breaks once 2% of those visitors are bots. This run tests the two remaining ideas from E3. The first reweights the training site's ordinary visits toward the new site, so that bots on the new site can only nudge the weights. The second asks how many of its highest scoring visits a site would have to review by hand before the plain quantile works again.

## What was read first

* Tibshirani, Barber, Candès and Ramdas, "Conformal prediction under covariate shift" (NeurIPS 2019, arXiv 1904.06019), the source of the weighted limit.
* Bashari, Sesia and Romano, "Robust Conformal Outlier Detection under Contaminated Reference Data" (ICML 2025, arXiv 2502.04807), the source of Label-Trim.
* Mahmoudi and Liu, "Recalibrating Prompt-Injection Guards from Unlabelled Traffic" (arXiv 2612.31553). Under a large shift their weighted conformal limit missed its target in 172 of 960 cells, and a review budget was the only defence that held against a strategic attacker.
* Moussa, "Auditing conformal prediction under distribution shift" (International Journal of Data Science and Analytics, 2027). On a real later year, estimated weights moved coverage from 0.568 to only 0.594, while a few thousand labels brought it to 0.884. The weight clipping to the range from 1/20 to 20 in this run follows that paper.
* Park, Dobriban, Lee and Bastani, "PAC Prediction Sets Under Covariate Shift" (ICLR 2022), and Pournaderi and Xiang, "Training-Conditional Coverage Bounds under Covariate Shift" (TMLR 2026). Large weights shrink the useful sample, and the guarantees at a rate of one in a thousand are too loose to rely on.

## Design, fixed before the run

* The model, the five seeds (1000 to 1004), both directions, the split of the new site into a reference half and an evaluation half, the reference sizes of 2,000 and 20,000 visits and the bot shares of 0%, 2%, 10% and 30% are all exactly as in E3. The fixed, quantile and oracle limits were run again in the same session as the baseline, and they match E3 to the third decimal.
* The weighted limit trains a gradient boosted classifier to tell the training site's ordinary visits from the new site's reference visits, using the twenty timing and page features of the last row of each full visit. The classifier is cross-fitted in five folds. Its odds, scaled for the two sample sizes and clipped to the range from 1/20 to 20, weight the training site's ordinary visits, and the limit is their weighted 99.9th percentile with one extra mean weight for the new visit.
* The review limits (trim100, trim500 and trim2000) take the 100, 500 or 2,000 highest scoring reference visits, remove the ones that are bots, and then take the 99.9th percentile of what is left. In a real deployment the removal would be done by a person who checks each of those visits.
* The rule is the E3 rule. A method controls false alarms when its mean realised rate lies between 0.033% and 0.3% in both directions for 0%, 2% and 10% bots with 20,000 reference visits, and stays under 0.3% with 30% bots. The best method that controls must come within 3 points of the oracle's mean recall with 10% bots.
* The prediction written before the run was that the weighted limit fails, that trim100 fails with 10% bots and that trim2000 passes.

## Results

Each cell shows the mean realised false alarm rate and the mean recall over the seven habits, over five seeds, with 20,000 reference visits. The evaluation half had 22,555 ordinary visits at the library and 27,431 at the shop.

| Learned on the shop, tested on the library | No bots | 2% bots | 10% bots | 30% bots |
| --- | --- | --- | --- | --- |
| fixed | 1.425% and 0.705 | 1.425% and 0.705 | 1.425% and 0.705 | 1.425% and 0.705 |
| quantile | 0.098% and 0.477 | 0.000% and 0.053 | 0.000% and 0.010 | 0.000% and 0.005 |
| weighted | 0.009% and 0.366 | 0.009% and 0.366 | 0.009% and 0.366 | 0.009% and 0.366 |
| trim100 | 0.098% and 0.477 | 0.000% and 0.310 | 0.000% and 0.062 | 0.000% and 0.021 |
| trim500 | 0.098% and 0.477 | 0.105% and 0.480 | 0.000% and 0.259 | 0.000% and 0.092 |
| trim2000 | 0.098% and 0.477 | 0.105% and 0.480 | 0.103% and 0.479 | 0.001% and 0.336 |
| oracle | 0.102% and 0.482 | 0.102% and 0.482 | 0.102% and 0.482 | 0.102% and 0.482 |

| Learned on the library, tested on the shop | No bots | 2% bots | 10% bots | 30% bots |
| --- | --- | --- | --- | --- |
| fixed | 0.072% and 0.648 | 0.072% and 0.648 | 0.072% and 0.648 | 0.072% and 0.648 |
| quantile | 0.094% and 0.656 | 0.000% and 0.056 | 0.000% and 0.009 | 0.000% and 0.003 |
| weighted | 0.099% and 0.658 | 0.031% and 0.580 | 0.024% and 0.555 | 0.020% and 0.532 |
| trim100 | 0.094% and 0.656 | 0.000% and 0.292 | 0.000% and 0.059 | 0.000% and 0.020 |
| trim500 | 0.094% and 0.656 | 0.097% and 0.657 | 0.000% and 0.269 | 0.000% and 0.085 |
| trim2000 | 0.094% and 0.656 | 0.097% and 0.656 | 0.096% and 0.657 | 0.000% and 0.342 |
| oracle | 0.103% and 0.659 | 0.103% and 0.659 | 0.103% and 0.659 | 0.103% and 0.659 |

With 10% bots, trim2000 realised 0.103% (standard deviation 0.037) at the library and 0.096% (standard deviation 0.019) at the shop. Its mean recall was 0.479 and 0.657, against 0.482 and 0.659 for the oracle. The recall for each habit was within one point of the oracle in both directions.

### Why the weighted limit failed

The classifier told the two sites apart with an area under the curve of 0.98 in both directions. Between 55% and 64% of the training site's ordinary visits sat at the lowest clipped weight, and the effective sample size was about 3,300 of 54,610 visits from the shop and about 2,800 of 45,082 from the library. At a rate of one in a thousand, the limit therefore rested on about three effective visits. The limit came out far too strict (0.009% at the library and 0.02% to 0.03% at the shop with bots), which cost 12 and 10 points of recall against the oracle. The same failure appears in Mahmoudi and Liu and in Moussa when two distributions barely overlap.

### How many visits a site would have to review

The run also measured every budget on a fixed grid of 0, 20, 50, 100, 200, 500, 1,000, 2,000 and 5,000 reviewed visits out of 20,000. The table gives the smallest budget whose mean realised rate lies in the band from 0.033% to 0.3% in both directions.

| Bots among the visits the site has met | 0% | 2% | 10% | 30% |
| --- | --- | --- | --- | --- |
| Bots in 20,000 reference visits | 0 | 400 | 2,000 | 6,000 |
| Smallest review budget that worked | 0 | 500 | 2,000 | 5,000 |

The budget grows with the number of bots, and it comes out close to that number. Reviewing a few dozen visits does not help at all, because the bots that Moat catches fill the top of the list and a short review only reaches the first of them. A site with 10% bots among 20,000 visits would have to check about 2,000 visits by hand, which is a heavy cost for a small site.

## Decision

trim2000 is the only method that passed the rule, and it came within 0.3 points of the oracle in both directions. The prediction written before the run held for all three variants. Both sites were used to choose the model before December 2026, so this is a candidate and not a shipped change. Moat does not yet have a way for a site owner to review visits, and the shipped limit stays as it is. The weighted limit is rejected. Six variants were tried in this run, three of which were rerun baselines from E3.

## Weaknesses of the result

* The rule only asks that the rate stays under 0.3% with 30% bots. trim2000 met that with a rate near zero, but its recall fell to 0.34 at both sites, so 2,000 reviews are not enough when bots are common.
* The bots in the reference set are composed by `training/compose.mjs` and are spread evenly over seven habits. A real site would see a different mix, and a strategic attacker could flood the list with low scoring visits to move the limit, which Mahmoudi and Liu show for Label-Trim.
* The review here is perfect, because it uses the composed labels. A person checking visits by hand would make mistakes.

## What comes next

The budget table says that a site needs labels roughly in proportion to the bots it has met, so the cheaper path is fewer labels used better. The next experiment should spend a fixed budget of about 200 reviews on a sample of visits near the candidate limit, and not only on the top of the list, and should then fit the limit from the labelled sample with an exact binomial bound in the style of Moussa.
