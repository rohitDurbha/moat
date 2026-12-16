import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { gzipSync } from "node:zlib";
import { Moat, checkDraw } from "../src/index.js";
import { proxy, middleware } from "../src/adapters/node.js";
import { protect } from "../src/adapters/fetch.js";
import { cinema } from "../examples/cinema-site.js";

const listen = async (server) => (server.listen(0, "127.0.0.1"), await once(server, "listening"), `http://127.0.0.1:${server.address().port}`);
const policy = {
  mode: "act", identity: ["header:x-user", "address"],
  routes: [
    { match: "GET /showtimes/:show/seats", role: "availability", refresh: 60 },
    { match: "POST /showtimes/:show/book", role: "claim", key: "show", draw: 1, winners: 1, pass: 5, busy: 1 },
  ],
};

test("the proxy protects a real site from start to finish", async (t) => {
  const site = cinema({ seats: 1 });
  const front = proxy(new Moat(policy), await listen(site));
  const url = await listen(front);
  t.after(() => (site.closeAllConnections(), site.close(), front.closeAllConnections(), front.close()));

  const looks = await Promise.all(Array.from({ length: 200 }, () => fetch(`${url}/showtimes/7/seats`).then((r) => r.json())));
  assert.ok(looks.every((l) => l.free === 1));
  assert.ok(site.stats.drawn <= 2, `the site answered ${site.stats.drawn} times for 200 visitors`);

  const enter = (user) => fetch(`${url}/showtimes/7/book`, { method: "POST", headers: { "x-user": user } });
  const entries = await Promise.all(["bot", "ann", "ben"].map(async (u) => [u, await (await enter(u)).json()]));
  assert.equal(site.stats.booked.length, 0);
  await new Promise((r) => setTimeout(r, 1100));
  const results = [];
  for (const [user, e] of entries) results.push((await fetch(`${url}/showtimes/7/book`, { method: "POST", headers: { "x-user": user, "x-moat-ticket": e.ticket } })).status);
  assert.deepEqual(results.toSorted(), [200, 409, 409]);
  assert.equal(site.stats.booked.length, 1);
  assert.equal((await checkDraw(await (await fetch(url + entries[0][1].proof_url)).json())).fair, true);
});

test("the proxy passes through packed answers, cookies, errors and bodies", async (t) => {
  const site = http.createServer((req, res) => {
    if (req.url === "/zip") return res.writeHead(200, { "content-encoding": "gzip", "content-type": "text/plain" }).end(gzipSync("hello"));
    if (req.url === "/cookies") return res.writeHead(200, { "set-cookie": ["a=1", "b=2"] }).end("x");
    if (req.url === "/echo") return req.pipe(res);
    if (req.url === "/headers") return res.end(JSON.stringify(req.headers));
    res.writeHead(503).end("busy");
  });
  const front = proxy(new Moat(policy), await listen(site));
  const url = await listen(front);
  t.after(() => (site.closeAllConnections(), site.close(), front.closeAllConnections(), front.close()));
  assert.equal(await (await fetch(url + "/zip")).text(), "hello");
  assert.deepEqual((await fetch(url + "/cookies")).headers.getSetCookie(), ["a=1", "b=2"]);
  const big = "é".repeat(50000);
  assert.equal(await (await fetch(url + "/echo", { method: "POST", body: big })).text(), big);
  assert.equal((await fetch(url + "/nothing")).status, 503);
  const h = await (await fetch(url + "/headers", { headers: { "x-moat-ticket": "secret" } })).json();
  assert.equal(h["x-moat-ticket"], undefined);
  assert.equal(h["x-forwarded-for"], "127.0.0.1");
});

test("a site that is down gives a clear error", async (t) => {
  const front = proxy(new Moat(policy), "http://127.0.0.1:1");
  const url = await listen(front);
  t.after(() => (front.closeAllConnections(), front.close()));
  assert.equal((await fetch(url + "/")).status, 502);
});

test("the middleware shares answers inside an app", async (t) => {
  const guard = middleware(new Moat(policy));
  let drawn = 0;
  const app = http.createServer((req, res) => guard(req, res, (...given) => {
    assert.deepEqual(given, [], "anything passed to next() counts as an error in Express");
    drawn++;
    res.setHeader("content-type", "application/json");
    res.write('{"free":');
    res.end("3}");
  }));
  const url = await listen(app);
  t.after(() => (app.closeAllConnections(), app.close()));
  const all = await Promise.all(Array.from({ length: 50 }, () => fetch(`${url}/showtimes/1/seats`).then((r) => r.json())));
  assert.ok(all.every((a) => a.free === 3));
  assert.ok(drawn <= 2);
});

test("the web standard adapter keeps cookies and shares answers", async () => {
  let drawn = 0;
  const site = protect(new Moat(policy), async (request) => {
    drawn++;
    if (new URL(request.url).pathname === "/in") return new Response("in", { headers: [["set-cookie", "a=1"], ["set-cookie", "b=2"]] });
    return new Response("seats");
  });
  for (let i = 0; i < 10; i++) assert.equal(await (await site(new Request("https://x/showtimes/1/seats"))).text(), "seats");
  assert.equal(drawn <= 2, true);
  assert.deepEqual((await site(new Request("https://x/in"))).headers.getSetCookie(), ["a=1", "b=2"]);
});
