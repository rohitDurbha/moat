// Learns what is usual on one site. Two seconds between pages is odd on one site and ordinary on another,
// so the model also reads the rank of each number among the visitors that this site has already met.
// It needs no labels. A site that has met fewer than a hundred visitors gets no score at all.

import { FEATURES } from "./features.js";

export class Usual {
  /**
   * @param {{ at: number, from: number }[]} stages visitors are compared after `at` requests, for visits of `from` requests or more
   * @param {string[]} names the numbers that the model reads
   * @param {number[]} points the shares of visitors at which a number is remembered, from 0 to 1
   */
  constructor(stages, names, points, { keep = 2000, least = 100 } = {}) {
    Object.assign(this, { stages, points, keep, least, columns: names.map((n) => FEATURES.indexOf(n)) });
    this.groups = stages.map(() => ({ rows: [], met: 0, built: 0, knots: null }));
  }

  stage(total) {
    let i = this.stages.length - 1;
    while (i > 0 && total < this.stages[i].from) i--;
    return i;
  }

  /** True when this visitor should be remembered now. */
  wants(total) {
    return this.stages.some((s) => s.at === total);
  }

  /** Remembers a visitor. An even sample of everyone is kept, so old and new visitors count the same. */
  note(total, x) {
    const g = this.groups[this.stages.findIndex((s) => s.at === total)];
    const row = Float32Array.from(this.columns, (c) => x[c]);
    g.met++;
    if (g.rows.length < this.keep) g.rows.push(row);
    else {
      const i = Math.floor(Math.random() * g.met);
      if (i < this.keep) g.rows[i] = row;
    }
  }

  ready(total) {
    return this.groups[this.stage(total)].rows.length >= this.least;
  }

  knots(g) {
    // Built again whenever the group has grown by a tenth.
    if (g.knots && g.met < g.built * 1.1) return g.knots;
    g.built = g.met;
    g.knots = this.columns.map((_, j) => {
      const s = Float32Array.from(g.rows.map((r) => r[j]).filter((v) => !Number.isNaN(v))).sort();
      return s.length < 20 ? null : Float32Array.from(this.points, (p) => s[Math.round(p * (s.length - 1))]);
    });
    return g.knots;
  }

  /** What the model reads for one visitor, which is each number followed by each rank from 0 to 1. */
  compare(total, x) {
    return withRanks(Float32Array.from(this.columns, (c) => x[c]), this.knots(this.groups[this.stage(total)]));
  }

  /** What has been learned, so that a restart does not lose it. */
  toJSON() {
    return this.groups.map((g) => ({ met: g.met, rows: g.rows.map((r) => Array.from(r, (v) => (Number.isNaN(v) ? null : Number(v.toPrecision(9))))) }));
  }

  restore(saved) {
    saved.forEach((s, i) => Object.assign(this.groups[i], { met: s.met, built: 0, knots: null, rows: s.rows.map((r) => Float32Array.from(r, (v) => v ?? NaN)) }));
    return this;
  }
}

export function withRanks(x, knots) {
  const out = new Float32Array(2 * x.length).fill(NaN);
  x.forEach((v, j) => {
    out[j] = v;
    const s = knots[j];
    if (s && !Number.isNaN(v)) out[x.length + j] = (find(s, v, false) + find(s, v, true)) / 2 / s.length;
  });
  return out;
}

/** How many values in the sorted list are below v, or below and equal to v. */
function find(s, v, equal) {
  let lo = 0, hi = s.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (s[m] < v || (equal && s[m] === v)) lo = m + 1;
    else hi = m;
  }
  return lo;
}
