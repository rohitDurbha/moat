// Builds sessions for bots that drive a real browser, using page loads that real people made.
//
// Public labels only cover robots that say they are robots. Bots that watch for a free seat open a normal
// browser, so their page loads look exactly like a person's and only the choice of pages and the timing differ.
// This file keeps each page load as it was recorded, with its images, scripts, referrers and status codes,
// and changes only which pages are opened and when. Every plan below copies a habit of real booking,
// monitoring and scraping tools. The report always counts these sessions apart from recorded ones.

import { kindOf, shapeOf } from "../src/features.js";

export function random(seed) {
  let s = seed >>> 0;
  const u = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const g = () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
  return {
    u, g,
    range: (a, b) => a + (b - a) * u(),
    log: (a, b) => Math.exp(Math.log(a) + (Math.log(b) - Math.log(a)) * u()),
    int: (a, b) => Math.floor(a + (b - a + 1) * u()),
    pick: (a) => a[Math.floor(u() * a.length)],
    lognormal: (median, sigma) => median * Math.exp(sigma * g()),
    exponential: (avg) => -avg * Math.log(1 - u()),
  };
}

/** Collects page loads from sessions of real people. */
export class PageLoads {
  constructor(max = 60000) {
    this.max = max;
    this.loads = [];
    this.byShape = new Map();
    this.next = new Map(); // page -> pages people opened from it
    this.at = new Map();
  }
  add(rows) {
    if (this.loads.length >= this.max) return;
    let load = null, before = null;
    for (const r of rows) {
      const kind = kindOf(r.path);
      if (kind === "page" && r.method === "GET" && (r.status === 200 || r.status === 304)) {
        if (load) this.keep(load, before);
        before = load;
        load = { page: r, extras: [], address: r.path + (r.query ? "?" + r.query : "") };
      } else if (load && r.t - load.page.t < 15000) load.extras.push({ ...r, wait: r.t - load.page.t });
    }
    if (load) this.keep(load, before);
  }
  keep(load, before) {
    if (load.extras.length > 120) load.extras.length = 120;
    const i = this.loads.push(load) - 1;
    const shape = shapeOf(load.page.path);
    if (!this.byShape.has(shape)) this.byShape.set(shape, []);
    this.byShape.get(shape).push(i);
    const had = this.at.get(load.address);
    if (had === undefined || this.loads[had].extras.length < load.extras.length) this.at.set(load.address, i);
    if (before && before.address !== load.address) {
      if (!this.next.has(before.address)) this.next.set(before.address, []);
      this.next.get(before.address).push(i);
    }
  }
  finish() {
    this.shapes = [...this.byShape.entries()].filter((e) => e[1].length >= 20).map((e) => e[1]);
    this.starts = [...this.next.keys()].filter((k) => this.next.get(k).length >= 2);
    return this;
  }
}

const WAITS = {
  steady: (r, m) => () => m,
  nearly: (r, m) => { const j = r.range(0.03, 0.15); return () => m * (1 + r.range(-j, j)); },
  spread: (r, m) => { const j = r.range(0.2, 0.6); return () => m * (1 + r.range(-j, j)); },
  random: (r, m) => { const a = m * r.range(0.2, 0.6), b = m * r.range(1.4, 2.2); return () => r.range(a, b); },
  bell: (r, m) => { const s = r.range(0.1, 0.4); return () => Math.max(0.2 * m, m * (1 + s * r.g())); },
  chance: (r, m) => () => 0.3 * m + r.exponential(0.7 * m),
  human: (r, m) => { const s = r.range(0.6, 1.1); return () => r.lognormal(m, s); },
};

