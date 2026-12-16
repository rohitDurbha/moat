// Puts the parts together. One Moat protects one site.

import { Visitor, Sight, describe, IDLE } from "./features.js";
import { explain, saysBot } from "./behaviours.js";
import { definePolicy } from "./policy.js";
import { Draw, checkDraw } from "./draw.js";
import { SharedAnswers, LearnedKeys, keepable } from "./share.js";
import { waitingPage } from "./waiting-page.js";

const HOUR = 3600000, DAY = 24 * HOUR;

const json = (status, body, headers = {}) => ({
  status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers }, body: JSON.stringify(body),
});

/** A short fingerprint for comparing bodies. Not for security. */
export function fingerprint(body) {
  const b = typeof body === "string" ? body : body ? new Uint8Array(body.buffer ?? body, body.byteOffset ?? 0, body.byteLength) : "";
  let h = 2166136261;
  for (let i = 0; i < b.length; i++) h = Math.imul(h ^ (typeof b === "string" ? b.charCodeAt(i) : b[i]), 16777619);
  return (h >>> 0).toString(36) + b.length;
}

export class Moat {
  /**
   * @param {object} policy see src/policy.js
   * @param {object} [options]
   * @param {import("./model.js").Model} [options.model] without it, only the counters and the fair rules are used
   * @param {object} [options.remembered] what `moat.usual.toJSON()` gave before a restart
   * @param {() => number} [options.now]
   * @param {(event: object) => void} [options.onDecision]
   */
  constructor(policy, { model = null, remembered = null, now = Date.now, onDecision = () => {}, maxVisitors = 50000 } = {}) {
    Object.assign(this, { policy: definePolicy(policy), model, now, onDecision, maxVisitors });
    this.usual = model ? model.usual() : null; // learns what is usual on this site
    if (remembered) this.usual?.restore(remembered);
    this.visitors = new Map();
    this.draws = new Map(); // key -> Draw that is open or being served
    this.past = new Map(); // draw id -> Draw, for the public record
    this.tickets = new Map(); // ticket -> Draw
    this.sight = new Sight();
    this.shared = new SharedAnswers();
    this.learned = new LearnedKeys();
    this.interest = new Map(); // "show=7" -> who looked at it and when
    this.counts = { requests: 0, pass: 0, shared: 0, wait: 0, slow: 0, confirm: 0, refuse: 0 };
  }

  identify(req) {
    const h = req.headers;
    const address = (this.policy.trustProxy && h["x-forwarded-for"]?.split(",")[0].trim()) || req.ip || "unknown";
    let who = null;
    for (const rule of this.policy.identity) {
      if (rule === "address") who = "address:" + address;
      else if (rule === "address+agent") who = "address:" + address + "|" + (h["user-agent"] ?? "");
      else if (rule.startsWith("header:") && h[rule.slice(7)]) who = rule + "=" + h[rule.slice(7)];
      else if (rule.startsWith("cookie:")) {
        const m = new RegExp(`(?:^|;\\s*)${rule.slice(7).replace(/[^\w-]/g, "")}=([^;]+)`).exec(h.cookie ?? "");
        if (m) who = rule + "=" + m[1];
      }
      if (who) break;
    }
    return { who: who ?? "address:" + address, address };
  }

  visitor(who, now) {
    let v = this.visitors.get(who);
    if (v && now - v.seen > (v.submits.length || v.claims.length ? DAY : IDLE * 4)) v = undefined;
    v ??= { recent: new Visitor(), holds: [], claims: [], lapses: [], submits: [], failures: [], score: null, facts: null, checkedAt: -1 };
    v.seen = now;
    this.visitors.delete(who); // keeps the map ordered by last use
    this.visitors.set(who, v);
    if (this.visitors.size > this.maxVisitors) this.visitors.delete(this.visitors.keys().next().value);
    return v;
  }

  /** How automated a visitor looks and why. The score is null until there is enough to judge. */
  look(v, now) {
    const last = (a, span) => (a.length && now - a[0] >= span ? a.filter((t) => now - t < span) : a);
    v.lapses = last(v.lapses, HOUR);
    v.submits = last(v.submits, DAY);
    v.claims = last(v.claims, DAY);
    v.failures = last(v.failures, HOUR);
    const n = v.recent.length;
    // A new visitor is measured on every request, a busy one on about every tenth.
    const total = v.recent.total;
    if (n >= 3 && (v.facts === null || total < v.checkedAt || total - v.checkedAt >= Math.max(1, n / 20))) {
      v.facts = describe(v.recent, this.sight);
      v.checkedAt = total;
      v.score = this.usual?.ready(total) ? this.model.score(this.usual.compare(total, v.facts)) : null;
    }
    const tally = { lapses: v.lapses.length, submits: v.submits.filter((t) => now - t < HOUR).length, failures: v.failures.length };
    const limit = this.model?.thresholds?.careful ?? 1;
    return { score: v.score, automated: v.score !== null && v.score >= limit, reasons: v.facts ? explain(v.facts, tally) : [], requests: v.recent.total };
  }

