// Turns the recent requests of one visitor into numbers that describe behaviour.
// Nothing here looks at the user agent, the address or the country, because all three are easy to fake.
// The same code runs in training, on the server and in the browser, so the model always sees the same numbers.

export const WINDOW = 200; // most recent requests kept per visitor
export const IDLE = 30 * 60 * 1000; // a visitor who returns after this long starts fresh

export const FEATURES = [
  "requests", "minutes", "per_minute", "visit_ratio",
  "gap_median", "gap_spread", "gap_cv", "gap_even", "gap_tail", "gap_floor", "gap_mix", "burst_max",
  "page_share", "image_share", "code_share", "extras_per_page",
  "no_referrer", "follows_links", "head_share", "post_share",
  "redirect_share", "miss_share", "fault_share", "unchanged_share",
  "distinct_pages", "top_page_share", "top_page_run", "returns", "beat_cv", "beat_even", "beat_gap",
  "shapes", "top_shape_share", "walk_share", "depth_mean", "depth_spread",
  "query_share", "hours_active",
];

const IMAGE = /\.(png|jpe?g|gif|webp|avif|svg|ico|bmp)$/i;
const CODE = /\.(css|js|mjs|map|woff2?|ttf|otf|eot|wasm)$/i;
const MEDIA = /\.(mp4|webm|mp3|ogg|m4a|pdf|zip)$/i;
const IMAGE_DIR = /^\/(?:[a-z]{1,3}\/)?(images?|img|thumbs?|thumbnails?|avatars?|pictures?|photos?|media|icons?)\//i;
const CODE_DIR = /^\/(?:[a-z]{1,3}\/)?(static|assets?|css|js|scripts?|styles?|fonts?|dist|_next|build)\//i;

const CALL = /^\/(?:[a-z]{1,3}\/)?(api|ajax|graphql|rpc|v\d|_data)(\/|$)/i;

export function kindOf(path) {
  if (IMAGE.test(path) || IMAGE_DIR.test(path)) return "image";
  if (CODE.test(path) || CODE_DIR.test(path)) return "code";
  if (MEDIA.test(path)) return "file";
  if (CALL.test(path)) return "call";
  return "page";
}

/** /seat/4821/row/12 becomes /seat/:n/row/:n, so pages of the same shape are counted together. */
export function shapeOf(path) {
  const parts = path.split("/").slice(1, 8);
  let out = "";
  for (const p of parts) {
    if (p === "") continue;
    if (/^\d+$/.test(p)) out += "/:n";
    else if (/^[0-9a-f-]{8,}$/i.test(p) && /\d/.test(p)) out += "/:id";
    else if (p.length > 28 || p.includes("%")) out += "/:s";
    else out += "/" + p.replace(/\d+/g, "#").toLowerCase();
  }
  return out || "/";
}

const lastNumber = (path) => {
  const m = /(\d{1,12})(?!.*\d)/.exec(path);
  return m ? Number(m[1]) : null;
};

const median = (a) => {
  const s = Float64Array.from(a).sort();
  const n = s.length;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
};
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const mixture = (a) => {
  const c = new Map();
  for (const x of a) c.set(x, (c.get(x) ?? 0) + 1);
  let h = 0;
  for (const n of c.values()) h -= (n / a.length) * Math.log2(n / a.length);
  return h;
};
const deviation = (a, m = mean(a)) => Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length);

/** The recent requests of one visitor. */
export class Visitor {
  constructor() {
    this.items = [];
    this.total = 0;
    this.first = null;
    this.last = null;
  }

  add(r) {
    if (this.last !== null && r.t - this.last > IDLE) {
      this.items = [];
      this.first = null;
      this.total = 0;
    }
    this.last = Math.max(this.last ?? r.t, r.t);
    this.first ??= r.t;
    // robots.txt is left out on purpose. Public data sets label robots by it, so a model would learn the label.
    if (r.path === "/robots.txt") return this;
    this.total++;
    const kind = kindOf(r.path);
    const content = kind === "page" || kind === "call"; // what a person would come for
    this.items.push({
      t: Math.floor(r.t / 1000), kind, method: r.method, status: r.status || 200,
      page: content ? r.path + (r.query ? "?" + r.query : "") : null,
      path: r.path, query: !!r.query, ref: r.ref,
      shape: content ? shapeOf(r.path) : null,
    });
    if (this.items.length > WINDOW) this.items.shift();
    return this;
  }

  get length() {
    return this.items.length;
  }
}

