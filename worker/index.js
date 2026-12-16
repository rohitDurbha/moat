// Moat on Cloudflare's free plan. Every request passes through one Durable Object, so all visitors
// meet the same counters and the same draw wherever in the world they are.
//
// The button in the README asks for three settings and nothing else.
//   SITE    the address of the site to protect, such as https://tickets.example.com
//   POLICY  the name of a ready policy, such as cinema or jobs, or a whole policy as JSON
//   MODE    "watch" only records what Moat would have done, and "act" does it

import { DurableObject } from "cloudflare:workers";
import { Moat } from "../src/engine.js";
import { Model } from "../src/model.js";
import { protect } from "../src/adapters/fetch.js";
import { PRESETS } from "../src/presets.js";
import model from "../src/model.json";

export class Gate extends DurableObject {
  constructor(state, env) {
    super(state, env);
    const site = new URL(/^https?:/.test(env.SITE) ? env.SITE : `https://${env.SITE}`);
    const policy = env.POLICY.trim().startsWith("{") ? JSON.parse(env.POLICY) : PRESETS[env.POLICY.trim()];
    if (!policy) throw new Error(`There is no policy called "${env.POLICY}". Choose one of ${Object.keys(PRESETS).join(", ")}.`);
    const moat = new Moat({ ...policy, mode: env.MODE || policy.mode }, {
      model: new Model(model),
      onDecision: (d) => d.action !== "pass" && console.log(JSON.stringify({ action: d.action, acting: d.acting, route: `${d.method} ${d.path}`, why: d.why ?? d.reasons[0]?.why })),
    });
    this.answer = protect(moat, async (request) => {
      const url = new URL(request.url);
      const headers = new Headers(request.headers);
      headers.set("x-forwarded-host", url.host);
      const answer = await fetch(new Request(new URL(url.pathname + url.search, site), { method: request.method, headers, body: request.body, redirect: "manual" }));
      const to = answer.headers.get("location");
      if (!to?.startsWith(site.origin + "/")) return answer;
      // A redirect to the site's own address is turned into one that stays behind Moat.
      const kept = new Response(answer.body, answer);
      kept.headers.set("location", url.origin + to.slice(site.origin.length));
      return kept;
    });
  }

  fetch(request) {
    return this.answer(request);
  }
}

export default {
  fetch: (request, env) => env.GATE.get(env.GATE.idFromName("site")).fetch(request),
};
