// Turns docs/results.json into docs/evaluation.md and the numbers on the website, so that they never disagree.
import { readFileSync, writeFileSync } from "node:fs";

const r = JSON.parse(readFileSync("docs/results.json"));
const a = r.shop_to_library, b = r.library_to_shop;
const pct = (x, d = 0) => (100 * x).toFixed(d) + "%";
const n = (x) => x.toLocaleString("en-US");
const NAMES = {
  watch_one: "Refreshes one page until it changes", watch_list: "Checks the same few pages in a loop", pounce: "Waits on a page and then books at once",
  submit: "Sends the same form again and again", sweep: "Copies every page of one kind", wander: "Follows links on a timer", imitate: "Follows links and pauses like a person", declared: "Robots that give their name",
};
const ORDER = ["watch_one", "pounce", "watch_list", "submit", "sweep", "wander", "imitate", "declared"];
const row = (cells) => `| ${cells.join(" | ")} |`;
const both = (f) => ORDER.map((k) => row([NAMES[k], ...f(k)]));
const study = (t) => Object.entries(t.kinds).map(([k, v]) => row([k.includes("advanced") ? "Advanced, with human-like mouse movements" : "Moderate", v.n, pct(v.flagged), v.auc.toFixed(2)]));
const low = (k) => Math.min(a.full.kinds[k].flagged, b.full.kinds[k].flagged);

