// Plays the same crowd against a site twice, once on its own and once behind Moat.
// The site is a few lines of code. Moat is the real engine from src/, running on a clock that skips ahead.

import { Moat } from "../../src/engine.js";

// One scene for each ready policy. The names match the files in presets/.
export const SCENES = {
  cinema: {
    name: "Cinemas", use: "cinema tickets", kind: "sale", places: 64, each: 2, people: 160, bots: 40, check: 0.5,
    result: "seats went to people",
    story: "A film opens with 64 seats, and 160 people want them. 40 bots refresh the seat map twice a second to buy them first.",
  },
  courts: {
    name: "Sports courts", use: "court bookings", kind: "freed", places: 48, each: 1, people: 60, bots: 12, check: 2, visit: 300, draw: 300, perDay: 2,
    result: "court hours went to people",
    story: "48 canceled court hours come back one by one. 60 people want them, and 12 bots check for them every 2 seconds.",
  },
  appointments: {
    name: "Appointments", use: "appointments", kind: "freed", places: 48, each: 1, people: 90, bots: 20, check: 2, visit: 600, draw: 300, perDay: 1,
    result: "appointments went to people",
    story: "48 canceled appointments, such as driving tests, come back one by one. 90 people want them, and 20 bots check every 2 seconds.",
  },
  restaurants: {
    name: "Restaurants", use: "restaurant tables", kind: "freed", places: 40, each: 1, people: 80, bots: 10, check: 3, visit: 420, draw: 240, perDay: 1,
    result: "tables went to people",
    story: "40 canceled tables come back one by one. 80 people want them, and 10 bots check every 3 seconds so that they can resell them.",
  },
  drops: {
    name: "Sneaker drops", use: "limited releases", kind: "sale", places: 64, each: 1, people: 400, bots: 120, check: 0.3,
    result: "pairs went to people",
    story: "A store releases 64 pairs, and 400 people want them. 120 bots refresh the page about three times a second.",
  },
  jobs: {
    name: "Job boards", use: "job applications", kind: "inbox", places: 64, each: 1, people: 130, bots: 8, check: 4,
    result: "applications that get read came from people",
    story: "A recruiter has time to read 64 applications. 130 people apply, and 8 bots each send another application every 4 seconds.",
  },
  travel: {
    name: "Airlines", use: "flight seats", kind: "held", places: 60, each: 1, people: 70, bots: 6, check: 5,
    result: "seats were paid for by people",
    story: "6 bots reserve every free seat on a flight for ten minutes at a time and never pay. 70 people are trying to buy one of the 60 seats.",
  },
  classes: {
    name: "Class sign-up", use: "class registration", kind: "freed", places: 45, each: 1, people: 100, bots: 12, check: 1, visit: 600, draw: 300, perDay: 1,
    result: "class places went to people",
    story: "45 places open up as students drop a course. 100 students want them, and 12 bots check every second.",
  },
  archive: {
    name: "Libraries", use: "an online library", kind: "server", places: 64, each: 1, people: 64, bots: 8, check: 0.05,
    result: "readers got the page they asked for",
    story: "8 bots copy the same 300 pages of an online library without a pause, and the server can only build 12 pages a second. 64 readers each need one page as well.",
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
  if (scene.kind === "held") return holds(scene, { people, bots, guarded, r, line });
  if (scene.kind === "server") return server(scene, { people, bots, guarded, r, line });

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
  const end = scene.kind === "sale" ? 240 : scene.kind === "freed" ? 7200 : 28800;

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
    line.add(r.u() * (who.bot ? Math.max(5, scene.check) : sale ? 55 : scene.visit), look);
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

/** Seats that scripts keep on hold and never pay for. A place counts for people once somebody has paid. */
async function holds(scene, { people, bots, guarded, r, line }) {
  let now = 0, requests = 0, reached = 0;
  const end = 10800, seats = Array.from({ length: scene.places }, () => ({ until: 0, by: "", paid: 0 })), taken = [];
  const engine = guarded && new Moat({
    mode: "act", identity: ["header:x-user"],
    routes: [
      { match: "GET /seats", role: "availability", refresh: 10 },
      { match: "POST /seats/:id/hold", role: "hold", perVisitor: 2, lifetime: 600, lapses: 3, rest: 7200 },
      { match: "POST /seats/:id/pay", role: "claim", draw: 0 },
    ],
  }, { now: () => 1.8e12 + now * 1000 });
  const ask = async (who, method, path) => {
    requests++;
    const site = async () => {
      reached++;
      if (method === "GET") return { status: 200, headers: {}, body: JSON.stringify(seats.flatMap((s, i) => (!s.paid && s.until <= now ? [i] : []))) };
      const [, , id, what] = path.split("/"), s = seats[id];
      if (what === "hold") {
        if (s.paid || s.until > now) return { status: 409, headers: {}, body: "" };
        Object.assign(s, { until: now + 600, by: who });
        return { status: 200, headers: {}, body: "" };
      }
      if (s.by !== who || s.until < now) return { status: 409, headers: {}, body: "" };
      s.paid = 1;
      taken.push({ who, bot: false, t: now });
      return { status: 200, headers: {}, body: "" };
    };
    return engine ? engine.handle({ method, path, query: "", headers: { "x-user": who }, ip: "", body: "" }, site) : site();
  };
  for (let b = 1; b <= bots; b++) {
    const look = async () => {
      for (const i of JSON.parse((await ask("bot " + b, "GET", "/seats")).body)) if ((await ask("bot " + b, "POST", `/seats/${i}/hold`)).status === 429) break;
      if (now < end) line.add(now + scene.check * (0.9 + 0.2 * r.u()), look);
    };
    line.add(r.u() * scene.check, look);
  }
  for (let p = 1; p <= people; p++) {
    let tries = 0;
    const look = async () => {
      const free = JSON.parse((await ask("person " + p, "GET", "/seats")).body);
      const i = free[Math.floor(r.u() * free.length)];
      if (free.length && (await ask("person " + p, "POST", `/seats/${i}/hold`)).status === 200) return line.add(now + r.spread(120, 0.4), () => ask("person " + p, "POST", `/seats/${i}/pay`));
      if (++tries < 4) line.add(now + r.spread(600, 0.4), look);
    };
    line.add(60 + r.u() * end * 0.75, look);
  }
  while (line.heap.length) {
    const e = line.take();
    if (e.t > end) break;
    now = e.t;
    await e.run();
  }
  for (let i = taken.length, b = 0; i < scene.places; i++) taken.push({ who: "bot " + (1 + (b++ % Math.max(1, bots))), bot: true, t: end });
  return { taken: taken.slice(0, scene.places), requests, reached, people, bots };
}

/** A server that can build a few pages a second. A reader who is turned away three times gives up. */
async function server(scene, { people, bots, guarded, r, line }) {
  let now = 0, second = -1, built = 0, requests = 0, reached = 0;
  const end = 120, pages = 300, power = 12, taken = [];
  const engine = guarded && new Moat({ mode: "act", routes: [{ match: "GET /**", role: "content", refresh: 300 }] }, { now: () => 1.8e12 + now * 1000 });
  const ask = async (who, page) => {
    requests++;
    const site = async () => {
      reached++;
      if (Math.floor(now) !== second) (second = Math.floor(now)), (built = 0);
      return { status: ++built > power ? 503 : 200, headers: {}, body: "page" };
    };
    return (await (engine ? engine.handle({ method: "GET", path: "/page/" + page, query: "", headers: {}, ip: who, body: "" }, site) : site())).status === 200;
  };
  const any = () => Math.floor(r.u() * pages);
  for (let b = 1; b <= bots; b++) {
    const next = async () => (await ask("bot " + b, any()), now < end && line.add(now + scene.check * (0.8 + 0.4 * r.u()), next));
    line.add(r.u(), next);
  }
  for (let p = 1; p <= people; p++) {
    let tries = 0;
    const page = any(), open = async () => {
      if (await ask("person " + p, page)) return taken.push({ who: "person " + p, bot: false, t: now });
      if (++tries < 3) return line.add(now + r.spread(3, 0.3), open);
      taken.push({ who: "bot " + (1 + (p % Math.max(1, bots))), bot: true, t: now });
    };
    line.add(10 + r.u() * (end - 30), open);
  }
  while (line.heap.length) {
    const e = line.take();
    now = e.t;
    await e.run();
  }
  return { taken, requests, reached, people, bots };
}

/** How often one script wins one of eight places against 120 people when it looks every `check` seconds. */
export async function race(check, { moat = false, runs = 200 } = {}) {
  const scene = { kind: "sale", places: 8, each: 1, people: 120, bots: 1, check };
  let won = 0;
  for (let seed = 1; seed <= runs; seed++) won += (await play(scene, { moat, seed })).taken.some((x) => x.bot);
  return won / runs;
}
