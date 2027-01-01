// Experiment E5. Does a visitor pause longer on the pages where other visitors of the same site also pause longer?
//
// A person reads, so the time before the next page depends on the page. A scripted wait is usually drawn without
// looking at the page. This file learns, without labels, the usual pause after every address of one site, and then
// gives each visitor two numbers. dwell_corr is the correlation between the visitor's own pauses and the usual pauses
// of the pages they paused on. dwell_slope is how much their pause grows per unit of the usual pause.
// It is kept apart from src/features.js until the experiment shows it helps.

import { kindOf, shapeOf } from "../src/features.js";

export const DWELL = ["dwell_corr", "dwell_slope", "dwell_n"];
const LOW = Math.log(0.5), HIGH = Math.log(1800); // seconds
const SHRINK = 5; // visits of weight that pull an address toward its shape, and a shape toward the whole site
const LEAST = 4; // pauses needed before the numbers mean anything
const CAP = 10; // pauses of weight one visit may give the table

const isLoad = (r) => kindOf(r.path) === "page" && r.method === "GET" && (r.status === 200 || r.status === 304 || !r.status);

/**
 * The pauses of one visit. Each pause belongs to the page it was spent on and becomes known at the request count
 * of the next page load, counted the way Visitor counts (robots.txt is not counted).
 */
export function pauses(rows) {
  const out = [];
  let total = 0, before = null;
  for (const r of rows) {
    if (r.path === "/robots.txt") continue;
    total++;
    if (!isLoad(r)) continue;
    if (before) {
      const s = Math.max(0.001, (r.t - before.t) / 1000);
      out.push({ at: total, address: before.path + (before.query ? "?" + before.query : ""), shape: shapeOf(before.path), d: Math.min(HIGH, Math.max(LOW, Math.log(s))) });
    }
    before = r;
  }
  return out;
}

class Sum {
  constructor() {
    this.n = 0;
    this.s = 0;
  }
}

/** The usual pause after each address of one site, learned from whole visits. */
export class Usual {
  constructor() {
    this.address = new Map();
    this.shape = new Map();
    this.site = new Sum();
  }
  static bump(map, k, d, w) {
    let x = map.get(k);
    if (!x) map.set(k, (x = new Sum()));
    x.n += w;
    x.s += w * d;
  }
  /**
   * Adds (sign = 1) or removes (sign = -1) the pauses of one visit. A visit with many pauses counts as at most ten,
   * so one long scripted visit cannot set the usual pause of the pages it repeats.
   */
  add(ps, sign = 1) {
    const w = sign * Math.min(1, CAP / Math.max(1, ps.length));
    for (const p of ps) {
      Usual.bump(this.address, p.address, p.d, w);
      Usual.bump(this.shape, p.shape, p.d, w);
      this.site.n += w;
      this.site.s += w * p.d;
    }
    return this;
  }
  /** The expected log pause after one address, shrunk toward its shape and the site. NaN when the site knows nothing. */
  expect(address, shape) {
    if (this.site.n <= 0) return NaN;
    const site = this.site.s / this.site.n;
    const sh = this.shape.get(shape), sMean = sh && sh.n > 0 ? (sh.s + SHRINK * site) / (sh.n + SHRINK) : site;
    const a = this.address.get(address);
    return a && a.n > 0 ? (a.s + SHRINK * sMean) / (a.n + SHRINK) : sMean;
  }
}

/** dwell_corr and dwell_slope from pairs of (own log pause, expected log pause). */
export function couple(pairs) {
  const out = [NaN, NaN];
  const n = pairs.length;
  if (n < LEAST) return out;
  let md = 0, me = 0;
  for (const [d, e] of pairs) {
    md += d / n;
    me += e / n;
  }
  let sde = 0, see = 0, sdd = 0;
  for (const [d, e] of pairs) {
    sde += (d - md) * (e - me);
    see += (e - me) ** 2;
    sdd += (d - md) ** 2;
  }
  if (Math.sqrt(see / n) < 0.05) return out; // the visitor stayed on pages with the same usual pause
  out[1] = sde / see;
  out[0] = sdd / n < 1e-6 ? 0 : sde / Math.sqrt(see * sdd);
  return out;
}

/**
 * The numbers for one visit at each request count in `steps`, as [dwell_corr, dwell_slope, dwell_n]. dwell_n counts the
 * pauses whose usual pause the site knows, and it is known even when the other two are not. The visit's own pauses are removed from the site's
 * table first, so nobody is compared with themselves.
 */
export function describeDwell(usual, ps, steps, own = true) {
  if (own) usual.add(ps, -1);
  const pairs = [];
  const out = new Map();
  let i = 0;
  for (const at of [...steps].sort((a, b) => a - b)) {
    while (i < ps.length && ps[i].at <= at) {
      const e = usual.expect(ps[i].address, ps[i].shape);
      if (!Number.isNaN(e)) pairs.push([ps[i].d, e]);
      i++;
    }
    out.set(at, [...couple(pairs), pairs.length]);
  }
  if (own) usual.add(ps, 1);
  return out;
}
