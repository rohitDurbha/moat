// Reads the three public data sets and writes one row per visitor snapshot.
// The behavior numbers come from src/features.js, the same file that runs in production.
// usage: node training/prepare.mjs <source> <input> <output.csv.gz> [extra]
import { createReadStream, createWriteStream, readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { createGzip, createGunzip } from "node:zlib";
import { createHash } from "node:crypto";
import { FEATURES, IDLE, Visitor, describe, kindOf } from "../src/features.js";
import { parseLine, parseTime, splitTarget } from "../src/logs.js";
import { PageLoads, PLANS, play, random } from "./compose.mjs";
import { DWELL, Usual as UsualPause, describeDwell, pauses } from "./dwell.mjs";

const [source, input, output, extra] = process.argv.slice(2);
const STEPS = new Set([3, 5, 8, 12, 20, 35, 60, 100, 200]);
const short = (s) => createHash("sha256").update("moat" + s).digest("hex").slice(0, 12);

// Names that robots give themselves. Used only for labels, never as an input to the model.
const DECLARED =
  /bot\b|bot[\/;_-]|crawl|spider|slurp|archiver|facebookexternalhit|whatsapp|telegram|preview|monitor|uptime|pingdom|curl|wget|python|java\/|okhttp|go-http|libwww|httpclient|scrapy|phantom|headless|feed|fetch|scan|checker|validator|lighthouse|google-|mediapartners|bingpreview|yandex|baidu|sogou|semrush|ahrefs|mj12|dotbot|petal|seznam|exabot|qwant|duckduck/i;
const family = (agent) => {
  const m = /([a-z][\w.-]*(?:bot|crawler|spider|slurp|archiver|preview|monitor|checker|fetcher|feed\w*)[\w-]*)/i.exec(agent);
  return (m ? m[1] : agent.split(/[\/ ]/)[0] || "unnamed").toLowerCase().replace(/[\d.]+$/, "");
};
const RENTED = /amazonaws|googleusercontent|compute|cloud|hosting|hosted|server|vps|dedicated|ovh|hetzner|your-server|digitalocean|linode|contabo|leaseweb|azure|static\.\d+.*clients|datacenter|colo/i;

const gz = createGzip();
gz.pipe(createWriteStream(output));
const columns = ["source", "session", "group", "label", "kind", "view", "at", "last", "total", ...FEATURES];
gz.write(columns.join(",") + "\n");
const counts = {};
const pages = new PageLoads();
// Experiment E5 keeps the pauses of every written visit and writes its two numbers to a second file at the end,
// once the site's usual pause after each address is known from all visits.
const usualPause = new UsualPause();
const kept = [];
const intern = new Map();

// Every session is written as the site saw it, and once more as a site with less to see would have recorded it.
// "pages" leaves out images and scripts, as when they come from another host. "bare" has no referrers either.
const VIEWS = {
  full: { assets: true, referrers: true },
  pages: { assets: false, referrers: true },
  bare: { assets: false, referrers: false },
};

function emit(session) {
  // session: { id, group, label, kind, rows[] }
  if (!write(session, session.rows, "full")) return;
  counts[session.kind] = (counts[session.kind] ?? 0) + 1;
  const bare = parseInt(short(session.id).slice(0, 4), 16) % 3 === 0;
  const rows = session.rows.filter((r) => !["image", "code"].includes(kindOf(r.path)));
  write(session, bare ? rows.map((r) => ({ ...r, ref: "" })) : rows, bare ? "bare" : "pages");
}

function write(session, rows, view) {
  if (rows.length < 3) return false;
  const v = new Visitor();
  const out = new Map();
  for (const r of rows) {
    v.add(r);
    if (v.length && (STEPS.has(v.total) || r === rows[rows.length - 1])) out.set(v.total, describe(v, VIEWS[view]));
  }
  if (v.length < 3) return false;
  const ps = pauses(rows).map((p) => ({ ...p, address: intern.get(p.address) ?? (intern.set(p.address, intern.size), intern.size - 1) }));
  // Only full views feed the table, so a visit counts once. Phase 2 of the study never feeds it.
  const feeds = view === "full" && !String(session.kind).startsWith("phase2");
  if (feeds) usualPause.add(ps);
  kept.push({ id: session.id, view, steps: [...out.keys()], ps, own: !String(session.kind).startsWith("phase2") });
  for (const [at, f] of out) {
    const nums = Array.from(f, (x) => (Number.isNaN(x) ? "" : Math.round(x * 1e5) / 1e5));
    gz.write([source, session.id, session.group, session.label, session.kind, view, at, at === v.total ? 1 : 0, v.total, ...nums].join(",") + "\n");
  }
  return true;
}

/** Splits each visitor's requests into sessions and hands every finished session on. */
class Sessions {
  constructor(tag) {
    this.tag = tag;
    this.open = new Map();
    this.n = 0;
    this.clock = 0;
  }
  add(key, r, sort) {
    let s = this.open.get(key);
    if (s && r.t - s.last > IDLE) {
      this.close(key, s);
      s = undefined;
    }
    if (!s) {
      const tag = this.tag(key, r);
      if (tag === null) return;
      s = { ...tag, id: short(key + "#" + this.n++), rows: [], last: r.t };
      this.open.set(key, s);
    }
    s.last = Math.max(s.last, r.t);
    if (s.rows.length < 4000) s.rows.push(r);
    if (++this.clock % 200000 === 0) for (const [k, o] of this.open) if (r.t - o.last > IDLE) this.close(k, o);
  }
  close(key, s) {
    s.rows.sort((a, b) => a.t - b.t);
    emit(s);
    if (s.label === 0) pages.add(s.rows);
    this.open.delete(key);
  }
  end() {
    for (const [k, s] of [...this.open]) this.close(k, s);
  }
}

/** Adds bots that drive a real browser, built from page loads that people made on this same site. */
function compose(each) {
  pages.finish();
  console.log("page loads", pages.loads.length, "shapes", pages.shapes.length, "starting pages", pages.starts.length);
  const r = random(source === "shop" ? 11 : 22);
  for (const plan of Object.keys(PLANS)) {
    for (let i = 0; i < each; i++) {
      const start = pages.loads[0].page.t + r.range(0, 4 * 86400000);
      const { style, rows } = play(plan, r, pages, start);
      emit({ id: short(plan + i + source), group: "plan:" + plan, label: 1, kind: `composed:${plan}:${style}`, rows });
    }
  }
}

async function* lines(path) {
  let stream = createReadStream(path);
  if (path.endsWith(".gz")) stream = stream.pipe(createGunzip());
  for await (const line of createInterface({ input: stream, crlfDelay: Infinity })) yield line;
}

if (source === "shop") {
  const hosts = new Map();
  for await (const line of lines(extra)) {
    const [ip, host] = line.split(",");
    if (host) hosts.set(ip, host);
  }
  const kept = {};
  const s = new Sessions((key, r) => {
    const ip = key.slice(0, key.indexOf("|"));
    const host = hosts.get(ip) ?? "";
    if (DECLARED.test(r.agent) || !r.agent) {
      const f = family(r.agent);
      kept[f] = (kept[f] ?? 0) + 1;
      return kept[f] > 2500 ? null : { group: "bot:" + f, label: 1, kind: "declared" };
    }
    if (RENTED.test(host)) return { group: "ip:" + short(ip), label: -1, kind: "rented" };
    // Keep one in three of the many ordinary visitors, chosen by address so a visitor is always in or out.
    return parseInt(short(ip).slice(0, 6), 16) % 3 ? null : { group: "ip:" + short(ip), label: 0, kind: "browser" };
  });
  for await (const line of lines(input)) {
    const r = parseLine(line);
    if (r) s.add(r.actor, r);
  }
  s.end();
  compose(1200);
} else if (source === "library") {
  const kept = {};
  const s = new Sessions((key, r) => {
    if (DECLARED.test(r.agent) || !r.agent || r.agent === "-") {
      const f = family(r.agent);
      kept[f] = (kept[f] ?? 0) + 1;
      return kept[f] > 2500 ? null : { group: "bot:" + f, label: 1, kind: "declared" };
    }
    return { group: "ip:" + short(key.slice(0, key.indexOf("|"))), label: 0, kind: "browser" };
  });
  for await (const line of lines(input)) {
    const i = line.indexOf(":{");
    if (i < 0) continue;
    let o;
    try {
      o = JSON.parse(line.slice(i + 1).replace(/,\s*$/, "").replace(/\}\}\s*$/, "}"));
    } catch {
      continue;
    }
    if (!o.method || !o.resource) continue;
    const [path, query] = splitTarget(o.resource);
    const agent = o.useragent ?? "";
    s.add(`${o.ip}|${agent}`, {
      t: Date.parse(o.timestamp), method: o.method, path, query, status: Number(o.response), bytes: Number(o.bytes) || 0,
      ref: o.referrer === "-" ? "" : (o.referrer ?? ""), agent,
    });
  }
  s.end();
  compose(1200);
} else if (source === "study") {
  // input is the unpacked folder. Labels come from the authors, who ran the scripted visitors themselves.
  const { globSync } = await import("node:fs");
  const label = new Map();
  for (const f of globSync(`${input}/phase*/annotations/**/*`)) {
    let text;
    try {
      text = readFileSync(f, "utf8");
    } catch {
      continue;
    }
    const phase = /phase\d/.exec(f)[0];
    for (const l of text.split(/\r?\n/)) {
      const [id, ...w] = l.trim().split(/\s+/);
      if (id && w.length) label.set(id, { phase, who: w.join("_") });
    }
  }
  const byId = new Map();
  const posts = new Map();
  const LINE = /^(\S*) \S+ \[([^\]]+)\] "([^"]*)" (\d{3}) (\S+) "([^"]*)" (\S+) "([^"]*)"/;
  for (const f of globSync(`${input}/phase*/data/web_logs/**/*.log`)) {
    for await (const line of lines(f)) {
      const m = LINE.exec(line);
      if (!m || !(label.has(m[7]) || label.has(m[7] + "_0"))) continue;
      const [method, target] = m[3].split(" ");
      if (!target) continue;
      const [path, query] = splitTarget(target);
      if (method === "POST") {
        // The study pages report mouse positions every two seconds, for people and bots alike. A site owner
        // would list such an address under "ignore", so it is left out here as well.
        posts.set(path, (posts.get(path) ?? 0) + 1);
        continue;
      }
      if (!byId.has(m[7])) byId.set(m[7], []);
      byId.get(m[7]).push({ t: parseTime(m[2]), method, path, query, status: Number(m[4]), bytes: Number(m[5]) || 0, ref: m[6] === "-" ? "" : m[6] });
    }
  }
  console.log("left out", [...posts]);
  const writeStudy = (id, rows) => {
    const { phase, who } = label.get(id);
    emit({ id: short(id), group: short(id.replace(/_\d+$/, "")), label: who === "human" ? 0 : 1, kind: `${phase}:${who}`, rows });
  };
  for (const [id, rows] of byId) {
    rows.sort((a, b) => a.t - b.t);
    if (label.has(id)) {
      writeStudy(id, rows);
      continue;
    }
    // Phase 2 lists visits as <session>_0, <session>_1 and so on. A visit ends after half an hour without a request.
    const visits = [[]];
    for (const r of rows) {
      const v = visits[visits.length - 1];
      if (v.length && r.t - v[v.length - 1].t > IDLE) visits.push([r]);
      else v.push(r);
    }
    const listed = [...label.keys()].filter((k) => k.startsWith(id + "_")).length;
    if (listed !== visits.length) console.log("visits", visits.length, "listed", listed);
    visits.forEach((v, i) => label.has(`${id}_${i}`) && writeStudy(`${id}_${i}`, v));
  }
} else throw new Error("unknown source " + source);

gz.end();
await new Promise((r) => gz.on("close", r));
console.log(source, counts);

const dz = createGzip();
const dwellFile = output.replace(/\.csv\.gz$/, ".dwell.csv.gz");
dz.pipe(createWriteStream(dwellFile));
dz.write(["session", "view", "at", ...DWELL].join(",") + "\n");
let known = 0;
for (const k of kept) {
  for (const [at, f] of describeDwell(usualPause, k.ps, k.steps, k.own)) {
    if (!Number.isNaN(f[0])) known++;
    dz.write([k.id, k.view, at, ...Array.from(f, (x) => (Number.isNaN(x) ? "" : Math.round(x * 1e5) / 1e5))].join(",") + "\n");
  }
}
dz.end();
await new Promise((r) => dz.on("close", r));
console.log("dwell rows with numbers", known, "addresses", intern.size, "pauses", usualPause.site.n);