  /** Notes who looked at what, such as everyone who opened show 7. */
  notice(params, who, now) {
    for (const [name, value] of Object.entries(params)) {
      const key = name + "=" + value;
      const seen = this.interest.get(key) ?? new Map();
      seen.delete(who);
      seen.set(who, now);
      if (seen.size > 1000) seen.delete(seen.keys().next().value);
      this.interest.delete(key);
      this.interest.set(key, seen);
      if (this.interest.size > 20000) this.interest.delete(this.interest.keys().next().value);
    }
  }

  /** True when enough different visitors want the same thing for speed to matter. */
  contested({ route, params }, now) {
    if (!route.key || params[route.key] === undefined || route.busy <= 1) return true;
    let n = 0;
    for (const t of this.interest.get(route.key + "=" + params[route.key])?.values() ?? []) if (now - t <= route.interest * 1000) n++;
    return n >= route.busy;
  }

  /** What the policy says about this request. Changes nothing except the counters that the limits need. */
  decide(found, v, view, now) {
    const route = found?.route;
    if (!route || route.role === "open") return { action: "pass" };
    switch (route.role) {
      case "availability":
      case "content":
        return { action: "shared" };
      case "hold": {
        const life = route.lifetime * 1000;
        const lapsed = v.holds.filter((t) => now - t >= life);
        v.lapses.push(...lapsed.map((t) => t + life));
        v.holds = v.holds.filter((t) => now - t < life);
        const recent = v.lapses.filter((t) => now - t < route.rest * 1000);
        if (recent.length >= route.lapses)
          return { action: "slow", retry: route.rest, why: `Let ${recent.length} reservations run out. New ones open again after a rest.` };
        if (v.holds.length >= route.perVisitor)
          return { action: "slow", retry: Math.ceil((v.holds[0] + life - now) / 1000), why: `Already holding ${v.holds.length}. Finish or release one first.` };
        break;
      }
      case "claim":
        if (route.perDay > 0 && v.claims.length >= route.perDay)
          return { action: "slow", retry: Math.ceil((v.claims[0] + DAY - now) / 1000), why: `Already took ${v.claims.length} today, which is the limit.` };
        if (route.draw > 0 && (this.running(found, now) || this.contested(found, now))) return { action: "wait" };
        break;
      case "submit": {
        // Short bursts are fine. What counts is the pace over an hour.
        const hour = v.submits.filter((t) => now - t < HOUR);
        const minute = hour.filter((t) => now - t < 60000);
        if (v.submits.length >= route.perDay) return { action: "slow", retry: Math.ceil((v.submits[0] + DAY - now) / 1000), why: `${v.submits.length} sent in the last day. The limit is ${route.perDay}.` };
        if (hour.length >= route.perHour) return { action: "slow", retry: Math.ceil((hour[0] + HOUR - now) / 1000), why: `${hour.length} sent in the last hour. The limit is ${route.perHour}.` };
        if (minute.length >= route.burst) return { action: "slow", retry: Math.ceil((minute[0] + 60000 - now) / 1000), why: `${minute.length} sent in the last minute. Please slow down.` };
        break;
      }
      case "login": {
        const recent = v.failures.filter((t) => now - t < route.rest * 1000);
        if (recent.length >= route.failures) return { action: "slow", retry: Math.ceil((recent[0] + route.rest * 1000 - now) / 1000), why: "Too many failed attempts. Try again later." };
        break;
      }
    }
    if (view.automated && this.policy.stepUp) return { action: "confirm" };
    return { action: "pass" };
  }

  /**
   * Handles one request.
   * @param req { method, path, query, headers (lower case names), ip, body }
   * @param load asks the site itself, returns { status, headers, body }
   */
  async handle(req, load) {
    const now = this.now();
    if (req.path.startsWith("/.moat/")) return this.own(req, now);
    const { who, address } = this.identify(req);
    if (this.policy.allow.includes(address)) return load();
    this.counts.requests++;
    if (this.policy.ignored(req.method, req.path)) return load();

    const v = this.visitor(who, now);
    const found = this.policy.find(req.method, req.path);
    if (found) found.path = req.path;
    if (found) this.notice(found.params, who, now);
    const view = this.look(v, now);
    let decision = this.decide(found, v, view, now);
    if (decision.action === "shared" && found.route.role === "content" && this.isPersonal(req)) decision = { action: "pass" };
    const acting = this.policy.mode === "act";
    const role = found?.route.role ?? null;
    this.counts[decision.action]++;
    this.onDecision({ t: now, who, method: req.method, path: req.path, role, acting, ...decision, score: view.score, reasons: view.reasons });

    if (!acting) {
      const r = await load();
      this.after(req, r, v, role, now);
      return r;
    }
    let answer;
    switch (decision.action) {
      case "shared":
        answer = await this.share(req, found, now, load);
        break;
      case "wait":
        answer = await this.claim(req, found, who, v, now, load);
        break;
      case "slow":
        answer = json(429, { message: decision.why, retry_after: decision.retry }, { "retry-after": String(decision.retry) });
        break;
      case "confirm":
        answer = /text\/html/.test(req.headers.accept ?? "")
          ? { status: 303, headers: { location: `${this.policy.stepUp}?next=${encodeURIComponent(req.path)}`, "cache-control": "no-store" }, body: "" }
          : json(403, { message: "Please confirm who you are", confirm: this.policy.stepUp });
        break;
      default:
        answer = await load();
    }
    this.after(req, answer, v, role, now);
    return answer;
  }

