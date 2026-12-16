// Moat on a free Cloudflare plan. Every request for your domain passes through one Durable Object,
// so all visitors meet the same counters and the same draw wherever in the world they are.
//
//   1. Put your own policy in policy.json and your site's address in wrangler.jsonc.
//   2. Run `npx wrangler deploy` in this folder.

import { DurableObject } from "cloudflare:workers";
import { Moat, Model } from "../../src/index.js";
import { protect } from "../../src/adapters/fetch.js";
import model from "../../src/model.json";
import policy from "./policy.json";

export class Gate extends DurableObject {
  constructor(state, env) {
    super(state, env);
    const moat = new Moat(policy, { model: new Model(model), onDecision: (d) => d.action !== "pass" && console.log(JSON.stringify({ action: d.action, acting: d.acting, route: `${d.method} ${d.path}`, why: d.why })) });
    this.answer = protect(moat, (request) => {
      const url = new URL(request.url);
      return fetch(new Request(new URL(url.pathname + url.search, env.SITE), request), { redirect: "manual" });
    });
  }
  fetch(request) {
    return this.answer(request);
  }
}

export default {
  fetch: (request, env) => env.GATE.get(env.GATE.idFromName("site")).fetch(request),
};
