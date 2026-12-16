// Scores behaviour with two small sets of decision trees. One knows simple clients that fetch pages directly,
// the other knows scripts that drive a real browser. No dependencies, and a score takes a few microseconds.

import { FEATURES } from "./features.js";

export class Model {
  /** @param {object} data the contents of model.json */
  constructor(data) {
    if (data.features.join() !== FEATURES.join()) throw new Error("This model was trained with different features");
    this.heads = data.heads;
    this.thresholds = data.thresholds;
    this.about = data.about;
  }

  /** Adds up the trees of one head. */
  raw(head, x) {
    let sum = 0;
    for (const t of head.trees) {
      let i = 0;
      // Inner nodes are 0, 1, 2... and a leaf is stored as -(index + 1).
      while (i >= 0) {
        const v = x[t.f[i]];
        i = (Number.isNaN(v) ? t.d[i] === 1 : v <= t.t[i]) ? t.l[i] : t.r[i];
      }
      sum += t.v[-i - 1];
    }
    return sum;
  }

  /** The share of ordinary visits that look at least this automated at some point. */
  tail({ raws, tails }, raw) {
    if (raw <= raws[0]) return 1;
    for (let i = 1; i < raws.length; i++) {
      if (raw >= raws[i]) continue;
      const w = (raw - raws[i - 1]) / (raws[i] - raws[i - 1]);
      return Math.exp(Math.log(tails[i - 1]) * (1 - w) + Math.log(tails[i]) * w);
    }
    return tails[tails.length - 1];
  }

  /** From 0 to 1. A score of 0.99 means that only one ordinary visit in a hundred ever looks this automated. */
  score(x) {
    const rarest = Math.min(...this.heads.map((h) => this.tail(h, this.raw(h, x))));
    return 1 - Math.min(1, this.heads.length * rarest);
  }
}
