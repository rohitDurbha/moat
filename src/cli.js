#!/usr/bin/env node
import { createReadStream, existsSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { createGunzip } from "node:zlib";
import { parseArgs } from "node:util";
import { Model } from "./model.js";
import { Moat } from "./engine.js";
import { Audit, toRoutes } from "./audit.js";
import { checkDraw } from "./draw.js";
import { suggestRoles } from "./suggest.js";
import { PRESETS } from "./presets.js";

const HELP = `Moat takes the speed advantage away from bots.

  moat audit access.log             what automated visitors cost you, read on your own machine
  moat proxy --to https://tickets.example.com --policy cinema [--port 8080]
                                    stand in front of a site written in any language
  moat suggest access.log           write a first policy from the routes in a log
  moat check proof.json             confirm that a closed draw was fair

  --to         the address of your site. Moat can run on any machine that can reach it
  --policy     a file, or the name of a ready policy
               (${Object.keys(PRESETS).join(", ")})
  --act        let the proxy act. Without it, it only records what it would have done
  --refresh n  seconds that an answer is shared for in the audit (10)
  --remember f keep what is usual on your site in the file f, so that a restart does not lose it.
               The audit can write this file and the proxy can start from it. It holds no addresses.
  --json       print the full audit as JSON
  --ai         let a free language model name the routes in \`suggest\`. It is sent route names such as
               "GET /showtimes/:n/seats" and nothing else. Needs OPENROUTER_API_KEY, and only models
               with a price of zero are used.`;

const here = new URL(".", import.meta.url);
const model = () => new Model(JSON.parse(readFileSync(new URL("model.json", here))));
const { values: o, positionals: [command, file] } = parseArgs({
  allowPositionals: true,
  options: {
    to: { type: "string" }, policy: { type: "string" }, port: { type: "string" }, act: { type: "boolean" },
    refresh: { type: "string", default: "10" }, json: { type: "boolean" }, ai: { type: "boolean" }, remember: { type: "string" }, help: { type: "boolean", short: "h" }, "show-addresses": { type: "boolean" },
  },
});

async function audit() {
  if (!file || !existsSync(file)) fail(`There is no file at ${file ?? "(nothing given)"}`);
  const a = new Audit({ model: model(), refresh: Number(o.refresh) });
  let s = createReadStream(file);
  if (file.endsWith(".gz")) s = s.pipe(createGunzip());
  for await (const l of createInterface({ input: s, crlfDelay: Infinity })) a.line(l);
  if (!a.read) fail("None of the lines could be read. Apache, Nginx, Caddy, Cloudflare and JSON logs are understood.");
  const report = a.finish({ hide: !o["show-addresses"] });
  if (o.remember) writeFileSync(o.remember, JSON.stringify(a.usual));
  return report;
}

function fail(message) {
  console.error(message);
  process.exit(1);
}
const pct = (a, b) => `${((100 * a) / Math.max(1, b)).toFixed(1)}%`;
const num = (n) => n.toLocaleString("en-US");

if (o.help || !command) console.log(HELP);
else if (command === "audit") {
  const r = await audit();
  if (o.json) console.log(JSON.stringify(r, null, 2));
  else {
    const q = r.requests_from;
    console.log(`\n${num(r.requests)} requests from ${r.from.slice(0, 16)} to ${r.to.slice(0, 16)}`);
    if (r.unreadable) console.log(`${num(r.unreadable)} lines could not be read`);
    console.log(`\nBots that say so       ${num(q.declared_bots).padStart(12)}  ${pct(q.declared_bots, r.requests)}`);
    console.log(`Bots that look like people ${num(q.disguised_bots).padStart(8)}  ${pct(q.disguised_bots, r.requests)}`);
    console.log(`Everyone else          ${num(q.everyone_else).padStart(12)}  ${pct(q.everyone_else, r.requests)}`);
    console.log(`\nSharing each answer for ${r.refresh} seconds turns ${num(r.page_requests)} page requests into ${num(r.page_requests_with_shared_answers)}, ${pct(r.page_requests - r.page_requests_with_shared_answers, r.page_requests)} fewer.`);
    console.log("\nBusiest routes");
    for (const x of r.routes.slice(0, 10)) console.log(`  ${num(x.requests).padStart(9)}  ${pct(x.automated, x.requests).padStart(6)} automated  ${x.id}`);
    if (!r.compared) console.log("\nThere are too few visitors in this log to tell disguised bots from people. A few days of traffic is usually enough.");
    if (r.disguised.length) console.log("\nBots that look like people");
    for (const x of r.disguised.slice(0, 10)) console.log(`  ${x.address.padEnd(18)} ${num(x.requests).padStart(7)}  ${x.reasons[0] ?? "Unusual mix of requests"}`);
    console.log("\nRun again with --json for everything, or `moat suggest` for a first policy.");
  }
} else if (command === "suggest") {
  const { routes } = await audit();
  if (o.ai && !process.env.OPENROUTER_API_KEY) fail("Set OPENROUTER_API_KEY to use --ai. A free account at openrouter.ai is enough.");
  const { roles, by } = await suggestRoles(routes.map((r) => `${r.method} ${r.shape}`), { key: o.ai ? process.env.OPENROUTER_API_KEY : undefined });
  routes.forEach((r, i) => (r.role = roles[i]));
  console.error(`Roles were worked out from ${by === "names" ? "the names of the routes" : by}. Read them before you use them.`);
  console.log(JSON.stringify({ name: "my site", identity: ["cookie:session", "address"], mode: "watch", routes: toRoutes(routes) }, null, 2));
} else if (command === "check") {
  const r = await checkDraw(JSON.parse(readFileSync(file)));
  console.log(r.fair ? `Fair. ${r.entries} entries, and the order is the one the sealed seed gives.` : `Not fair. ${r.reason}.`);
  process.exit(r.fair ? 0 : 1);
} else if (command === "proxy") {
  // A container host usually passes settings as environment variables, so those work as well.
  const to = o.to ?? process.env.MOAT_TO, name = o.policy ?? process.env.MOAT_POLICY, port = Number(o.port ?? process.env.PORT ?? 8080);
  if (!to || !name) fail("The proxy needs the address of your site (--to) and a policy (--policy)");
  const origin = /^https?:\/\//.test(to) ? to : `https://${to}`;
  if (!URL.canParse(origin)) fail(`"${to}" is not an address. Write it like https://tickets.example.com`);
  if (!PRESETS[name] && !existsSync(name)) fail(`There is no file and no ready policy called "${name}". The ready ones are ${Object.keys(PRESETS).join(", ")}.`);
  const { proxy } = await import("./adapters/node.js");
  const policy = PRESETS[name] ? { ...PRESETS[name] } : JSON.parse(readFileSync(name));
  if (o.act || process.env.MOAT_MODE === "act") policy.mode = "act";
  const moat = new Moat(policy, {
    model: model(),
    remembered: o.remember && existsSync(o.remember) ? JSON.parse(readFileSync(o.remember)) : null,
    onDecision: (d) => d.action !== "pass" && console.log(JSON.stringify({ t: new Date(d.t).toISOString(), action: d.action, acting: d.acting, route: `${d.method} ${d.path}`, score: d.score && Math.round(d.score * 1000) / 1000, why: d.why ?? d.reasons[0]?.why })),
  });
  if (o.remember) {
    const save = () => writeFileSync(o.remember, JSON.stringify(moat.usual));
    setInterval(save, 300000).unref();
    for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => (save(), process.exit(0)));
  }
  proxy(moat, origin).listen(port, () => console.error(`Moat is on port ${port} in front of ${origin}, mode "${moat.policy.mode}"`));
} else fail(HELP);