function pathOfRef(ref) {
  if (!ref || ref === "-") return "";
  const i = ref.indexOf("://");
  if (i < 0) return ref[0] === "/" ? ref.split(/[?#]/)[0] : "";
  const slash = ref.indexOf("/", i + 3);
  return slash < 0 ? "/" : ref.slice(slash).split(/[?#]/)[0];
}

/**
 * What this site's requests can show at all. Many sites serve images and scripts from another host, and some
 * never record a referrer. A missing image then says nothing about a visitor, so the model is told it is unknown.
 */
export class Sight {
  constructor() {
    this.visitors = this.withAssets = this.withReferrer = 0;
  }
  /** Call once for each visitor, after a few of their requests. */
  note(visitor) {
    this.visitors++;
    if (visitor.items.some((r) => r.kind === "image" || r.kind === "code")) this.withAssets++;
    if (visitor.items.some((r) => r.ref && r.ref !== "-")) this.withReferrer++;
  }
  get assets() {
    return this.withAssets > 0 && this.withAssets >= 0.1 * this.visitors;
  }
  get referrers() {
    return this.withReferrer > 0 && this.withReferrer >= 0.1 * this.visitors;
  }
}
Sight.AFTER = 5; // requests

/** The numbers the model reads, in the order of FEATURES. Unknown values are NaN. */
export function describe(visitor, view = { assets: true, referrers: true }) {
  const it = visitor.items;
  const n = it.length;
  const out = new Float64Array(FEATURES.length).fill(NaN);
  if (n === 0) return out;

  const span = it[n - 1].t - it[0].t;
  const starts = [it[0].t];
  let burst = 1, burstMax = 1, prev = it[0].t;
  for (let i = 1; i < n; i++) {
    if (it[i].t - prev <= 1) burst++;
    else {
      starts.push(it[i].t);
      burst = 1;
    }
    if (burst > burstMax) burstMax = burst;
    prev = it[i].t;
  }
  const gaps = [];
  for (let i = 1; i < starts.length; i++) gaps.push(starts[i] - starts[i - 1]);

  const c = { page: 0, call: 0, image: 0, code: 0, file: 0 };
  let noRef = 0, follows = 0, withRef = 0, head = 0, post = 0, redirect = 0, miss = 0, fault = 0, same = 0, query = 0;
  const seen = new Set(), pages = [], hours = new Set();
  for (const r of it) {
    c[r.kind]++;
    const ref = pathOfRef(r.ref);
    if (!ref) noRef++;
    else {
      withRef++;
      if (seen.has(ref)) follows++;
    }
    seen.add(r.path);
    if (r.method === "HEAD") head++;
    else if (r.method !== "GET") post++;
    if (r.status === 304) same++;
    else if (r.status >= 500) fault++;
    else if (r.status >= 400) miss++;
    else if (r.status >= 300) redirect++;
    if (r.query) query++;
    if (r.page !== null) pages.push(r);
    hours.add(Math.floor(r.t / 3600));
  }

  const f = {
    requests: Math.log1p(n),
    minutes: Math.log1p(span),
    per_minute: Math.log1p(n / (span / 60 + 1 / 6)),
    visit_ratio: starts.length / n,
    burst_max: Math.log1p(burstMax),
    page_share: (c.page + c.call) / n,
    image_share: view.assets ? c.image / n : NaN,
    code_share: view.assets ? c.code / n : NaN,
    extras_per_page: view.assets ? Math.log1p((c.image + c.code) / Math.max(1, c.page + c.call)) : NaN,
    no_referrer: view.referrers ? noRef / n : NaN,
    follows_links: view.referrers && withRef ? follows / withRef : NaN,
    head_share: head / n,
    post_share: post / n,
    redirect_share: redirect / n,
    miss_share: miss / n,
    fault_share: fault / n,
    unchanged_share: same / n,
    query_share: query / n,
    hours_active: hours.size,
  };
  if (gaps.length >= 2) {
    const m = median(gaps);
    f.gap_median = Math.log1p(m);
    f.gap_spread = median(gaps.map((g) => Math.abs(g - m))) / m;
    const avg = mean(gaps);
    f.gap_cv = deviation(gaps, avg) / avg;
    f.gap_even = gaps.filter((g) => Math.abs(g - m) <= Math.max(1, 0.15 * m)).length / gaps.length;
    f.gap_tail = Math.log(Math.max(...gaps) / m); // people wander off now and then
    f.gap_floor = Math.log1p(Math.min(...gaps));
    f.gap_mix = mixture(gaps.map((g) => Math.round(2 * Math.log2(g)))); // how many different kinds of pause there are
  }
  if (pages.length) {
    const p = pages.length;
    const count = new Map(), shapes = new Map();
    let run = 1, runMax = 1, walks = 0, pairs = 0, returns = 0;
    const depths = [];
    for (let i = 0; i < p; i++) {
      const r = pages[i];
      count.set(r.page, (count.get(r.page) ?? 0) + 1);
      shapes.set(r.shape, (shapes.get(r.shape) ?? 0) + 1);
      depths.push(r.path.split("/").length - 1);
      if (i === 0) continue;
      const q = pages[i - 1];
      run = q.page === r.page ? run + 1 : 1;
      if (q.page !== r.page && count.get(r.page) > 1) returns++;
      if (run > runMax) runMax = run;
      if (q.shape === r.shape && q.page !== r.page) {
        pairs++;
        const a = lastNumber(q.page), b = lastNumber(r.page);
        if (a !== null && b !== null && Math.abs(a - b) > 0 && Math.abs(a - b) <= 2) walks++;
      }
    }
    let top = "", topN = 0;
    for (const [k, v] of count) if (v > topN) [top, topN] = [k, v];
    f.distinct_pages = count.size / p;
    f.top_page_share = topN / p;
    f.top_page_run = Math.log1p(runMax);
    f.returns = returns / p;
    f.shapes = shapes.size / p;
    f.top_shape_share = Math.max(...shapes.values()) / p;
    f.walk_share = pairs ? walks / pairs : 0;
    f.depth_mean = mean(depths);
    f.depth_spread = deviation(depths, f.depth_mean);
    if (topN >= 4) {
      const beats = [];
      let at = null;
      for (const r of pages) {
        if (r.page !== top) continue;
        if (at !== null) beats.push(r.t - at);
        at = r.t;
      }
      const avg = mean(beats), mid = median(beats);
      f.beat_gap = Math.log1p(mid);
      f.beat_even = beats.filter((g) => Math.abs(g - mid) <= Math.max(1, 0.15 * mid)).length / beats.length;
      f.beat_cv = avg > 0 ? deviation(beats, avg) / avg : 0;
    }
  }
  for (let i = 0; i < FEATURES.length; i++) if (f[FEATURES[i]] !== undefined) out[i] = f[FEATURES[i]];
  return out;
}