  claimKey({ route, params }, path) {
    return route.match + "|" + (route.key ? (params[route.key] ?? route.key) : path);
  }

  /** True while a draw for the same thing is open or its winners are still choosing. */
  running(found, now) {
    const draw = this.draws.get(this.claimKey(found, found.path));
    return !!draw && !(now >= draw.closes && draw.finished(now));
  }

  isPersonal(req) {
    return this.policy.personal.some((p) => (p.startsWith("cookie:") ? (req.headers.cookie ?? "").includes(p.slice(7) + "=") : req.headers[p]));
  }

  /** Remembers what happened, once the answer is known. */
  after(req, answer, v, role, now) {
    v.recent.add({ t: now, method: req.method, path: req.path, query: req.query, status: answer.status, ref: req.headers.referer ?? "" });
    if (v.recent.total === Sight.AFTER) this.sight.note(v.recent);
    if (this.usual?.wants(v.recent.total) && !saysBot(req.headers["user-agent"])) this.usual.note(v.recent.total, describe(v.recent, this.sight));
    const ok = answer.status < 400 && answer.status !== 202;
    if (role === "hold" && ok) v.holds.push(now);
    if (role === "claim" && ok) (v.holds.shift(), v.claims.push(now));
    if (role === "submit" && ok) v.submits.push(now);
    if (role === "login" && (answer.status === 401 || answer.status === 403 || answer.status === 422)) v.failures.push(now);
  }

  async share(req, { route }, now, load) {
    if (req.method !== "GET" && req.method !== "HEAD") return load();
    const key = route.role === "content" ? this.learned.key(route.match, req.path, req.query) : req.path + "?" + req.query;
    const { answer, shared, left } = await this.shared.get(key, route.refresh, now, async () => {
      const a = await load();
      if (route.role === "content" && keepable(a)) this.learned.learn(route.match, req.path, req.query, fingerprint(a.body));
      return a;
    });
    if (!keepable(answer)) return shared ? load() : answer;
    return { ...answer, headers: { ...answer.headers, "cache-control": `public, max-age=${left}`, "x-moat": shared ? "shared" : "fresh", "x-moat-next": String(left) } };
  }

  async claim(req, { route, params }, who, v, now, load) {
    const pass = req.headers["x-moat-ticket"];
    if (pass) {
      const draw = this.tickets.get(pass);
      if (!draw || draw.byWho.get(who) !== pass) return json(403, { message: "This ticket belongs to someone else or does not exist" });
      if (!(await draw.use(pass, now))) return json(409, { message: "It is not your turn", ...(await draw.status(pass, now)) });
      const answer = await load();
      if (answer.status >= 500) draw.giveBack(pass);
      return answer;
    }
    const key = this.claimKey({ route, params }, req.path);
    let draw = this.draws.get(key);
    if (!draw || (now >= draw.closes && (await draw.settle(now)) && draw.finished(now))) {
      draw = new Draw({ key, opens: now, closes: now + route.draw * 1000, winners: route.winners, pass: route.pass });
      this.draws.set(key, draw);
      this.past.set(draw.id, draw);
      if (this.past.size > 2000) this.past.delete(this.past.keys().next().value);
      await draw.ready;
    } else if (now >= draw.closes && !draw.byWho.has(who)) {
      return json(409, { message: "This draw has closed and its winners are choosing now", draw: draw.id });
    }
    const ticket = draw.enter(who);
    this.tickets.set(ticket, draw);
    if (this.tickets.size > 200000) this.tickets.delete(this.tickets.keys().next().value);
    const status = await draw.status(ticket, now);
    const body = { ticket, draw: draw.id, ...status, status_url: `/.moat/ticket/${ticket}`, proof_url: `/.moat/draw/${draw.id}` };
    if (/text\/html/.test(req.headers.accept ?? "")) return { status: 202, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }, body: waitingPage(req, body) };
    return json(202, body);
  }

  /** Addresses that belong to Moat itself. */
  async own(req, now) {
    const [, , what, id] = req.path.split("/");
    if (what === "ticket" && this.tickets.has(id)) return json(200, await this.tickets.get(id).status(id, now));
    if (what === "draw" && this.past.has(id)) return json(200, await this.past.get(id).proof(now));
    return json(404, { message: "Nothing here" });
  }

  report() {
    return { ...this.counts, visitors: this.visitors.size, answers_fetched: this.shared.fetched, answers_shared: this.shared.served, draws: this.past.size };
  }
}

export { checkDraw };
