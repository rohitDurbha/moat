# Running Moat for free

Moat keeps its counters and draws in memory, so one running copy should see all the traffic for a site. A single copy is enough for most booking sites, because the pages that bots hammer are answered from memory. None of the options below needs a payment card.

## On the server you already have

This is the simplest way, and it costs nothing. Run Moat next to your site and point your web server at it.

```
docker run -d --restart unless-stopped -p 127.0.0.1:8080:8080 \
  -v $PWD/policy.json:/policy.json:ro \
  ghcr.io/rohitdurbha/moat:latest proxy --to http://host.docker.internal:3000 --policy /policy.json
```

In Nginx, change `proxy_pass` to `http://127.0.0.1:8080` and keep `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for`. Set `trustProxy` to `true` in the policy, since Nginx is yours.

## On Cloudflare

The folder [`examples/cloudflare`](../examples/cloudflare) holds a Worker that passes every request through one Durable Object. That gives all visitors the same counters and the same draw. It fits in the free plan for small sites, so please check the current daily limits on their pricing page. I tested it in the local Workers runtime and not yet on a public domain.

```
cd examples/cloudflare
npx wrangler deploy
```

An idle Durable Object can be cleared from memory, which would end a draw that is open at that moment. This is fine for draws of a few minutes on a busy page, and it is a reason to keep very long draws on your own server.

## Inside a Node app

```js
import express from "express";
import { Moat, Model } from "@rohitdurbha/moat";
import { middleware } from "@rohitdurbha/moat/node";
import policy from "./policy.json" with { type: "json" };
import model from "@rohitdurbha/moat/model.json" with { type: "json" };

const app = express();
app.use(middleware(new Moat(policy, { model: new Model(model), onDecision: console.log })));
```

## How to roll it out

1. Run `moat audit` on an old log to see whether you have the problem at all.
2. Put Moat in front with `"mode": "watch"` for a few days and read what it records.
3. Switch one route to act mode first, by keeping only that route in the policy.
4. Add the remaining routes when nobody has complained.
