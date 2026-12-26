# E3. Setting the strict limit on an unseen site

Run on 26 December 2026 in the workflow [`experiment.yml`](../../.github/workflows/experiment.yml) with [`training/limits.py`](../../training/limits.py) (Actions run 51997143468, 5.3 minutes). The training data came from the prepare run of 16 December 2026 at 12:27 UTC. The full numbers are in [`e3-site-limits.json`](e3-site-limits.json).

## Why this was run

The strict limit promises that about one ordinary visit in a thousand is flagged. Experiment E1 showed that a limit learned on the shop flags 1.46% of ordinary visits at the library, which is fourteen times the promise, and that the gap comes from the move between sites and not from seed noise. This run asks whether the limit can be moved with the visitors that the new site has already met, without any labels.

## What was read first

* Bashari, Sesia and Romano, "Robust Conformal Outlier Detection under Contaminated Reference Data" (ICML 2025, arXiv 2502.04807). Outliers mixed into the reference set make a quantile limit stricter than intended and cost power, and trimming the top scores without labels breaks the guarantee.
* Bates, Candès, Lei, Romano and Sesia, "Testing for outliers with conformal p-values" (Annals of Statistics 2023, arXiv 2104.08279). The realised rate for one reference set follows a Beta law, so a limit at one in a thousand needs many thousands of reference visits.
* Choi, "Adapt to the Light, Not to the Defects" (arXiv 2612.09701). The threshold is moved by the gap between low quantiles of the new stream and of clean source scores, and even this misses its nominal rate after a real change.
* Tibshirani, Barber, Candès and Ramdas, "Conformal prediction under covariate shift" (NeurIPS 2019, arXiv 1904.06019), Barber, Candès, Ramdas and Tibshirani, "Conformal prediction beyond exchangeability" (Annals of Statistics 2023, arXiv 2202.13415), and Garg and others, "Leveraging Unlabeled Data to Predict Out-of-Distribution Performance" (ICLR 2022, arXiv 2201.04234). A limit carried from one distribution to another keeps no guarantee, and the loss grows with the distance between them.

## Design, fixed before the run

* The model is the recipe in `training/train.py` with five seeds (1000 to 1004), trained on one site and tested on the other, in both directions.
* The visits of the test site are split by a hash into a reference half, which plays the visitors that the site has already met, and an evaluation half, which is only measured. Each seed redraws the split.
* The reference set holds 2,000 or 20,000 visits, and 0%, 2%, 10% or 30% of them are composed bots from the reference half.
* Five limits were compared. The first is the shipped limit from the training site (fixed). The second is the 99.9th percentile of the reference set (quantile). The third moves the shipped limit by the gap between the two medians (shift50). The fourth keeps the shipped distance from the median and scales it by the spread from the 50th to the 90th percentile (locscale). The last is the 99.9th percentile of labelled ordinary visits in the evaluation half (oracle), which no real site would have.
* A method controls false alarms when its mean realised rate lies between 0.033% and 0.3% in both directions for 0%, 2% and 10% bots with 20,000 reference visits, and stays under 0.3% with 30% bots. The best method that controls must also come within 3 points of the oracle's recall with 10% bots.

## Results

The evaluation half had 22,555 ordinary visits at the library and 27,431 at the shop, and between 547 and 618 composed visits for each habit. Each cell shows the mean realised false alarm rate and the mean recall over the seven habits, over five seeds. The full table with standard deviations is in the JSON file.

| Learned on the shop, tested on the library, 20,000 reference visits | No bots | 2% bots | 10% bots | 30% bots |
| --- | --- | --- | --- | --- |
| fixed | 1.425% and 0.705 | 1.425% and 0.705 | 1.425% and 0.705 | 1.425% and 0.705 |
| quantile | 0.098% and 0.477 | 0.000% and 0.053 | 0.000% and 0.010 | 0.000% and 0.005 |
| shift50 | 0.005% and 0.361 | 0.004% and 0.354 | 0.001% and 0.321 | 0.000% and 0.221 |
| locscale | 0.105% and 0.473 | 0.019% and 0.412 | 0.000% and 0.000 | 0.000% and 0.000 |
| oracle | 0.102% and 0.482 | 0.102% and 0.482 | 0.102% and 0.482 | 0.102% and 0.482 |

| Learned on the library, tested on the shop, 20,000 reference visits | No bots | 2% bots | 10% bots | 30% bots |
| --- | --- | --- | --- | --- |
| fixed | 0.072% and 0.648 | 0.072% and 0.648 | 0.072% and 0.648 | 0.072% and 0.648 |
| quantile | 0.094% and 0.656 | 0.000% and 0.056 | 0.000% and 0.009 | 0.000% and 0.003 |
| shift50 | 0.035% and 0.598 | 0.035% and 0.596 | 0.035% and 0.595 | 0.009% and 0.461 |
| locscale | 0.000% and 0.043 | 0.000% and 0.015 | 0.000% and 0.000 | 0.000% and 0.000 |
| oracle | 0.103% and 0.659 | 0.103% and 0.659 | 0.103% and 0.659 | 0.103% and 0.659 |

With 2,000 clean reference visits the quantile limit realised 0.104% with a standard deviation of 0.080 at the library and 0.166% with a standard deviation of 0.199 at the shop, which is the spread that Bates and others predict.

## Decision

No method passed, so the shipped limit stays as it is. The quantile limit is exact when the reference set is clean, and it collapses as soon as 2% of the reference visits are bots, because the bots that Moat catches fill the top tenth of a percent and push the limit far above them. That is the effect Bashari and others describe. Moving the median overcorrects at the library and falls short at the shop, so the change between sites is not a simple shift. The spread ratio breaks down at the shop and under any bots. Four variants were tried in total, plus the oracle.

## What this teaches about the published numbers

At the library, an honest strict limit of 0.1% recognizes far fewer bots than the published table suggests.

| Habit, learned on the shop, tested on the library | Shipped limit, 1.43% false alarms | Oracle limit, 0.10% false alarms |
| --- | --- | --- |
| Refreshes one page | 0.959 | 0.906 |
| Waits and then books | 0.963 | 0.899 |
| Checks a few pages in a loop | 0.872 | 0.621 |
| Sends the same form | 0.945 | 0.580 |
| Copies every page of one kind | 0.653 | 0.354 |
| Follows links on a timer | 0.306 | 0.010 |
| Follows links and pauses like a person | 0.237 | 0.002 |

The recognition of bots that follow links at the library therefore comes almost entirely from the looser limit. At the shop the shipped limit is already close to 0.1%, and the oracle changes recall by about one point.

## What comes next

A site that can label a few of its highest scoring visits could remove those bots from the reference set before taking the quantile, which is the Label-Trim method of Bashari and others. That needs a real deployment. Without labels, the next candidate reweights the training site's ordinary visits toward the new site with a classifier that tells the two apart, following Tibshirani and others, because bots on the new site would then only shift the weights a little and would not set the limit directly.

## Limits

The composed bots were made by `training/compose.mjs`, so these numbers test habits and not real bots in the wild. Both sites were used to choose the model before December 2026, so they count as development data. The bots in the reference set were drawn evenly from the seven composed habits, and a real site would see a different mix.
