// Learns what is usual on one site. Two seconds between pages is odd on one site and ordinary on another,
// so each number is replaced by its rank among the visitors that this site has already met.
// It needs no labels. A site that has met fewer than a hundred visitors gets no score at all.

import { FEATURES } from "./features.js";

const KNOTS = 101;

export class Usual {
  /**
   * @param {{ at: number, from: number }[]} stages visitors are compared after `at` requests, for visits of `from` requests or more
   * @param {string[]} names the numbers that the model reads
   */
  constructor(stages, names, { keep = 2000, least = 100 } = {}) {
    Object.assign(this, { stages, keep, least, columns: names.map((n) => FEATURES.indexOf(n)) });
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
      return s.length < 20 ? null : Float32Array.from({ length: KNOTS }, (_, i) => s[Math.round((i / (KNOTS - 1)) * (s.length - 1))]);
    });
    return g.knots;
  }

  /** The numbers of one visitor as ranks from 0 to 1. */
  rank(total, x) {
    const knots = this.knots(this.groups[this.stage(total)]);
    return rankAll(Float32Array.from(this.columns, (c) => x[c]), knots);
  }

  /** What has been learned, so that a restart does not lose it. */
  toJSON() {
    return this.groups.map((g) => ({ met: g.met, rows: g.rows.map((r) => Array.from(r, (v) => (Number.isNaN(v) ? null : Number(v.toPrecision(6))))) }));
  }

  restore(saved) {
    saved.forEach((s, i) => Object.assign(this.groups[i], { met: s.met, built: 0, knots: null, rows: s.rows.map((r) => Float32Array.from(r, (v) => v ?? NaN)) }));
    return this;
  }
}

export function rankAll(x, knots) {
  return Float32Array.from(x, (v, j) => {
    const s = knots[j];
    if (!s || Number.isNaN(v)) return NaN;
    return (find(s, v, false) + find(s, v, true)) / 2 / s.length;
  });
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
