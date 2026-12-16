import { test } from "node:test";
import assert from "node:assert/strict";
import { SCENES, play } from "../site/lib/simulate.js";

for (const [key, scene] of Object.entries(SCENES)) {
  test(`${key}: people get a fair part of what is scarce, and the site does less work`, async () => {
    const small = { people: scene.people, bots: Math.ceil(scene.bots / 2), seed: 3 };
    const people = (r) => r.taken.filter((x) => !x.bot).length / r.taken.length;
    const alone = await play(scene, small), behind = await play(scene, { ...small, moat: true });
    assert.ok(people(alone) < 0.5, `alone ${people(alone)}`);
    assert.ok(people(behind) > 0.5, `behind Moat ${people(behind)}`);
    assert.ok(behind.reached < alone.reached / 5);
  });
}
