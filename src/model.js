// Scores behaviour with a small set of decision trees. No dependencies, a few microseconds per score.

import { FEATURES } from "./features.js";

export class Model {
  /** @param {object} data the contents of model.json */
  constructor(data) {
    if (data.features.join() !== FEATURES.join()) throw new Error("This model was trained with different features");
    this.trees = data.trees;
    this.bias = data.bias ?? 0;
    this.a = data.calibration?.a ?? 1;
    this.b = data.calibration?.b ?? 0;
    this.thresholds = data.thresholds;
    this.about = data.about;
  }

  raw(x) {
    let sum = this.bias;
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

  /** 0 looks like a person, 1 looks automated. */
  score(x) {
    return 1 / (1 + Math.exp(-(this.a * this.raw(x) + this.b)));
  }
}
