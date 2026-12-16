import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Model } from "../src/model.js";
import { rankAll } from "../src/usual.js";
import { Audit } from "../src/audit.js";
import { sampleLog } from "../site/sample-log.js";

const read = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url)));
const model = new Model(read("../src/model.json"));

test("the score here is the score from training", () => {
  const { knots, samples } = read("fixtures/model-samples.json");
  const ref = knots.map((k) => k && Float32Array.from(k));
  for (const { x, score } of samples) {
    const got = model.score(rankAll(Float32Array.from(x, (v) => v ?? NaN), ref));
    assert.ok(Math.abs(got - score) < 1e-3, `${got} and ${score}`);
  }
});

test("a model that needs numbers we no longer measure is refused", () => {
  assert.throws(() => new Model({ ...read("../src/model.json"), features: ["mouse"] }), /no longer measured/);
});

test("watchers stand out in a made-up evening at a cinema, and people do not", () => {
  const audit = new Audit({ model });
  for (const line of sampleLog()) audit.line(line);
  const r = audit.finish({ hide: false });
  assert.ok(r.compared);
  const watchers = r.disguised.filter((v) => v.address.startsWith("198.51.100."));
  assert.equal(watchers.length, 9, "all nine watchers are found");
  assert.ok(r.disguised.length - watchers.length <= 5, `${r.disguised.length - watchers.length} of 900 people were flagged`);
});

test("nobody is scored before enough visitors have been met", () => {
  const audit = new Audit({ model });
  let i = 0;
  for (const line of sampleLog()) if (i++ < 300) audit.line(line);
  const r = audit.finish();
  assert.equal(r.compared, false);
  assert.equal(r.disguised.length, 0);
});

test("what was learned survives being saved", () => {
  const audit = new Audit({ model });
  for (const line of sampleLog()) audit.line(line);
  audit.finish();
  const again = model.usual().restore(JSON.parse(JSON.stringify(audit.usual)));
  const x = audit.usual.groups[1].rows[0], full = new Float64Array(60).fill(NaN);
  audit.usual.columns.forEach((c, i) => (full[c] = x[i]));
  const a = again.rank(20, full), b = audit.usual.rank(20, full);
  a.forEach((v, i) => assert.ok(Object.is(v, b[i]) || Math.abs(v - b[i]) < 0.03));
});
