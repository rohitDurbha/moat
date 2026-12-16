import test from "node:test";
import assert from "node:assert/strict";
import { Moat } from "../src/engine.js";
import { clock, ask, ok, fakeModel } from "./helpers.js";

const policy = (extra = {}) => ({
  mode: "act",
  identity: ["header:x-user", "address"],
  routes: [
    { match: "GET /shows/:id/seats", role: "availability", refresh: 10 },
    { match: "POST /shows/:id/hold", role: "hold", perVisitor: 2, lifetime: 300, lapses: 3, rest: 900 },
    { match: "POST /shows/:id/book", role: "claim", key: "id", draw: 20, winners: 1, pass: 60, busy: 1 },
    { match: "POST /jobs/:id/apply", role: "submit", perHour: 10, burst: 3 },
    { match: "POST /login", role: "login", failures: 3, rest: 600 },
    { match: "GET /films/*", role: "content", refresh: 60 },
  ],
  ...extra,
});
const body = (a) => JSON.parse(a.body);

test("watch mode never changes an answer, and says what it would have done", async () => {
  const now = clock(), seen = [];
  const m = new Moat(policy({ mode: "watch" }), { now, onDecision: (d) => seen.push(d.action) });
  let loads = 0;
  for (let i = 0; i < 5; i++) assert.equal((await m.handle(ask("GET", "/shows/7/seats"), async () => (loads++, { status: 200, headers: {}, body: "x" }))).body, "x");
  await m.handle(ask("POST", "/shows/7/book"), ok("booked"));
  assert.equal(loads, 5);
  assert.deepEqual(seen, ["shared", "shared", "shared", "shared", "shared", "wait"]);
});

test("availability is shared and says when the next answer comes", async () => {
  const now = clock(), m = new Moat(policy(), { now });
  let loads = 0;
  const load = async () => (loads++, { status: 200, headers: {}, body: "free" });
  for (let i = 0; i < 50; i++) await m.handle(ask("GET", "/shows/7/seats", { ip: "10.0.0." + i }), load);
  assert.equal(loads, 1);
  const a = await m.handle(ask("GET", "/shows/7/seats"), load);
  assert.equal(a.headers["x-moat"], "shared");
  assert.match(a.headers["cache-control"], /public, max-age=\d+/);
});

test("booking goes through a draw and only the winner reaches the site", async () => {
  const now = clock(), m = new Moat(policy(), { now });
  let booked = 0;
  const load = async () => (booked++, { status: 200, headers: {}, body: "booked" });
  const people = ["ann", "ben", "cat", "dan"];
  const tickets = {};
  for (const p of people) {
    const a = await m.handle(ask("POST", "/shows/7/book", { headers: { "x-user": p } }), load);
    assert.equal(a.status, 202);
    tickets[p] = body(a).ticket;
  }
  assert.equal(booked, 0);
  now.pass(21);
  let done = 0;
  for (const p of people) {
    const a = await m.handle(ask("POST", "/shows/7/book", { headers: { "x-user": p, "x-moat-ticket": tickets[p] } }), load);
    if (a.status === 200) done++;
    else assert.equal(a.status, 409);
  }
  assert.equal(done, 1);
  assert.equal(booked, 1);
});

test("a ticket cannot be handed to somebody else", async () => {
  const now = clock(), m = new Moat(policy(), { now });
  const t = body(await m.handle(ask("POST", "/shows/7/book", { headers: { "x-user": "ann" } }), ok())).ticket;
  now.pass(21);
  const a = await m.handle(ask("POST", "/shows/7/book", { headers: { "x-user": "eve", "x-moat-ticket": t } }), ok("booked"));
  assert.equal(a.status, 403);
});

test("asking a hundred times is still one entry", async () => {
  const now = clock(), m = new Moat(policy(), { now });
  const all = new Set();
  for (let i = 0; i < 100; i++) all.add(body(await m.handle(ask("POST", "/shows/7/book", { headers: { "x-user": "bot" } }), ok())).ticket);
  assert.equal(all.size, 1);
});

test("the public record of a draw can be read and hides who took part", async () => {
  const now = clock(), m = new Moat(policy(), { now });
  const a = body(await m.handle(ask("POST", "/shows/7/book", { headers: { "x-user": "ann" } }), ok()));
  now.pass(21);
  const p = await m.handle(ask("GET", a.proof_url), ok());
  assert.equal(p.status, 200);
  assert.ok(!p.body.includes("ann"));
  assert.equal(body(p).entries.length, 1);
});

