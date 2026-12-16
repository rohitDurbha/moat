import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import http from "node:http";
import { readdirSync } from "node:fs";
import { PRESETS } from "../src/presets.js";
import { definePolicy } from "../src/index.js";

const cli = new URL("../src/cli.js", import.meta.url).pathname;

test("every ready policy can be used by name", () => {
  assert.deepEqual(Object.keys(PRESETS).sort(), readdirSync(new URL("../presets", import.meta.url)).map((f) => f.replace(".json", "")).sort());
  for (const p of Object.values(PRESETS)) definePolicy(p);
});

test("a wrong address or policy is explained", () => {
  const run = (...a) => spawnSync(process.execPath, [cli, "proxy", ...a], { encoding: "utf8" });
  assert.match(run("--to", "https://a b", "--policy", "cinema").stderr, /is not an address/);
  assert.match(run("--to", "tickets.example.com", "--policy", "opera").stderr, /no ready policy called "opera".*cinema/);
});

test("settings can come from the environment, and redirects stay behind Moat", async (t) => {
  const site = http.createServer((req, res) => {
    if (req.url === "/old") res.writeHead(302, { location: `http://127.0.0.1:${site.address().port}/new` }).end();
    else res.end("seats");
  });
  await once(site.listen(0, "127.0.0.1"), "listening");
  const port = 20000 + Math.floor(Math.random() * 20000);
  const moat = spawn(process.execPath, [cli, "proxy"], { env: { ...process.env, MOAT_TO: `http://127.0.0.1:${site.address().port}`, MOAT_POLICY: "cinema", MOAT_MODE: "act", PORT: String(port) } });
  t.after(() => (moat.kill(), site.closeAllConnections(), site.close()));
  await once(moat.stderr, "data");
  const r = await fetch(`http://127.0.0.1:${port}/old`, { redirect: "manual" });
  assert.equal(r.headers.get("location"), `http://127.0.0.1:${port}/new`);
  assert.equal((await fetch(`http://127.0.0.1:${port}/showtimes/1/seats`)).headers.get("x-moat") !== null, true);
});
