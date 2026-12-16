// Says in plain words what a visitor is doing. The model gives a number, this gives the reason.

import { FEATURES, WINDOW } from "./features.js";

const DECLARED = /bot\b|bot[\/;_-]|crawl|spider|slurp|facebookexternalhit|whatsapp|telegram|monitor|uptime|pingdom|curl|wget|python|okhttp|go-http|httpclient|scrapy|headless/i;

/** True for robots that give their name. Only used to count them apart, since a name is easy to change. */
export const saysBot = (agent) => DECLARED.test(agent ?? "");

const at = Object.fromEntries(FEATURES.map((f, i) => [f, i]));
const back = (x) => Math.expm1(x);
const time = (s) => (s < 90 ? `${Math.max(1, Math.round(s))} seconds` : s < 5400 ? `${Math.round(s / 60)} minutes` : `${Math.round(s / 3600)} hours`);

/**
 * @param x numbers from describe()
 * @param tally what the engine has counted for this visitor { holds, lapses, submits, failures }
 * @returns list of { name, why } with the clearest one first
 */
export function explain(x, tally = {}) {
  const out = [];
  const n = back(x[at.requests]);
  const regular = x[at.gap_even];
  if (tally.lapses >= 2) out.push({ name: "holder", why: `Reserved and let go ${tally.lapses} times without finishing` });
  if (tally.failures >= 4) out.push({ name: "guesser", why: `Failed to sign in ${tally.failures} times` });
  if (tally.submits >= 8) out.push({ name: "mass sender", why: `Sent ${tally.submits} forms in the last hour` });

  const pages = Math.max(1, n * x[at.page_share]);
  const top = x[at.top_page_share] * pages;
  if (top >= 8 && x[at.beat_cv] < 0.7) {
    const gap = back(x[at.beat_gap]);
    out.push({
      name: "watcher",
      why: `${top > 0.9 * WINDOW ? "Keeps asking for one page" : `Asked for one page ${Math.round(top)} times`}, about every ${time(gap)}${x[at.beat_cv] < 0.15 ? ", with almost no variation" : ""}`,
    });
  }
  if (pages >= 25 && x[at.distinct_pages] > 0.8 && x[at.top_shape_share] > 0.7) {
    out.push({
      name: "collector",
      why: `Opened ${Math.round(pages * x[at.distinct_pages])} different pages of the same kind${x[at.walk_share] > 0.5 ? " in numbered order" : ""}`,
    });
  }
  if (out.length === 0) {
    if (regular > 0.7 && n >= 10) out.push({ name: "steady", why: `${Math.round(regular * 100)}% of the pauses were the same length` });
    else if (back(x[at.per_minute]) > 60) out.push({ name: "fast", why: `Made ${Math.round(back(x[at.per_minute]))} requests a minute` });
  }
  return out;
}
