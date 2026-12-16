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

test("a busy model is asked again, and long lists are sent in parts", async () => {
  let asked = 0;
  const get = async (url, o) => {
    if (url.endsWith("/models")) return { ok: true, json: async () => ({ data: [free] }) };
    if (++asked === 1) return { ok: false, status: 429 };
    const n = JSON.parse(o.body).messages[1].content.split("\n").length;
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, "claim"]))) } }] }) };
  };
  const many = Array.from({ length: 30 }, (_, i) => `POST /a${i}`);
  const roles = await askModel(many, { key: "k", model: free.id, get, pause: 1 });
  assert.equal(roles.length, 30);
  assert.equal(asked, 3);
});
