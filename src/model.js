// Scores behaviour with a set of small decision trees. No dependencies, and a score takes a few microseconds.

import { Usual } from "./usual.js";
import { FEATURES } from "./features.js";

export class Model {
  /** @param {object} data the contents of model.json */
  constructor(data) {
    const unknown = data.features.filter((f) => !FEATURES.includes(f));
    if (unknown.length) throw new Error(`This model needs numbers that are no longer measured (${unknown.join(", ")})`);
    Object.assign(this, data);
  }

  /** Starts learning what is usual on one site. */
  usual(options) {
    return new Usual(this.stages, this.features, options);
  }

  /** Adds up the trees. */
  raw(x) {
    let sum = 0;
    for (const t of this.trees) {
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

  /**
   * From 0 to 1. A score of 0.99 means that one ordinary visit in a hundred looks this automated at some point.
   * @param x ranks from Usual, in the order of `features`
   */
  score(x) {
    const { raws: r, tails } = this, raw = this.raw(x), n = r.length - 1, log = Math.log;
    if (raw <= r[0]) return 0;
    if (raw >= r[n]) return 1 - Math.max(1e-6, Math.exp(log(tails[n]) + ((raw - r[n]) * (log(tails[n]) - log(tails[n - 2]))) / (r[n] - r[n - 2])));
    let i = 1;
    while (raw >= r[i]) i++;
    const w = (raw - r[i - 1]) / (r[i] - r[i - 1]);
    return 1 - Math.exp(log(tails[i - 1]) * (1 - w) + log(tails[i]) * w);
  }
}
