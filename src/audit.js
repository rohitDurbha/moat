// Reads a site's own access log and reports what automated visitors cost it and what Moat would change.
// It runs wherever the log is, in a terminal or in a browser tab, and sends nothing anywhere.

import { Visitor, Sight, describe, kindOf, shapeOf, IDLE } from "./features.js";
import { explain, saysBot } from "./behaviors.js";
import { parseLine } from "./logs.js";

const ACTION = [
  [/log-?in|sign-?in|auth|session|password|voucher|coupon|gift-?card/i, "login"],
  [/hold|reserve|cart|basket|lock|seat-?select/i, "hold"],
  [/book|checkout|purchase|buy|order|claim|confirm|enroll|register-for/i, "claim"],
  [/apply|application|submit|contact|enquir|inquir|comment|review|signup|sign-?up/i, "submit"],
];
const FREE = /avail|seat|slot|stock|inventor|calendar|schedule|showtime|timetable|dates?\b|times?\b|appointment|court|tee-?time|listing|vacanc/i;

/** A first guess at the role of a route from its name. People should read it before using it. */
export function guessRole(method, shape) {
  if (method !== "GET" && method !== "HEAD") {
    for (const [re, role] of ACTION) if (re.test(shape)) return role;
    return "open";
  }
  return FREE.test(shape) ? "availability" : "content";
}

/** Turns the busiest routes of a log into the routes of a policy. */
export const toRoutes = (routes) =>
  routes.filter((r) => r.role !== "open" && r.role !== "content").map((r) => ({ match: `${r.method} ${r.shape.replace(/:(n|id|s)\b/g, "*")}`, role: r.role }));

/** Seconds between the first and each later page that a visitor opened, for the last part of the visit. */
const rhythm = (items) => {
  const t = items.filter((r) => r.kind === "page" || r.kind === "call").slice(-48).map((r) => r.t);
  return t.map((x) => Math.round((x - t[0]) * 10) / 10);
};

export class Audit {
  constructor({ model = null, refresh = 10 } = {}) {
    Object.assign(this, { model, refresh, visitors: new Map(), read: 0, skipped: 0, first: Infinity, last: -Infinity });
    this.sight = new Sight();
    this.usual = model ? model.usual({ keep: 4000 }) : null;
    this.full = 5000;
    this.waiting = []; // visits that ended before enough others had been seen to compare them with
    this.routes = new Map();
    this.beats = new Map(); // address -> last beat seen
    this.distinct = 0; // answers the site would have made if every answer lived `refresh` seconds
    this.pages = 0;
    this.totals = { visits: 0, declared: 0, disguised: 0, compared: false, behaviors: {} };
    this.ordinary = []; // the rhythm of a few ordinary visits, to put beside the others
    this.disguised = []; // the busiest visitors that look like people and act like bots
  }

  line(text) {
    const r = parseLine(text);
    if (!r) {
      if (text.trim()) this.skipped++;
      return;
    }
    this.add(r);
    // Visits that ended are scored and forgotten, so a log of any length fits in memory.
    if (this.read % 50000 === 0) for (const [k, v] of this.visitors) if (r.t - v.recent.last > IDLE) this.close(k, v);
  }

  add(r) {
    this.read++;
    if (r.t < this.first) this.first = r.t;
    if (r.t > this.last) this.last = r.t;
    let v = this.visitors.get(r.actor);
    if (v && r.t - v.recent.last > IDLE) {
      this.close(r.actor, v);
      v = undefined;
    }
    if (!v) {
      v = { actor: r.actor, agent: r.agent, recent: new Visitor(), top: new Map(), n: 0, looks: [], from: r.t };
      this.visitors.set(r.actor, v);
    }
    v.recent.add(r);
    v.n++;
    if (v.recent.total === Sight.AFTER) this.sight.note(v.recent);
    const total = v.recent.total;
    if (this.model && (total === 5 || total === 20 || total === 60 || total % 100 === 0)) {
      const x = describe(v.recent, this.sight);
      if (this.usual.wants(total) && !saysBot(r.agent)) this.usual.note(total, x);
      if (v.looks.length < 12) v.looks.push([total, x]);
    }
    const kind = kindOf(r.path);
    if (kind === "page" || kind === "call") {
      this.pages++;
      const shape = shapeOf(r.path);
      const id = `${r.method === "HEAD" ? "GET" : r.method} ${shape}`;
      const route = this.routes.get(id) ?? { id, method: r.method, shape, requests: 0, automated: 0 };
      route.requests++;
      this.routes.set(id, route);
      v.top.set(id, (v.top.get(id) ?? 0) + 1);
      if (r.method === "GET") {
        const address = r.path + "?" + r.query;
        const beat = Math.floor(r.t / (this.refresh * 1000));
        if (this.beats.get(address) !== beat) {
          this.beats.set(address, beat);
          this.distinct++;
          if (this.beats.size > 200000) for (const [k, b] of this.beats) if (b < beat - 1) this.beats.delete(k);
        }
      } else this.distinct++;
    }
  }

