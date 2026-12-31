# E5. Does a visitor pause longer where other visitors also pause longer

Run on 31 December 2026 in the workflow [`experiment.yml`](../../.github/workflows/experiment.yml) with [`training/dwell.py`](../../training/dwell.py) (Actions run 53017492321, 27 minutes, 5 seeds). The numbers come from [`training/dwell.mjs`](../../training/dwell.mjs), which the prepare workflow ran on all three data sets in run 53016929499. The full numbers for every seed are in [`e5-dwell-coupling.json`](e5-dwell-coupling.json).

## Why this was run

Experiment [E3](e3-site-limits.md) showed that at an honest 0.1% false alarm rate the model recognises almost none of the bots that follow links (0.2% of the bots that pause like a person and about 1% of the bots that follow links on a timer at the library). Every number the model reads about timing describes the pauses themselves. None of them asks whether a pause fits the page it was spent on. A person reads, so the time before the next page should follow the page, while a scripted wait is usually drawn without looking at it.

## What was read first

* Liu, White and Dumais, "Understanding Web Browsing Behaviors through Weibull Analysis of Dwell Time" (SIGIR 2010). The pause distribution of a page is a stable property of that page, and its shape changes with the kind of page.
* Seki and Yoshida, "Analysis of User Dwell Time by Category in News Application" (arXiv 1908.08690). The length of a page explains only about 8% of the variation in its median pause, so the page's own history is a better expectation than its length.
* Homma and others, "Analysis of User Dwell Time on Non-News Pages" (arXiv 1903.00213). Pauses also depend on the device and the hour, so any link between the page and one person's pauses will be weak and needs several pages to show.
* Kim and others, "Modeling Dwell Time to Predict Click-level Satisfaction" (WSDM 2014). Pause features that take the page into account carried signal that the raw pause did not.
* Choudhary and others, "What Does It Take to Detect an AI Agent?" (arXiv 2607.26935). Plain timing features added nothing once pointer events were known. Moat sees no pointer events, and the paper tested no feature that takes the page into account.
* Ali and others, "AgentShield" (arXiv 2610.41181) and Kang and others, "Whose Agent Are You?" (arXiv 2606.20910). Agents built on language models pause for as long as the model needs to read the page, which can make their pauses follow the page as well. Neither paper conditions pauses on the page.

## What the two numbers are

For every page load that is followed by another page load in the same visit, the pause is the time between the two, clamped to 0.5 seconds and 30 minutes, on a log scale. The site learns the usual log pause after every address from all of its visits, with no labels. An address with few visits is pulled toward the mean of its page shape, and a shape with few visits toward the mean of the whole site. A visit is always removed from the table before its own numbers are computed, one long scripted visit counts as at most ten pauses, and only the full view of each visit feeds the table. Phase 2 of the study never feeds it. `dwell_corr` is the correlation between a visitor's log pauses and the usual log pauses of the same pages, and `dwell_slope` is the slope of one on the other. Both need at least four pauses on pages whose usual pauses differ.

## Design, fixed before the run

* base is the shipped list of numbers. corr adds `dwell_corr`. both adds `dwell_corr` and `dwell_slope`. Every number also gets its rank among the visitors of the same site, as the shipped model does.
* Seeds 1000 to 1004, learned on the shop and tested on the library, and the other way round. The training recipe, the comparison groups and the out-of-fold limits are those of [E1](e1-seed-ensemble.md).
* The main measure is the mean recall over the seven composed habits at a limit that flags exactly 0.1% of the test site's ordinary visits, per visit and in the full view. The same measure at 1% is reported beside it, along with the recall of each habit, the realised false alarm rate at the shipped 0.999 limit, and the average precision of each habit.
* The rule says both passes only if, in both directions, its mean recall at 0.1% beats base by more than two standard deviations of the base seeds, the paired bootstrap interval of the difference (500 draws over visits) excludes zero, the recall of the bots that pause like a person at 1% rises by at least 5 points, and the realised false alarm rate at the shipped limit rises by no more than 0.2 points.
* The real scripted browsers of study phase 1 were scored by models trained on the shop and the library only. That readout is development data and is not part of the rule, but a drop of more than 0.02 in its ROC-AUC would block shipping.
* The composed bots draw their waits without looking at the page, so any gain on them is partly built in and counts as an upper bound.
* A synthetic check on the session machine tested the code before the real data was read. The cap of ten pauses per visit was added after the first synthetic check, where long scripted visits swamped the table, and before any real data was read. Nothing was changed after the real run. Two candidates were tried, corr and both.

## How often the numbers exist

This is the share of visits that have the numbers at their last snapshot, and the median correlation.