const head = (cols) => [row(cols), row(cols.map(() => "---"))].join("\n");
writeFileSync("docs/evaluation.md", `# How the model was trained and tested

## The short version

The model looks at when a visitor opens pages and which pages they choose. It compares each visitor with the other visitors of the same site and answers one question, which is how unusual this visit would be for an ordinary person.

On a site that was never part of training, it recognized about ${pct(low("watch_one"))} of the bots that watch one page and about ${pct(low("pounce"))} of the bots that wait and then rush to book. Those bots are put together from recorded page loads, because public data has almost none. It wrongly flagged ${pct(Math.min(a.full.false_alarms, b.full.false_alarms), 1)} to ${pct(Math.max(a.full.false_alarms, b.full.false_alarms), 1)} of ordinary visits on those two sites. It is poor at recognizing a bot that follows links and pauses like a person, which is the reason that Moat never relies on recognition alone.

## The data

| Source | Ordinary visits | Robots | License |
| --- | --- | --- | --- |
| [Online shop access logs, 2019](https://www.kaggle.com/datasets/eliasdabbas/web-server-access-logs) | ${n(r.sessions["shop/people"])} | ${n(r.sessions["shop/declared"])} that give their name | CC0 |
| [University library access logs, 2018](https://zenodo.org/records/3477932) by Lagopoulos and Tsoumakas | ${n(r.sessions["library/people"])} | ${n(r.sessions["library/declared"])} that give their name | CC BY 4.0 |
| [Controlled study](https://www.kaggle.com/datasets/subradeepdas02/web-bot-detection-datsset) by Iliou and others, where people and scripted browsers did the same tasks | 50 and 54 in two phases | 100 and 84 in two phases | See the source |
| Composed visits | | ${n(r.sessions["shop/composed"] + r.sessions["library/composed"])} | Built here from the first two |

Public data only labels robots that admit to being robots, and those behave very differently from a bot that drives a real browser. A model trained on them alone did worse than guessing on the scripted browsers in the controlled study. That left the most important kind missing, so I built it. The file [\`training/compose.mjs\`](../training/compose.mjs) takes page loads that real people made, keeps their images, scripts and status codes, and replays them with the habits of seven kinds of bots. **These visits are composed and not recorded**, so please read their numbers as a test of habits and not as a promise about the wild.

Nothing in the model looks at the user agent, the address, the country or \`robots.txt\`. The raw logs are not in this repository.

## On a site that was not in training

The model was trained on one site and tested on the other, and then the other way round. It was told nothing about which visitors of the new site were bots.

${head(["What the bot does", "Recognized at the library", "Recognized at the shop"])}
${both((k) => [pct(a.full.kinds[k].flagged), pct(b.full.kinds[k].flagged)]).join("\n")}
| **Ordinary visits wrongly flagged** | **${pct(a.full.false_alarms, 2)}** | **${pct(b.full.false_alarms, 2)}** |

Some of the ordinary visits are surely bots that nobody labeled, so the last row is closer to an upper limit.

### Why each visitor is compared with the same site

The model reads every number twice, once as it is and once as a rank among the visitors that the site has already met. Without the ranks, a limit that looks safe on one site can be far too loose on the next one. The study is a third site here, and neither version had seen it.

${head(["Ordinary visits wrongly flagged", "Library", "Shop", "Study"])}
${[["false_alarms_at_99", "loose limit of 0.99"], ["false_alarms", "strict limit of 0.999"]].flatMap(([k, name]) => [["Numbers only", "without_comparison", r.study_phase1_without_comparison], ["Numbers and ranks", "full", r.study_phase1_without_study]].map(([who, key, third]) => row([`${who}, ${name}`, pct(a[key][k], 1), pct(b[key][k], 1), pct(third[k], 1)]))).join("\n")}

Moat uses the strict limit everywhere, including the audit.

### When the conditions change

${head(["Condition", "Wrongly flagged, library and shop", "Watches one page", "Rushes to book", "Goes round a list", "Opens every page"])}
${[["The site has met only 100 people", "seen_100"], ["The site has met only 300 people", "seen_300"], ["2% of earlier visitors were bots", "share_0.02"], ["30% of earlier visitors were bots", "share_0.3"], ["The log has no images or scripts", "pages"], ["The log has no referrers either", "bare"], ["Judged within 5 requests", "after_5"], ["Judged within 12 requests", "after_12"], ["Judged within 35 requests", "after_35"]].map(([name, k]) => row([name, `${pct(a[k].false_alarms, 1)} and ${pct(b[k].false_alarms, 1)}`, ...["watch_one", "pounce", "watch_list", "sweep"].map((x) => `${pct(a[k].kinds[x].flagged)} and ${pct(b[k].kinds[x].flagged)}`)])).join("\n")}

## Habits that were not in training

Each habit was taken out of training completely, and the model was then tested on it at the other site.

${head(["Habit left out", "Recognized at the library", "Recognized at the shop"])}
${ORDER.filter((k) => r.unseen_habit[k]).map((k) => row([NAMES[k], pct(r.unseen_habit[k].library.flagged), pct(r.unseen_habit[k].shop.flagged)])).join("\n")}

## Simpler methods

Each method was given its best case, which is a limit that flags exactly 1% of ordinary visits on the test site.

${head(["Method", "Watches one page", "Rushes to book", "Goes round a list", "Opens every page"])}
${Object.keys(a.baselines).map((m) => row([m[0].toUpperCase() + m.slice(1), ...["watch_one", "pounce", "watch_list", "sweep"].map((k) => `${pct(a.baselines[m][k])} and ${pct(b.baselines[m][k])}`)])).join("\n")}
| Moat at the same 1% | ${["watch_one", "pounce", "watch_list", "sweep"].map((k) => `${pct(a.full.kinds[k].at_1pct)} and ${pct(b.full.kinds[k].at_1pct)}`).join(" | ")} |

## Real scripted browsers

The controlled study is the only public set I found with scripted browsers whose labels are certain. Its bots browse a small wiki the way its people do, so they are close to the hardest case. The second phase was read once, after every choice had been made.

${r.study_phase2 ? `${head(["Second phase, study not in training", "Visits", "Recognized", "Ranking quality (0.5 is guessing)"])}
${study(r.study_phase2_without_study).join("\n")}

${head(["Second phase, first phase in training", "Visits", "Recognized", "Ranking quality (0.5 is guessing)"])}
${study(r.study_phase2).join("\n")}

People wrongly flagged were ${pct(r.study_phase2_without_study.false_alarms, 1)} and ${pct(r.study_phase2.false_alarms, 1)} of ${r.study_phase2.people}.

In short, the model does not find a careful imitation on a site it has never seen. Once it has labeled examples from that site, it ranks such visitors well and recognizes part of them at the strict limit. A site owner who can label some visits would therefore gain a lot from training again, and that is the clearest next step for this project.` : "This part is filled in by the final run."}

## Limits

* I compared several versions of the model on the shop and the library before choosing this one, so the numbers for those two sites are a little optimistic. Only the second phase of the study was kept aside until the end.
* The two large sites are from 2018 and 2019 and render their pages on the server. A modern single page app sends a different mix of requests, and Moat has not been tested on one yet.
* A model can be evaded by anyone who reads it. A bot that waits long and uneven times will pass, and it will also be slow, which is most of what the shared answers and the draw set out to achieve.
* Twenty or more requests give a much better result than five.
* Every rate above comes from one training seed. Fifteen seeds moved the rate for bots that pause like a person between 18% and 29% at the library, and the rate for bots that follow links on a timer between 27% and 34%. The other habits moved by less than four points. A five seed ensemble did not help. The details are in [experiment E1](experiments/e1-seed-ensemble.md).
* The strict limit is learned on the training site, and at the library it flagged 1.43% of ordinary visits instead of the promised 0.1%. With a limit set at exactly 0.1% on labelled library visits, the rate for bots that follow links on a timer fell from 31% to 1%, the rate for bots that pause like a person fell from 24% to under 1%, and the mean over the seven habits fell from 0.71 to 0.48. Three ways to set the limit on the new site without labels all failed once 2% of its visitors were bots. The details are in [experiment E3](experiments/e3-site-limits.md). A fourth way, which reweights the training site's ordinary visits toward the new site, came out ten times too strict because the two sites barely overlap. Reviewing the highest scoring visits by hand does restore an honest limit, but a site needs to review about as many visits as it has met bots, which was 2,000 of 20,000 visits when 10% were bots. The details are in [experiment E3b](experiments/e3b-weights-and-review.md). Drawing the reviews from strata across the upper part of the ranking cut that cost to about 500 reviews for a site with 10% bots, but with 200 reviews the realised rate at the library ranged from 0% to 0.31% across five seeds. The details are in [experiment E3d](experiments/e3d-stratified-review.md). Reviewing in batches of 50 until the count of ordinary visits above the limit was known to within 30% held the rate in the band for 38 of 40 seed and site pairs even with 30% bots, but it used about 2,700 reviews at 10% bots and hit its cap of 3,000 at 30% bots. A fixed budget of 500 reviews placed in the same way kept the average rate in the band at every bot share, with single sites ranging from 0.00% to 0.43% at 10% bots. The details are in [experiment E3e](experiments/e3e-sequential-review.md).
* A high score is a reason to look and never a reason to refuse somebody by itself.

## Doing it again

Everything below runs on the free machines that GitHub offers. The workflow [\`prepare.yml\`](../.github/workflows/prepare.yml) downloads the public data and measures every visit with the same code that runs in production. The workflow [\`train.yml\`](../.github/workflows/train.yml) trains, tests and prints all of the numbers above. Running \`node scripts/report.mjs\` afterwards writes this page again from the saved results.
`);

