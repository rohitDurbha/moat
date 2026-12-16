import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { Moat } from "../src/index.js";
import { middleware } from "../src/adapters/node.js";

const express = await import("express").then((m) => m.default, () => null);

test("a real Express app works behind the middleware", { skip: !express && "express is not installed" }, async (t) => {
  const app = express();
  let drawn = 0;
  app.use(middleware(new Moat({ mode: "act", routes: [{ match: "GET /shows/:id/seats", role: "availability", refresh: 5 }] })));
  app.get("/shows/:id/seats", (req, res) => res.json({ drawn: ++drawn }));
  app.get("/broken", () => {
    throw new Error("broken on purpose");
  });
  app.use((e, req, res, next) => res.status(500).send("our own error page"));
  const server = app.listen(0);
  await once(server, "listening");
  t.after(() => (server.closeAllConnections(), server.close()));
  const base = `http://localhost:${server.address().port}`;
  for (let i = 0; i < 5; i++) assert.deepEqual(await (await fetch(base + "/shows/7/seats")).json(), { drawn: 1 });
  const bad = await fetch(base + "/broken");
  assert.deepEqual([bad.status, await bad.text()], [500, "our own error page"]);
  assert.equal((await fetch(base + "/nowhere")).status, 404);
});