  close(key, v) {
    this.visitors.delete(key);
    if (v.recent.length < 3) {
      this.count({ n: v.n, score: null, declared: saysBot(v.agent), reasons: [] });
      return;
    }
    const x = describe(v.recent, this.sight);
    v.looks.push([v.recent.total, x]);
    const visit = { n: v.n, score: null, declared: saysBot(v.agent), actor: v.actor, reasons: explain(x), routes: [...v.top], looks: v.looks, rhythm: rhythm(v.recent.items) };
    this.waiting.push(visit);
    if (this.waiting.length >= this.full) this.judge();
  }

  /** Scores the visits that have ended, as soon as there are enough others to compare them with. */
  judge(last = false) {
    this.waiting = this.waiting.filter((v) => {
      if (this.model && !last && !v.looks.every(([total]) => this.usual.ready(total))) return true;
      for (const [total, x] of v.looks) if (this.usual?.ready(total)) v.score = Math.max(v.score ?? 0, this.model.score(this.usual.compare(total, x)));
      const automated = v.declared || (v.score !== null && v.score >= this.model.thresholds.careful);
      if (automated) for (const [id, n] of v.routes) this.routes.get(id).automated += n;
      this.count({ n: v.n, score: v.score, declared: v.declared, automated, actor: v.actor, reasons: v.reasons, rhythm: v.rhythm, top: v.routes.sort((a, b) => b[1] - a[1])[0]?.[0] });
      return false;
    });
    this.full = Math.max(5000, 2 * this.waiting.length);
  }

  count(v) {
    const t = this.totals;
    t.visits++;
    if (v.score !== null) t.compared = true;
    if (!v.declared && !v.automated && v.rhythm?.length >= 8 && this.ordinary.length < 4) this.ordinary.push(v.rhythm);
    if (v.declared) t.declared += v.n;
    if (!v.automated) return;
    for (const r of v.reasons) t.behaviors[r.name] = (t.behaviors[r.name] ?? 0) + 1;
    if (v.declared) return;
    t.disguised += v.n;
    this.disguised.push(v);
    if (this.disguised.length > 500) this.disguised = this.busiest(50);
  }

  busiest(n) {
    return this.disguised.sort((a, b) => b.n - a.n).slice(0, n);
  }

  finish({ hide = true } = {}) {
    for (const [k, v] of [...this.visitors]) this.close(k, v);
    this.judge(true);
    const t = this.totals;
    const address = (a) => {
      const ip = a.slice(0, a.indexOf("|"));
      return hide ? ip.replace(/(\d+)\.(\d+)$/, "x.x").replace(/(:[0-9a-f]*){4}$/i, ":x") : ip;
    };
    const routes = [...this.routes.values()].sort((a, b) => b.requests - a.requests).slice(0, 25).map((r) => ({ ...r, role: guessRole(r.method, r.shape) }));
    return {
      requests: this.read,
      unreadable: this.skipped,
      from: new Date(this.first).toISOString(),
      to: new Date(this.last).toISOString(),
      sessions: t.visits,
      requests_from: { declared_bots: t.declared, disguised_bots: t.disguised, everyone_else: this.read - t.declared - t.disguised },
      page_requests: this.pages,
      page_requests_with_shared_answers: this.distinct,
      refresh: this.refresh,
      compared: t.compared, // false when there were too few visitors to say what is usual
      behaviors: t.behaviors,
      routes,
      disguised: this.busiest(20).map((v) => ({ address: address(v.actor), requests: v.n, score: Math.round(v.score * 1000) / 1000, route: v.top, reasons: v.reasons.map((r) => r.why), rhythm: v.rhythm })),
      ordinary: this.ordinary,
      policy: { mode: "watch", routes: toRoutes(routes) },
    };
  }
}
