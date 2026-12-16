// Plays the same crowd against a site twice, once on its own and once behind Moat.
// The site is a few lines of code. Moat is the real engine from src/, running on a clock that skips ahead.

import { Moat } from "../src/engine.js";

export const SCENES = {
  cinema: {
    name: "Cinema seats", unit: "seats", kind: "sale", places: 64, each: 2, people: 160, bots: 40, check: 0.5,
    story: "Seats for an opening night go on sale. Bots ask for the seat map twice a second and book the moment it opens.",
  },
  shoes: {
    name: "Limited trainers", unit: "pairs", kind: "sale", places: 64, each: 1, people: 400, bots: 120, check: 0.3,
    story: "A shop releases 64 pairs. Bots refresh the product page three times a second.",
  },
  courts: {
    name: "Tennis courts", unit: "court hours", kind: "freed", places: 48, each: 1, people: 60, bots: 12, check: 2, visit: 360, draw: 600, perDay: 2,
    story: "Cancelled hours come back through the evening. Bots look every two seconds, people every few minutes.",
  },
  tests: {
    name: "Driving tests", unit: "test dates", kind: "freed", places: 48, each: 1, people: 90, bots: 20, check: 2, visit: 900, draw: 900, perDay: 1,
    story: "Cancelled test dates reappear without warning. Resellers check every two seconds and take each one at once.",
  },
  jobs: {
    name: "Job applications", unit: "applications read", kind: "inbox", places: 64, each: 1, people: 130, bots: 8, check: 4,
    story: "A recruiter picks 64 applications from the pile at the end of the day. Eight auto-apply tools send one every four seconds.",
  },
};

function random(seed) {
  let s = seed >>> 0;
  const u = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const g = () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
  return { u, spread: (median, sigma) => median * Math.exp(sigma * g()) };
}

/** Events in time order. Each one is a function that may add more events. */
class Timeline {
  constructor() {
    this.heap = [];
    this.n = 0;
  }
  add(t, run) {
    const h = this.heap;
    h.push({ t, n: this.n++, run });
    for (let i = h.length - 1; i > 0; ) {
      const p = (i - 1) >> 1;
      if (less(h[p], h[i])) break;
      [h[p], h[i]] = [h[i], h[p]];
      i = p;
    }
  }
  take() {
    const h = this.heap, top = h[0], last = h.pop();
    if (h.length && top !== last) {
      h[0] = last;
      for (let i = 0; ; ) {
        let c = 2 * i + 1;
        if (c >= h.length) break;
        if (c + 1 < h.length && less(h[c + 1], h[c])) c++;
        if (less(h[i], h[c])) break;
        [h[c], h[i]] = [h[i], h[c]];
        i = c;
      }
    }
    return top;
  }
}
const less = (a, b) => a.t < b.t || (a.t === b.t && a.n < b.n);

/**
 * @returns {{ taken: { who: string, bot: boolean, t: number }[], requests: number, reached: number }}
 * taken lists every place in the order it went, requests counts everything sent and reached counts what the site had to answer
 */
