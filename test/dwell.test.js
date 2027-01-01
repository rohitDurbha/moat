import { test } from "node:test";
import assert from "node:assert/strict";
import { Usual, couple, describeDwell, pauses } from "../training/dwell.mjs";

// A visit that opens each page and stays for the given number of seconds, with an image after each page.
const visit = (stays) => {
  const rows = [];
  let t = 0;
  stays.forEach(([path, s]) => {
    rows.push({ t, method: "GET", path, query: "", status: 200 });
    rows.push({ t: t + 200, method: "GET", path: "/img/x.png", query: "", status: 200 });
    t += s * 1000;
  });
  rows.push({ t, method: "GET", path: "/end", query: "", status: 200 });
  return rows;
};
const READ = { "/long/1": 120, "/long/2": 90, "/short/1": 4, "/short/2": 6, "/mid/1": 30, "/mid/2": 20 };
const person = (order, scale = 1) => visit(order.map((p) => [p, READ[p] * scale]));
const ORDER = ["/long/1", "/short/1", "/mid/1", "/long/2", "/short/2", "/mid/2"];

function site() {
  const u = new Usual();
  for (let i = 0; i < 30; i++) u.add(pauses(person(ORDER, 0.5 + (i % 5) * 0.25)));
  return u;
}

test("a pause belongs to the page it was spent on and is known at the next page load", () => {
  const ps = pauses(visit([["/a", 10], ["/b", 3]]));
  assert.deepEqual(ps.map((p) => [p.address, p.at]), [["/a", 3], ["/b", 5]]);
  assert.ok(Math.abs(ps[0].d - Math.log(10)) < 1e-9);
});

test("a person who reads like everyone else couples strongly", () => {
  const u = site(), ps = pauses(person(ORDER, 1.3));
  const [corr, slope] = describeDwell(u, ps, [200], false).get(200);
  assert.ok(corr > 0.95, `corr ${corr}`);
  assert.ok(slope > 0.8 && slope < 1.2, `slope ${slope}`);
});

test("a steady script does not couple at all", () => {
  const u = site(), ps = pauses(visit(ORDER.map((p) => [p, 15])));
  const [corr, slope] = describeDwell(u, ps, [200], false).get(200);
  assert.equal(corr, 0);
  assert.ok(Math.abs(slope) < 1e-9);
});

test("too few pauses, or pages with the same usual pause, give unknown numbers", () => {
  assert.ok(couple([[1, 1], [2, 2], [3, 3]]).every(Number.isNaN));
  assert.ok(couple([[1, 2], [2, 2], [3, 2], [4, 2]]).every(Number.isNaN));
});

test("a visit is never compared with itself", () => {
  const u = new Usual(), ps = pauses(person(ORDER));
  u.add(ps);
  const before = JSON.stringify([...u.address].map(([k, v]) => [k, v.n]));
  const out = describeDwell(u, ps, [5, 200]);
  assert.ok(out.get(200).slice(0, 2).every(Number.isNaN), "the site knew only this visit, so nothing is expected");
  assert.equal(out.get(200)[2], 0, "and no pause has a usual pause to be compared with");
  assert.equal(JSON.stringify([...u.address].map(([k, v]) => [k, v.n])), before, "the table is restored afterwards");
});

test("numbers grow with the request count", () => {
  const u = site(), ps = pauses(person(ORDER));
  const out = describeDwell(u, ps, [3, 7, 200], false);
  assert.ok(out.get(3).slice(0, 2).every(Number.isNaN));
  assert.ok(out.get(7).slice(0, 2).every(Number.isNaN));
  assert.ok(out.get(200)[0] > 0.9);
});

test("the count of pauses is known before the numbers are, and grows with the visit", () => {
  const u = site(), ps = pauses(person(ORDER));
  const out = describeDwell(u, ps, [3, 7, 200], false);
  assert.deepEqual([3, 7, 200].map((at) => out.get(at)[2]), [1, 3, 6]);
});