| Site | Ordinary visits | Bots that pause like a person | Bots that follow links on a timer | Mass senders | Collectors | Watchers of a list |
| --- | --- | --- | --- | --- | --- | --- |
| Library | 68%, median 0.54 | 100%, median 0.00 | 100%, median 0.00 | 61%, median 0.02 | 65%, median 0.00 | 58%, median -0.03 |
| Shop | 35%, median 0.66 | 100%, median 0.01 | 100%, median -0.01 | 43%, median 0.01 | 43%, median 0.00 | 39%, median -0.06 |

Bots that watch one page or pounce on one page never have the numbers, because every pause is spent on the same page. Most shop visits are too short to have four pauses.

## Results

Means over 5 seeds with the seed standard deviation in brackets. The library had 45,082 ordinary visits and the shop 54,610, with about 1,150 to 1,200 visits for each habit.

| Learned on the shop, tested on the library | base | corr | both |
| --- | --- | --- | --- |
| Mean recall at 0.1% | 0.481 (0.009) | 0.474 (0.009) | 0.478 (0.007) |
| Mean recall at 1% | 0.644 (0.011) | 0.664 (0.006) | 0.706 (0.009) |
| Bots that pause like a person, at 0.1% and 1% | 0.002 and 0.104 | 0.004 and 0.168 | 0.004 and 0.216 |
| Bots that follow links on a timer, at 0.1% and 1% | 0.009 and 0.168 | 0.012 and 0.216 | 0.021 and 0.428 |
| Average precision, pause like a person and follow links | 0.214 and 0.277 | 0.300 and 0.346 | 0.329 and 0.473 |
| Realised false alarms at the shipped limit | 1.440% | 1.394% | 1.425% |
| Paired 95% interval of the gain at 0.1% |  | -0.012 to -0.000 | -0.011 to 0.007 |

| Learned on the library, tested on the shop | base | corr | both |
| --- | --- | --- | --- |
| Mean recall at 0.1% | 0.656 (0.004) | 0.626 (0.009) | 0.636 (0.010) |
| Mean recall at 1% | 0.721 (0.006) | 0.740 (0.003) | 0.751 (0.006) |
| Bots that pause like a person, at 0.1% and 1% | 0.011 and 0.047 | 0.006 and 0.066 | 0.005 and 0.069 |
| Bots that follow links on a timer, at 0.1% and 1% | 0.019 and 0.158 | 0.014 and 0.205 | 0.018 and 0.276 |
| Average precision, pause like a person and follow links | 0.050 and 0.171 | 0.065 and 0.216 | 0.070 and 0.269 |
| Realised false alarms at the shipped limit | 0.077% | 0.144% | 0.143% |
| Paired 95% interval of the gain at 0.1% |  | -0.041 to -0.019 | -0.030 to -0.006 |

At 0.1% in the shop to library direction, both lost collectors and watchers of a list (0.624 to 0.528 for list watchers) and gained mass senders (0.574 to 0.668). At the shop, list watchers fell from 0.858 to 0.777.

### Study phase 1, real scripted browsers

50 people and 100 scripted browsers, models trained on the shop and the library only.

| | base | corr | both |
| --- | --- | --- | --- |
| ROC-AUC | 0.269 (0.029) | 0.359 (0.021) | 0.458 (0.027) |
| PR-AUC | 0.590 | 0.587 | 0.650 |

The median correlation was 0.53 for people, 0.44 for the advanced scripted browsers and -0.01 for the moderate ones.

## Decision

Rejected under the rule, and the shipped model is unchanged. At the strict 0.1% limit neither candidate gained in either direction, and at the shop both lost 2 points of mean recall with an interval that excludes zero. The numbers do separate people from link-following bots further down the ranking. At 1% both raised mean recall by 6 points at the library and 3 points at the shop, doubled recall for the bots that follow links on a timer at the library (0.17 to 0.43), and raised average precision for both link-following habits in both directions. The gain sits where Moat does not act. A likely reason is that the ordinary visits with the highest scores often have fewer than four pauses, so the new numbers are unknown for them, but this run did not check it. The bots that pause like a person were predicted to gain heavily at 0.1% and did not (0.002 to 0.004 at the library), so that prediction was wrong.

Study phase 1 moved the right way. The shipped numbers rank the real scripted browsers below people (ROC-AUC 0.27), and both lifted that to 0.46, which is still below chance. The advanced scripted browsers of the study already pause in step with the page almost as much as people do, which matches the warning that a careful script or a language model agent can follow the page too.

## What this means for the next experiment

* The coupling is real signal at a looser limit, so it may belong in the notice level at 0.99 or in a second stage that looks only at visits with enough pauses. A test of that needs a rule written for the notice level before the run.
* Most of the loss at 0.1% came from habits that rarely have the numbers. A version that gives the model the number of pauses as well, so it can tell an unknown value from a weak one, is the cheapest follow up.
* Any gain on the composed bots is partly built in, so study phase 1 should stay in every readout of this thread.