export async function play(scene, { people = scene.people, bots = scene.bots, moat: guarded = false, seed = 1 } = {}) {
  const r = random(seed), line = new Timeline();
  let now = 0, requests = 0, reached = 0;
  const taken = [];
  const start = 1_800_000_000_000;

  const free = new Map(); // place -> true while nobody has it
  if (scene.kind === "sale") free.set("all", scene.places);
  const site = (method, path, who) => async () => {
    reached++;
    const [, , id, what] = path.split("/");
    if (method === "GET") return { status: 200, headers: {}, body: JSON.stringify({ free: scene.kind === "sale" ? (now >= 60 ? free.get("all") : 0) : [...free.keys()] }) };
    const answer = (status) => ({ status, headers: {}, body: "" });
    if (what === "apply") return taken.push({ ...who, t: now }), answer(200);
    if (scene.kind === "sale") {
      if (now < 60) return answer(409);
      const n = Math.min(scene.each, free.get("all"));
      free.set("all", free.get("all") - n);
      for (let i = 0; i < n; i++) taken.push({ ...who, t: now });
      return answer(n ? 200 : 409);
    }
    if (!free.has(id)) return answer(409);
    free.delete(id);
    taken.push({ ...who, t: now });
    return answer(200);
  };

  const engine = guarded && new Moat({
    mode: "act", identity: ["header:x-user"],
    routes: [
      { match: "GET /places/:group/free", role: "availability", refresh: 5 },
      scene.kind === "sale"
        ? { match: "POST /places/:group/book", role: "claim", key: "group", draw: 20, winners: Math.ceil(scene.places / scene.each), pass: 120, busy: 1 }
        : { match: "POST /places/:id/book", role: "claim", key: "id", draw: scene.draw ?? 60, winners: 1, pass: 300, busy: 1, perDay: scene.perDay ?? 0 },
      { match: "POST /jobs/:id/apply", role: "submit", perHour: 3, burst: 2, perDay: 4 },
    ],
  }, { now: () => start + now * 1000 });

  const ask = async (who, method, path, headers = {}) => {
    requests++;
    if (!engine) return site(method, path, who)();
    return engine.handle({ method, path, query: "", headers: { "x-user": who.who, ...headers }, ip: "", body: "" }, site(method, path, who));
  };

  const crowd = [
    ...Array.from({ length: people }, (_, i) => ({ who: "person " + (i + 1), bot: false })),
    ...Array.from({ length: bots }, (_, i) => ({ who: "bot " + (i + 1), bot: true })),
  ];
  const end = scene.kind === "sale" ? 240 : scene.kind === "freed" ? 10800 : 28800;

  async function want(who, path, tried) {
    const a = await ask(who, "POST", path);
    if (a.status !== 202) return a.status === 200;
    const { ticket, seconds } = JSON.parse(a.body);
    // Come back when the draw has closed and use the turn if there is one.
    line.add(now + seconds + (who.bot ? 0.05 : r.spread(2, 0.4)), async () => {
      const b = await ask(who, "POST", path, { "x-moat-ticket": ticket });
      if (b.status === 200) who.served = true;
      else if (tried < 1) line.add(now + 125, () => want(who, path, tried + 1));
    });
    return null;
  }

  for (const who of crowd) {
    if (scene.kind === "inbox") {
      // People send one or two applications. Tools keep going for as long as they are allowed to.
      const pace = who.bot ? () => r.spread(scene.check, 0.2) : () => r.spread(2400, 0.5);
      let left = who.bot ? Infinity : 1 + (r.u() < 0.4 ? 1 : 0);
      const send = async () => {
        const a = await ask(who, "POST", "/jobs/1/apply");
        if (a.status === 200) left--;
        if (left > 0 && now < end) line.add(now + (a.status === 429 ? Math.max(pace(), Number(a.headers["retry-after"])) : pace()), send);
      };
      line.add(who.bot ? r.u() * 5 : r.u() * end * 0.9, send);
      continue;
    }
    const sale = scene.kind === "sale";
    const entered = new Set();
    const look = async () => {
      if (who.done || now > end) return;
      const { free: f } = JSON.parse((await ask(who, "GET", "/places/all/free")).body);
      const pause = who.bot ? scene.check * (0.9 + 0.2 * r.u()) : sale ? r.spread(6, 0.5) : r.spread(scene.visit, 0.6);
      if (sale && f > 0) {
        who.done = true;
        line.add(now + (who.bot ? 0.05 + 0.1 * r.u() : r.spread(3, 0.5)), () => want(who, "/places/all/book", 0));
        return;
      }
      if (!sale && !(who.served && !who.bot)) {
        const fresh = f.filter((p) => !entered.has(p));
        for (const p of who.bot ? fresh : fresh.slice(0, 2)) {
          entered.add(p);
          line.add(now + (who.bot ? 0.05 : r.spread(4, 0.5)), async () => (await want(who, `/places/${p}/book`, 0)) && (who.served = true));
        }
      }
      line.add(now + pause, look);
    };
    line.add(r.u() * (who.bot ? 5 : sale ? 55 : scene.visit), look);
  }
  if (scene.kind === "freed") for (let i = 0; i < scene.places; i++) line.add(r.u() * (end - 2400), async () => free.set("slot" + i, true));

  while (line.heap.length) {
    const e = line.take();
    if (e.t > end + 1800) break;
    now = e.t;
    await e.run();
  }
  if (scene.kind === "inbox") for (let i = taken.length - 1; i > 0; i--) { const j = Math.floor(r.u() * (i + 1)); [taken[i], taken[j]] = [taken[j], taken[i]]; } // the recruiter picks from the pile
  return { taken: taken.slice(0, scene.places), sent: taken.length, requests, reached, people, bots };
}
