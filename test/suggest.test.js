import { test } from "node:test";
import assert from "node:assert/strict";
import { askModel, freeModels, suggestRoles } from "../src/suggest.js";

const routes = ["GET /showtimes/:n/seats", "POST /x/:n/q"];
const api = (answer, models) => async (url) => ({
  ok: true,
  json: async () => (url.endsWith("/models") ? { data: models } : { choices: [{ message: { content: answer } }] }),
});
const free = { id: "z-ai/glm-5.3:free", pricing: { prompt: "0", completion: "0" } };

test("a model that has a price is never used", async () => {
  const list = [{ ...free, pricing: { prompt: "0", completion: "0.0001" } }, { id: "google/gemma-4-31b-it", pricing: { prompt: "0", completion: "0" } }];
  assert.deepEqual(await freeModels(api("", list)), []);
  await assert.rejects(askModel(routes, { key: "k", model: "google/gemma-4-31b-it", get: api("{}") }), /not a free model/);
});

test("a free model fills in what the names do not say", async () => {
  const r = await suggestRoles(routes, { key: "k", get: api('Sure. {"1":"availability","2":"claim"}', [free]) });
  assert.deepEqual(r, { roles: ["availability", "claim"], by: free.id });
});

test("an impossible answer is replaced by the guess from the name", async () => {
  const r = await suggestRoles(routes, { key: "k", get: api('{"1":"claim","2":"content"}', [free]) });
  assert.deepEqual(r.roles, ["availability", "open"]);
});

test("the names are enough when no model answers", async () => {
  const r = await suggestRoles(routes, { key: "k", get: async () => { throw new Error("offline"); } });
  assert.deepEqual(r, { roles: ["availability", "open"], by: "names" });
});
