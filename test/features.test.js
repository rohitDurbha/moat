import { test } from "node:test";
import assert from "node:assert/strict";
import { FEATURES, Sight, Visitor, describe } from "../src/features.js";
import { explain } from "../src/behaviors.js";

const visit = (paths, gap = 10) => {
  const v = new Visitor();
  paths.forEach((path, i) => v.add({ t: i * gap * 1000, method: "GET", path, query: "", status: 200, ref: "" }));
  return v;
};
const of = (v, name, view) => describe(v, view)[FEATURES.indexOf(name)];

test("images that the site never sees are unknown and not missing", () => {
  const sight = new Sight(), v = visit(["/a", "/b", "/c", "/d", "/e"]);
  for (let i = 0; i < 20; i++) sight.note(v);
  assert.ok(Number.isNaN(of(v, "image_share", sight)));
  assert.ok(Number.isNaN(of(v, "no_referrer", sight)));
  for (let i = 0; i < 5; i++) sight.note(visit(["/a", "/a.png", "/app.js"]));
  assert.equal(of(v, "image_share", sight), 0);
});

test("a steady watcher has even gaps on one page", () => {
  const v = visit(Array(30).fill("/shows/7/seats"), 5);
  assert.equal(of(v, "gap_even"), 1);
  assert.equal(of(v, "top_page_share"), 1);
  assert.equal(of(v, "beat_cv"), 0);
});

test("robots.txt is not counted", () => assert.equal(visit(["/robots.txt", "/a"]).length, 1));

test("the reason for a watcher says what it did", () => {
  assert.deepEqual(explain(describe(visit(Array(30).fill("/shows/7/seats"), 5))), [{ name: "watcher", why: "Asked for one page 30 times, about every 5 seconds, with almost no variation" }]);
  const many = explain(describe(visit(Array.from({ length: 40 }, (_, i) => `/record/${100 + i}`), 3)));
  assert.equal(many[0].why, "Opened 40 different pages of the same kind in numbered order");
});