test("browsers get a page that waits for them", async () => {
  const now = clock(), m = new Moat(policy(), { now });
  const a = await m.handle(ask("POST", "/shows/7/book", { headers: { accept: "text/html" }, body: "seat=</script><b>4" }), ok());
  assert.equal(a.status, 202);
  assert.match(a.body, /You are in the draw/);
  assert.ok(!a.body.includes("</script><b>4"), "the request body must not be able to close the script");
});

test("holds that keep running out lead to a rest, then open again", async () => {
  const now = clock(), m = new Moat(policy(), { now });
  const hold = () => m.handle(ask("POST", "/shows/7/hold"), ok("held"));
  assert.equal((await hold()).status, 200);
  assert.equal((await hold()).status, 200);
  assert.equal((await hold()).status, 429);
  now.pass(301);
  assert.equal((await hold()).status, 200);
  now.pass(301);
  const a = await hold();
  assert.equal(a.status, 429);
  assert.match(a.body, /run out/);
  now.pass(901);
  assert.equal((await hold()).status, 200);
});

test("sending many forms slows down, and the limit is per visitor", async () => {
  const now = clock(), m = new Moat(policy(), { now });
  const send = (u) => m.handle(ask("POST", "/jobs/1/apply", { headers: { "x-user": u } }), ok());
  for (let i = 0; i < 3; i++) assert.equal((await send("bot")).status, 200);
  const a = await send("bot");
  assert.equal(a.status, 429);
  assert.ok(Number(a.headers["retry-after"]) <= 60);
  assert.equal((await send("ann")).status, 200);
  for (let i = 0; i < 7; i++) (now.pass(61), assert.equal((await send("bot")).status, 200));
  now.pass(61);
  assert.match((await send("bot")).body, /last hour/);
});

test("failed sign-ins are counted and successful ones are not", async () => {
  const now = clock(), m = new Moat(policy(), { now });
  const bad = async () => ({ status: 401, headers: {}, body: "" });
  for (let i = 0; i < 5; i++) assert.equal((await m.handle(ask("POST", "/login", { ip: "1.1.1.1" }), ok())).status, 200);
  for (let i = 0; i < 3; i++) assert.equal((await m.handle(ask("POST", "/login", { ip: "2.2.2.2" }), bad)).status, 401);
  assert.equal((await m.handle(ask("POST", "/login", { ip: "2.2.2.2" }), ok())).status, 429);
  now.pass(601);
  assert.equal((await m.handle(ask("POST", "/login", { ip: "2.2.2.2" }), ok())).status, 200);
});

test("signed-in visitors never get a shared page, and shared pages never carry a cookie", async () => {
  const now = clock(), m = new Moat(policy({ personal: ["authorization", "cookie:session"] }), { now });
  let loads = 0;
  const load = async () => (loads++, { status: 200, headers: {}, body: "page " + loads });
  await m.handle(ask("GET", "/films/1"), load);
  await m.handle(ask("GET", "/films/1", { ip: "9.9.9.9" }), load);
  assert.equal(loads, 1);
  const mine = await m.handle(ask("GET", "/films/1", { headers: { cookie: "a=1; session=abc" } }), load);
  assert.equal(mine.body, "page 2");
  const cookie = async () => ({ status: 200, headers: { "set-cookie": "session=secret" }, body: "x" });
  await m.handle(ask("GET", "/films/2"), cookie);
  const other = await m.handle(ask("GET", "/films/2", { ip: "8.8.8.8" }), ok("clean"));
  assert.equal(other.headers["set-cookie"], undefined);
});

test("the score alone never turns anyone away", async () => {
  const now = clock(), m = new Moat(policy(), { now, model: fakeModel });
  for (let i = 0; i < 30; i++) (now.pass(1), await m.handle(ask("GET", "/other"), ok()));
  const a = await m.handle(ask("POST", "/jobs/1/apply"), ok("sent"));
  assert.equal(a.status, 200);
});

