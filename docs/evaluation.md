# How the model was trained and tested

## The short version

The model looks at when a visitor opens pages and which pages they choose. It compares each visitor with the other visitors of the same site and answers one question, which is how unusual this visit would be for an ordinary person.

On a site that was never part of training, it recognized about 96% of the bots that watch one page and about 96% of the bots that wait and then rush to book. Those bots are put together from recorded page loads, because public data has almost none. It wrongly flagged 0.1% to 1.4% of ordinary visits on those two sites. It is poor at recognizing a bot that follows links and pauses like a person, which is the reason that Moat never relies on recognition alone.

## The data

| Source | Ordinary visits | Robots | License |
| --- | --- | --- | --- |
| [Online shop access logs, 2019](https://www.kaggle.com/datasets/eliasdabbas/web-server-access-logs) | 54,610 | 4,141 that give their name | CC0 |
| [University library access logs, 2018](https://zenodo.org/records/3477932) by Lagopoulos and Tsoumakas | 45,082 | 2,771 that give their name | CC BY 4.0 |
| [Controlled study](https://www.kaggle.com/datasets/subradeepdas02/web-bot-detection-datsset) by Iliou and others, where people and scripted browsers did the same tasks | 50 and 54 in two phases | 100 and 84 in two phases | See the source |
| Composed visits | | 16,483 | Built here from the first two |

Public data only labels robots that admit to being robots, and those behave very differently from a bot that drives a real browser. A model trained on them alone did worse than guessing on the scripted browsers in the controlled study. That left the most important kind missing, so I built it. The file [`training/compose.mjs`](../training/compose.mjs) takes page loads that real people made, keeps their images, scripts and status codes, and replays them with the habits of seven kinds of bots. **These visits are composed and not recorded**, so please read their numbers as a test of habits and not as a promise about the wild.

Nothing in the model looks at the user agent, the address, the country or `robots.txt`. The raw logs are not in this repository.

## On a site that was not in training

The model was trained on one site and tested on the other, and then the other way round. It was told nothing about which visitors of the new site were bots.

| What the bot does | Recognized at the library | Recognized at the shop |
| --- | --- | --- |
| Refreshes one page until it changes | 96% | 96% |
| Waits on a page and then books at once | 96% | 98% |
| Checks the same few pages in a loop | 87% | 85% |
| Sends the same form again and again | 94% | 94% |
| Copies every page of one kind | 65% | 80% |
| Follows links on a timer | 28% | 2% |
| Follows links and pauses like a person | 22% | 1% |
| Robots that give their name | 55% | 4% |
| **Ordinary visits wrongly flagged** | **1.43%** | **0.08%** |

Some of the ordinary visits are surely bots that nobody labeled, so the last row is closer to an upper limit.

### Why each visitor is compared with the same site

The model reads every number twice, once as it is and once as a rank among the visitors that the site has already met. Without the ranks, a limit that looks safe on one site can be far too loose on the next one. The study is a third site here, and neither version had seen it.

| Ordinary visits wrongly flagged | Library | Shop | Study |
| --- | --- | --- | --- |
| Numbers only, loose limit of 0.99 | 16.1% | 3.3% | 48.0% |
| Numbers and ranks, loose limit of 0.99 | 12.6% | 1.9% | 2.0% |
| Numbers only, strict limit of 0.999 | 1.5% | 0.1% | 2.0% |
| Numbers and ranks, strict limit of 0.999 | 1.4% | 0.1% | 0.0% |

Moat uses the strict limit everywhere, including the audit.

### When the conditions change

| Condition | Wrongly flagged, library and shop | Watches one page | Rushes to book | Goes round a list | Opens every page |
| --- | --- | --- | --- | --- | --- |
| The site has met only 100 people | 1.4% and 0.1% | 96% and 96% | 95% and 99% | 86% and 85% | 65% and 81% |
| The site has met only 300 people | 1.4% and 0.1% | 96% and 97% | 96% and 98% | 87% and 86% | 66% and 80% |
| 2% of earlier visitors were bots | 1.4% and 0.1% | 96% and 97% | 96% and 99% | 87% and 86% | 66% and 81% |
| 30% of earlier visitors were bots | 1.2% and 0.1% | 96% and 95% | 96% and 98% | 85% and 85% | 62% and 78% |
| The log has no images or scripts | 1.5% and 0.1% | 96% and 99% | 97% and 100% | 86% and 93% | 65% and 87% |
| The log has no referrers either | 1.1% and 0.2% | 96% and 97% | 94% and 98% | 88% and 90% | 58% and 78% |
| Judged within 5 requests | 0.9% and 0.0% | 78% and 34% | 85% and 46% | 29% and 13% | 40% and 17% |
| Judged within 12 requests | 1.3% and 0.0% | 88% and 68% | 88% and 79% | 66% and 37% | 56% and 44% |
| Judged within 35 requests | 1.4% and 0.0% | 93% and 87% | 92% and 91% | 80% and 67% | 61% and 65% |

## Habits that were not in training

Each habit was taken out of training completely, and the model was then tested on it at the other site.

| Habit left out | Recognized at the library | Recognized at the shop |
| --- | --- | --- |
| Refreshes one page until it changes | 94% | 77% |
| Waits on a page and then books at once | 96% | 99% |
| Checks the same few pages in a loop | 66% | 48% |
| Sends the same form again and again | 43% | 56% |
| Copies every page of one kind | 57% | 59% |
| Follows links on a timer | 1% | 1% |
| Follows links and pauses like a person | 8% | 0% |

## Simpler methods

Each method was given its best case, which is a limit that flags exactly 1% of ordinary visits on the test site.

| Method | Watches one page | Rushes to book | Goes round a list | Opens every page |
| --- | --- | --- | --- | --- |
| Requests per minute | 1% and 0% | 1% and 1% | 0% and 1% | 1% and 2% |
| Even timing | 23% and 12% | 27% and 12% | 1% and 0% | 12% and 5% |
| Asks for one page again and again | 0% and 0% | 0% and 0% | 0% and 0% | 0% and 0% |
| Logistic regression | 88% and 77% | 65% and 61% | 72% and 51% | 72% and 61% |
| Isolation forest | 29% and 35% | 16% and 17% | 16% and 29% | 4% and 14% |
| Moat at the same 1% | 95% and 99% | 95% and 99% | 83% and 96% | 56% and 92% |

## Real scripted browsers

The controlled study is the only public set I found with scripted browsers whose labels are certain. Its bots browse a small wiki the way its people do, so they are close to the hardest case. The second phase was read once, after every choice had been made.

| Second phase, study not in training | Visits | Recognized | Ranking quality (0.5 is guessing) |
| --- | --- | --- | --- |
| Advanced, with human-like mouse movements | 56 | 0% | 0.43 |
| Moderate | 28 | 0% | 0.39 |

| Second phase, first phase in training | Visits | Recognized | Ranking quality (0.5 is guessing) |
| --- | --- | --- | --- |
| Advanced, with human-like mouse movements | 56 | 36% | 0.92 |
| Moderate | 28 | 50% | 0.96 |

People wrongly flagged were 0.0% and 1.9% of 54.

In short, the model does not find a careful imitation on a site it has never seen. Once it has labeled examples from that site, it ranks such visitors well and recognizes part of them at the strict limit. A site owner who can label some visits would therefore gain a lot from training again, and that is the clearest next step for this project.

## Limits

* I compared several versions of the model on the shop and the library before choosing this one, so the numbers for those two sites are a little optimistic. Only the second phase of the study was kept aside until the end.
* The two large sites are from 2018 and 2019 and render their pages on the server. A modern single page app sends a different mix of requests, and Moat has not been tested on one yet.
* A model can be evaded by anyone who reads it. A bot that waits long and uneven times will pass, and it will also be slow, which is most of what the shared answers and the draw set out to achieve.
* Twenty or more requests give a much better result than five.
* Every rate above comes from one training seed. Fifteen seeds moved the rate for bots that pause like a person between 18% and 29% at the library, and the rate for bots that follow links on a timer between 27% and 34%. The other habits moved by less than four points. A five seed ensemble did not help. The details are in [experiment E1](experiments/e1-seed-ensemble.md).
* The strict limit is learned on the training site, and at the library it flagged 1.43% of ordinary visits instead of the promised 0.1%. With a limit set at exactly 0.1% on labelled library visits, the rate for bots that follow links on a timer fell from 31% to 1%, the rate for bots that pause like a person fell from 24% to under 1%, and the mean over the seven habits fell from 0.71 to 0.48. Three ways to set the limit on the new site without labels all failed once 2% of its visitors were bots. The details are in [experiment E3](experiments/e3-site-limits.md). A fourth way, which reweights the training site's ordinary visits toward the new site, came out ten times too strict because the two sites barely overlap. Reviewing the highest scoring visits by hand does restore an honest limit, but a site needs to review about as many visits as it has met bots, which was 2,000 of 20,000 visits when 10% were bots. The details are in [experiment E3b](experiments/e3b-weights-and-review.md). Drawing the reviews from strata across the upper part of the ranking cut that cost to about 500 reviews for a site with 10% bots, but with 200 reviews the realised rate at the library ranged from 0% to 0.31% across five seeds. The details are in [experiment E3d](experiments/e3d-stratified-review.md). Reviewing in batches of 50 until the count of ordinary visits above the limit was known to within 30% held the rate in the band for 38 of 40 seed and site pairs even with 30% bots, but it used about 2,700 reviews at 10% bots and hit its cap of 3,000 at 30% bots. A fixed budget of 500 reviews placed in the same way kept the average rate in the band at every bot share, with single sites ranging from 0.00% to 0.43% at 10% bots. The details are in [experiment E3e](experiments/e3e-sequential-review.md).
* The model does not ask whether a visitor pauses longer on the pages where other people pause longer. Two numbers that measure this, learned from each site's own visits without labels, raised the mean recall at 1% false alarms by 6 points at the library and 3 points at the shop, and lifted recall for bots that follow links on a timer at the library from 17% to 43%. At the strict 0.1% limit they gave no gain at the library and cost 2 points at the shop, so they were not added. The details are in [experiment E5](experiments/e5-dwell-coupling.md). Telling the model how many pauses stood behind each number made the strict limit worse in both directions, and every ordinary library visit above that limit turned out to have no dwell numbers at all, so they cannot help there. The details are in [experiment E5b](experiments/e5b-dwell-count.md).
* A high score is a reason to look and never a reason to refuse somebody by itself.

## Doing it again

Everything below runs on the free machines that GitHub offers. The workflow [`prepare.yml`](../.github/workflows/prepare.yml) downloads the public data and measures every visit with the same code that runs in production. The workflow [`train.yml`](../.github/workflows/train.yml) trains, tests and prints all of the numbers above. Running `node scripts/report.mjs` afterwards writes this page again from the saved results.
