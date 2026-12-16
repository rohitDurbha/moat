import test from "node:test";
import assert from "node:assert/strict";
import { Draw, checkDraw } from "../src/draw.js";

const at = 1000000;
const make = (o = {}) => new Draw({ key: "seat", opens: at, closes: at + 20000, ...o });

test("entering twice gives the same ticket", async () => {
  const d = make();
  assert.equal(d.enter("ann"), d.enter("ann"));
  assert.notEqual(d.enter("ann"), d.enter("ben"));
  assert.equal(d.entries.length, 2);
});

test("nobody learns the result before the draw closes", async () => {
  const d = make();
  const t = d.enter("ann");
  assert.deepEqual(await d.status(t, at + 19999), { state: "waiting", seconds: 1, entries: 1 });
  const open = await d.proof(at + 1);
  assert.equal(open.seed, undefined);
  assert.equal(open.order, undefined);
  assert.equal(open.commit.length, 64);
});

test("asking first gives no advantage", async () => {
  let first = 0;
  for (let i = 0; i < 600; i++) {
    const d = make();
    const early = d.enter("bot");
    for (let p = 0; p < 4; p++) d.enter("person" + p);
    if ((await d.status(early, at + 20000)).state === "won") first++;
  }
  // A fair share is 120 of 600. Four standard deviations is about 39.
  assert.ok(first > 80 && first < 160, `the first one won ${first} of 600`);
});

test("a winner who does nothing gives the turn to the next person", async () => {
  const d = make({ pass: 60 });
  const tickets = ["a", "b", "c"].map((w) => d.enter(w));
  const closed = at + 20000;
  const states = await Promise.all(tickets.map((t) => d.status(t, closed)));
  assert.equal(states.filter((s) => s.state === "won").length, 1);
  const winner = tickets[states.findIndex((s) => s.state === "won")];
  const later = closed + 61000;
  assert.equal((await d.status(winner, later)).state, "expired");
  assert.equal(await d.use(winner, later), false);
  const after = await Promise.all(tickets.map((t) => d.status(t, later)));
  assert.equal(after.filter((s) => s.state === "won").length, 1);
});

test("a ticket works once, and again if the purchase failed", async () => {
  const d = make();
  const t = d.enter("ann");
  const now = at + 20000;
  assert.equal(await d.use(t, now), true);
  assert.equal(await d.use(t, now), false);
  d.giveBack(t);
  assert.equal(await d.use(t, now), true);
});

test("a winner who finished does not open a second place", async () => {
  const d = make({ pass: 60 });
  const tickets = ["a", "b"].map((w) => d.enter(w));
  const now = at + 20000;
  const won = (await Promise.all(tickets.map((t) => d.status(t, now)))).findIndex((s) => s.state === "won");
  await d.use(tickets[won], now);
  assert.equal((await d.status(tickets[1 - won], now + 3600000)).state, "next");
});

test("anyone can repeat a closed draw, and changes to it are found", async () => {
  const d = make();
  for (let i = 0; i < 25; i++) d.enter("p" + i);
  const proof = await d.proof(at + 20000);
  assert.deepEqual(await checkDraw(proof), { fair: true, entries: 25 });
  const swapped = { ...proof, order: [proof.order[1], proof.order[0], ...proof.order.slice(2)] };
  assert.equal((await checkDraw(swapped)).fair, false);
  assert.equal((await checkDraw({ ...proof, seed: "0".repeat(64) })).fair, false);
  assert.equal((await checkDraw(await make().proof(at))).fair, false);
});