// Each plan returns a list of { load, wait, click } steps.
export const PLANS = {
  // Reloads one page until something changes, as seat and slot checkers do.
  watch_one(r, p) {
    const load = p.loads[r.pick(r.pick(p.shapes))], wait = WAITS[r.pick(["steady", "nearly", "spread", "random", "bell", "chance"])](r, r.log(2, 240));
    return Array.from({ length: r.int(6, 160) }, () => ({ load, wait: wait() }));
  },
  // Goes round a short list of pages, such as several dates or several cinemas.
  watch_list(r, p) {
    const shape = r.pick(p.shapes), list = Array.from({ length: r.int(2, 9) }, () => p.loads[r.pick(shape)]);
    const inside = WAITS[r.pick(["steady", "nearly", "spread", "random"])](r, r.log(1, 12)), between = WAITS[r.pick(["steady", "nearly", "spread", "bell"])](r, r.log(5, 300));
    const out = [];
    for (let i = r.int(3, 25); i > 0; i--) list.forEach((load, j) => out.push({ load, wait: j ? inside() : between() }));
    return out;
  },
  // Opens every page of one kind in order, as price and listing collectors do.
  sweep(r, p) {
    const shape = r.pick(p.shapes), wait = WAITS[r.pick(["steady", "nearly", "spread", "random", "bell", "chance"])](r, r.log(0.8, 30));
    const sorted = r.u() < 0.6 ? shape.slice().sort((a, b) => (p.loads[a].address < p.loads[b].address ? -1 : 1)) : shape;
    let i = r.int(0, sorted.length - 1);
    return Array.from({ length: r.int(8, 150) }, () => ({ load: p.loads[sorted[i++ % sorted.length]], wait: wait() }));
  },
  // Follows links like a person, but at a machine's pace.
  wander(r, p) {
    const wait = WAITS[r.pick(["nearly", "spread", "random", "bell"])](r, r.log(1.5, 45));
    return walk(r, p, r.int(6, 70), wait);
  },
  // Follows links and waits like a person does. The hardest case, kept in so its result is visible.
  imitate(r, p) {
    return walk(r, p, r.int(6, 50), WAITS.human(r, r.log(6, 40)));
  },
  // Waits on one page, then rushes through a few steps to take something.
  pounce(r, p) {
    const load = p.loads[r.pick(r.pick(p.shapes))], wait = WAITS[r.pick(["steady", "nearly", "spread", "bell"])](r, r.log(2, 60));
    const steps = Array.from({ length: r.int(4, 60) }, () => ({ load, wait: wait() }));
    const rush = WAITS.nearly(r, r.range(0.3, 1.5));
    for (let i = r.int(2, 5); i > 0; i--) steps.push({ load, wait: rush(), post: true });
    return steps;
  },
  // Sends the same kind of form again and again, as mass appliers do.
  submit(r, p) {
    const shape = r.pick(p.shapes), read = WAITS[r.pick(["nearly", "spread", "random", "bell"])](r, r.log(2, 40)), fill = WAITS.nearly(r, r.log(1, 15));
    const out = [];
    for (let i = r.int(4, 50); i > 0; i--) {
      const load = p.loads[r.pick(shape)];
      out.push({ load, wait: read() }, { load, wait: fill(), post: true });
    }
    return out;
  },
};

function walk(r, p, steps, wait) {
  let at = r.pick(p.starts);
  const out = [{ load: p.loads[p.at.get(at)], wait: 1 }];
  for (let i = 1; i < steps; i++) {
    const next = p.next.get(at);
    const load = p.loads[next && next.length ? r.pick(next) : p.at.get(r.pick(p.starts))];
    out.push({ load, wait: wait(), click: !!next });
    at = load.address;
  }
  return out;
}

// What a bot sends as the page it came from. Opening an address sends nothing, reloading repeats the first
// referrer, and a script that runs inside a page or copies a browser's headers names that page every time.
const REFERRERS = {
  none: () => "",
  kept: (page) => page.ref,
  self: (page) => "https://site" + page.path,
  home: () => "https://site/",
};

/** Turns a plan into requests. `style` is how much of a page the bot loads. */
export function play(plan, r, pages, start) {
  const steps = PLANS[plan](r, pages).filter((s) => s.load);
  const style = r.pick(["browser", "browser", "cached", "cached", "light"]);
  const refer = REFERRERS[r.pick(["none", "none", "kept", "self", "home"])];
  const seen = new Set();
  const rows = [];
  let t = start, before = null;
  for (const s of steps) {
    t += Math.max(0.15, s.wait) * 1000;
    const { page, extras, address } = s.load;
    const from = s.click && before ? "https://site" + before.page.path : refer(page);
    if (s.post) {
      rows.push({ ...page, t, method: "POST", status: r.u() < 0.8 ? 200 : 302, ref: "https://site" + page.path });
      before = s.load;
      continue;
    }
    rows.push({ ...page, t, ref: from });
    if (style === "browser" || (style === "cached" && !seen.has(address))) for (const e of extras) rows.push({ ...e, t: t + e.wait });
    else if (style === "cached") for (const e of extras) if (kindOf(e.path) === "call" || e.status === 304) rows.push({ ...e, t: t + e.wait });
    seen.add(address);
    before = s.load;
    if (rows.length > 3000) break;
  }
  return { style, rows: rows.sort((a, b) => a.t - b.t) };
}