const bar = (k) => ({ name: NAMES[k], value: low(k) });
writeFileSync("site/data/results.json", JSON.stringify({
  bars: [...ORDER.filter((k) => k !== "declared").map(bar), ...(r.study_phase2 ? [{ name: "Real scripted browsers from a study, built to act like people", value: caught().got / caught().all, real: true }] : [])],
  notes: [
    `Each result comes from a website that the model had never seen. The model also marked ${pct(Math.min(a.full.false_alarms, b.full.false_alarms), 1)} to ${pct(Math.max(a.full.false_alarms, b.full.false_alarms), 1)} of ordinary visits by mistake. The test bots were built from recorded page loads of real people, because public data has almost no recordings of disguised bots.`,
    ...(r.study_phase2 ? [study2()] : []),
  ],
}, null, 1));

function caught() {
  const v = Object.values(r.study_phase2_without_study.kinds);
  return { got: Math.round(v.reduce((s, k) => s + k.flagged * k.n, 0)), all: v.reduce((s, k) => s + k.n, 0) };
}

function study2() {
  const { got, all } = caught();
  return `The last result is the hardest test. It used ${all} recorded visits by scripted browsers that were built to act like people, and Moat recognized ${got || "none"} of them. This is why Moat never blocks anyone because of this score, and why it uses shared pages, draws and limits.`;
}
