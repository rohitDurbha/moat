import test from "node:test";
import assert from "node:assert/strict";
import { SharedAnswers, LearnedKeys } from "../src/share.js";

const page = (body, headers = {}) => ({ status: 200, headers, body });

test("a thousand people asking at once cost the site one answer", async () => {
  const s = new SharedAnswers();
  let loads = 0;
  const load = async () => (loads++, await new Promise((r) => setTimeout(r, 5)), page("seats"));
  const all = await Promise.all(Array.from({ length: 1000 }, () => s.get("k", 10, 50000, load)));
  assert.equal(loads, 1);
  assert.ok(all.every((a) => a.answer.body === "seats"));
});

test("everyone sees a change at the same moment", async () => {
  const s = new SharedAnswers();
  let free = 0;
  const load = async () => page(String(free));
  assert.equal((await s.get("k", 10, 10000, load)).answer.body, "0");
  free = 1; // a seat opens one second later
  for (let t = 11000; t < 20000; t += 100) assert.equal((await s.get("k", 10, t, load)).answer.body, "0");
  const next = await s.get("k", 10, 20000, load);
  assert.equal(next.answer.body, "1");
  assert.equal(next.left, 10);
});

test("failures and private answers are never kept", async () => {
  for (const bad of [{ status: 500, headers: {}, body: "" }, page("x", { "set-cookie": "a=1" }), page("x", { "cache-control": "private" }), page("x", { "cache-control": "no-store" })]) {
    const s = new SharedAnswers();
    let loads = 0;
    const load = async () => (loads++, bad);
    await s.get("k", 10, 1000, load);
    await s.get("k", 10, 1100, load);
    assert.equal(loads, 2);
  }
});

test("a load that throws does not stay", async () => {
  const s = new SharedAnswers();
  await assert.rejects(s.get("k", 10, 0, async () => { throw new Error("down"); }));
  assert.equal((await s.get("k", 10, 0, async () => page("up"))).answer.body, "up");
});

test("it learns which parts of an address change nothing", () => {
  const k = new LearnedKeys({ proof: 10, recheck: 1e9 });
  for (let i = 0; i < 40; i++) k.learn("GET /film", "/film", `id=${i % 4}&utm=${i}`, "body" + (i % 4));
  assert.equal(k.ignored("GET /film", "utm"), true);
  assert.equal(k.ignored("GET /film", "id"), false);
  assert.equal(k.key("GET /film", "/film", "utm=abc&id=2"), k.key("GET /film", "/film", "id=2&utm=zzz"));
  assert.notEqual(k.key("GET /film", "/film", "id=1"), k.key("GET /film", "/film", "id=2"));
});

test("one different answer is enough to stop ignoring a part", () => {
  const k = new LearnedKeys({ proof: 5, recheck: 1e9 });
  for (let i = 0; i < 10; i++) k.learn("r", "/p", "lang=" + i, "same");
  assert.equal(k.ignored("r", "lang"), true);
  k.learn("r", "/p", "lang=x", "other");
  assert.equal(k.ignored("r", "lang"), false);
});
