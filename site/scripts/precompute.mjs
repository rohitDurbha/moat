// Runs every scene once through the real engine, so that the page can show a result at once.
// "Run it again" on the page plays a new crowd in the visitor's own browser.
import { mkdirSync, writeFileSync } from "node:fs";
import { SCENES, play, race } from "../lib/simulate.js";
import { pack } from "../lib/pack.js";

const here = new URL("../data/", import.meta.url);
mkdirSync(here, { recursive: true });

const runs = {};
for (const [key, scene] of Object.entries(SCENES)) runs[key] = { bare: pack(await play(scene, { seed: 7 })), moat: pack(await play(scene, { seed: 7, moat: true })) };
writeFileSync(new URL("runs.json", here), JSON.stringify(runs));

const speeds = [60, 40, 25, 16, 10, 6, 4, 2.5, 1.6, 1, 0.5, 0.2, 0.1], curve = [];
for (const check of speeds) curve.push({ check, bare: await race(check, { runs: 400 }), moat: await race(check, { runs: 400, moat: true }) });
writeFileSync(new URL("race.json", here), JSON.stringify({ places: 8, people: 120, runs: 400, curve }));
console.log(curve.map((c) => `${c.check}s ${c.bare} ${c.moat}`).join("\n"));
