// Works out what each route on a site is for. Names alone get most of the way. A free language model can
// do better on unusual names, and it only ever sees route names such as "GET /showtimes/*/seats".
// This runs once when a policy is written. No request to your site ever waits for a language model.

import { guessRole } from "./audit.js";
import { ROLES } from "./policy.js";

const API = "https://openrouter.ai/api/v1";
const PREFERRED = ["google/gemma-4-26b-a4b-it:free", "nvidia/nemotron-3.5-super-vl:free", "google/gemma-4-31b-it:free", "z-ai/glm-5.3:free", "nvidia/nemotron-3-ultra-550b-a55b:free"];

const GUIDE = `You label the routes of a website so that a tool can protect scarce things from bots.
Use exactly one role for each route.

availability  a read that shows what is free, in stock or open right now (seats, slots, stock, calendars, search results with live prices)
hold          reserves a scarce thing for a while without finishing (cart, seat lock, pending reservation)
claim         finally takes a scarce thing (book, place an order, confirm a reservation, enroll in a class)
submit        sends something that a person has to read or deal with (job application, contact form, review, sign up)
login         checks a secret (password, one time code, gift card number, voucher)
content       a read of an ordinary page that is the same for everyone
open          anything else, such as settings, profile pages, payment callbacks, analytics, canceling or deleting

Routes may be in any language or shortened. Answer only with a JSON object that maps each number to a role.`;

/** Free models only. The price list is checked every time, so a model that stops being free is never used. */
export async function freeModels(get = fetch) {
  const { data } = await (await get(`${API}/models`)).json();
  const free = data.filter((m) => m.id.endsWith(":free") && Object.values(m.pricing ?? { prompt: 1 }).every((p) => Number(p) === 0)).map((m) => m.id);
  return PREFERRED.filter((id) => free.includes(id));
}

export async function askModel(routes, options) {
  const { model } = options;
  if (!model.endsWith(":free")) throw new Error(`${model} is not a free model`);
  const roles = [];
  for (let i = 0; i < routes.length; i += 25) roles.push(...(await askOnce(routes.slice(i, i + 25), options)));
  return roles;
}

/** Free models are often busy, so a busy answer is tried again twice after a pause. */
async function askOnce(routes, { key, model, get = fetch, timeout = 90000, pause = 20000 }, tries = 3) {
  const r = await get(`${API}/chat/completions`, {
    method: "POST",
    signal: AbortSignal.timeout(timeout),
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json", "x-title": "Moat" },
    body: JSON.stringify({
      model,
      temperature: 0,
      max_tokens: 8000,
      provider: { max_price: { prompt: 0, completion: 0 } },
      messages: [{ role: "system", content: GUIDE }, { role: "user", content: routes.map((x, i) => `${i + 1}. ${x}`).join("\n") }],
    }),
  });
  if (r.status === 429 && tries > 1) {
    await new Promise((done) => setTimeout(done, pause));
    return askOnce(routes, { key, model, get, timeout, pause }, tries - 1);
  }
  if (!r.ok) throw new Error(`${model} answered ${r.status}`);
  const text = (await r.json()).choices?.[0]?.message?.content ?? "";
  const found = /\{[\s\S]*\}/.exec(text.replace(/<think>[\s\S]*?<\/think>/g, ""));
  if (!found) throw new Error(`${model} gave no usable answer`);
  const roles = JSON.parse(found[0]);
  return routes.map((_, i) => (Object.hasOwn(ROLES, roles[i + 1]) ? roles[i + 1] : null));
}

/**
 * @param {string[]} routes such as "POST /showtimes/:n/book"
 * @param {{ key?: string }} options an OpenRouter key. Without one, only the names are used.
 * @returns {Promise<{ roles: string[], by: string }>}
 */
export async function suggestRoles(routes, { key, get = fetch } = {}) {
  const guesses = routes.map((r) => guessRole(...r.split(" ")));
  if (!key) return { roles: guesses, by: "names" };
  let models = [];
  try {
    models = await freeModels(get);
  } catch {}
  for (const model of models) {
    try {
      const roles = await askModel(routes, { key, model, get });
      if (roles.filter(Boolean).length < routes.length * 0.9) continue;
      return { roles: roles.map((r, i) => sane(routes[i], r) ?? guesses[i]), by: model };
    } catch {}
  }
  return { roles: guesses, by: "names" };
}

// A read cannot take anything, and a write cannot be a shared page, whatever a model says.
const sane = (route, role) => {
  const read = /^(GET|HEAD) /.test(route);
  if (role === "open") return role;
  return read === ["availability", "content"].includes(role) ? role : null;
};