test("with a confirm page set, an automated visitor is asked to confirm and a person is not", async () => {
  const now = clock(), m = new Moat(policy({ stepUp: "/confirm" }), { now, model: fakeModel });
  const look = (ip, referer) => m.handle(ask("GET", "/other", { ip, headers: referer ? { referer } : {} }), ok());
  for (let i = 0; i < 10; i++) (now.pass(7), await look("1.1.1.1"), await look("2.2.2.2", "https://x/other"));
  assert.equal((await m.handle(ask("POST", "/jobs/1/apply", { ip: "1.1.1.1" }), ok())).status, 403);
  assert.equal((await m.handle(ask("POST", "/jobs/1/apply", { ip: "2.2.2.2" }), ok())).status, 200);
});

test("addresses on the allow list are never touched", async () => {
  const now = clock(), m = new Moat(policy({ allow: ["7.7.7.7"] }), { now });
  for (let i = 0; i < 50; i++) assert.equal((await m.handle(ask("POST", "/jobs/1/apply", { ip: "7.7.7.7" }), ok())).status, 200);
});

test("x-forwarded-for is ignored unless the policy trusts it", async () => {
  const req = ask("GET", "/", { headers: { "x-forwarded-for": "5.5.5.5, 10.0.0.1" } });
  assert.equal(new Moat(policy()).identify(req).address, "10.0.0.1");
  assert.equal(new Moat(policy({ trustProxy: true })).identify(req).address, "5.5.5.5");
});

test("memory stays bounded", async () => {
  const now = clock(), m = new Moat(policy(), { now, maxVisitors: 100 });
  for (let i = 0; i < 1000; i++) await m.handle(ask("GET", "/x", { ip: "ip" + i }), ok());
  assert.equal(m.visitors.size, 100);
});

test("when hardly anyone wants a show, booking is immediate, and it turns into a draw once people do", async () => {
  const now = clock();
  const m = new Moat({ mode: "act", routes: [
    { match: "GET /shows/:id/seats", role: "availability", refresh: 10 },
    { match: "POST /shows/:id/book", role: "claim", key: "id", draw: 20, busy: 3, interest: 600 },
  ] }, { now });
  const book = (ip, id) => m.handle(ask("POST", `/shows/${id}/book`, { ip }), ok("booked"));
  assert.equal((await book("1", 5)).status, 200);
  for (const ip of ["1", "2", "3", "4"]) await m.handle(ask("GET", "/shows/9/seats", { ip }), ok("free"));
  assert.equal((await book("1", 9)).status, 202);
  assert.equal((await book("1", 5)).status, 200, "other shows are not affected");
  now.pass(1000);
  assert.equal((await m.handle(ask("GET", "/shows/5/seats", { ip: "1" }), ok())).status, 200);
});

test("a claim with a ticket still works after interest fades", async () => {
  const now = clock(), m = new Moat(policy(), { now });
  const t = body(await m.handle(ask("POST", "/shows/7/book"), ok())).ticket;
  now.pass(30);
  assert.equal((await m.handle(ask("POST", "/shows/7/book", { headers: { "x-moat-ticket": t } }), ok("booked"))).body, "booked");
});

test("requests that a page sends by itself do not count against the visitor", async () => {
  const now = clock(), m = new Moat(policy({ ignore: ["POST /ping"] }), { now });
  for (let i = 0; i < 100; i++) (now.pass(2), await m.handle(ask("POST", "/ping"), ok()));
  assert.equal(m.visitors.size, 0);
});

test("a daily limit holds after the hourly one has passed", async () => {
  const now = clock(), m = new Moat(policy({ mode: "act", routes: [{ match: "POST /jobs/:id/apply", role: "submit", perHour: 4, burst: 4, perDay: 6 }] }), { now });
  const codes = [];
  for (let hour = 0; hour < 3; hour++, now.pass(3600)) for (let i = 0; i < 4; i++) codes.push((await m.handle(ask("POST", `/jobs/${hour}${i}/apply`), ok())).status);
  assert.deepEqual(codes, [200, 200, 200, 200, 200, 200, 429, 429, 429, 429, 429, 429]);
});

test("one visitor can only take so many in a day", async () => {
  const now = clock(), m = new Moat(policy({ mode: "act", routes: [{ match: "POST /slots/:id/book", role: "claim", draw: 0, perDay: 2 }] }), { now });
  const codes = [];
  for (let i = 0; i < 3; i++) codes.push((await m.handle(ask("POST", `/slots/${i}/book`), ok())).status);
  assert.deepEqual(codes, [200, 200, 429]);
  now.pass(24 * 3600);
  assert.equal((await m.handle(ask("POST", "/slots/9/book"), ok())).status, 200);
});
