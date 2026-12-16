# Running Moat for free

Moat stands between your visitors and your site, so it needs two things. It needs a place to run and the address of the site behind it. Neither of them has to cost anything.

| Where it runs | What you need | When to choose it |
| --- | --- | --- |
| Cloudflare | A free account | You want nothing to install, and you have fewer than 100,000 requests a day |
| Your own server | The server you already pay for | Your site is busier than that, or its visitors may not pass through another company |
| Inside your Node app | A site built with Express or Connect | You would like no extra machine at all |

## On Cloudflare

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/rohitDurbha/moat)

The button copies this repository into your account and asks for three settings.

| Setting | Meaning |
| --- | --- |
| `SITE` | The address where your own server answers, such as `https://tickets.example.com` |
| `POLICY` | The name of a ready policy, such as `cinema`, or a whole policy as JSON |
| `MODE` | `watch` writes down what Moat would do, and `act` does it |

Moat then has an address of its own that ends in `workers.dev`, and you can open your site through it straight away. When you like what you see, add your domain to the Worker in the Cloudflare dashboard. Your server still needs an address of its own at that point, such as `origin.example.com`, and that address belongs in `SITE`.

If you would rather use a terminal, clone this repository, change the three settings in [`wrangler.jsonc`](../wrangler.jsonc) and run `npx wrangler deploy`.

There are a few things to know before you depend on it.

* Every request passes through one Durable Object, which gives all visitors the same counters and the same draw.
* Requests fail with an error once the free daily limit is used up, so a busy site should pay for a plan or use its own server.
* An idle Durable Object can be cleared from memory, which would end a draw that is open at that moment. This is fine for draws of a few minutes on a busy page, and very long draws are safer on your own server.
* I tested the Worker in the local Workers runtime and not yet on a public domain.

## On your own server

Moat can run on any machine that reaches your site, and the server you already have is usually the best one.

```
npx github:rohitDurbha/moat proxy --to https://tickets.example.com --policy cinema
```

It listens on port 8080, and you can change that with `--port`. The container image does the same without Node.

```
docker run -d --restart unless-stopped -p 8080:8080 \
  ghcr.io/rohitdurbha/moat:latest proxy --to https://tickets.example.com --policy cinema
```

If you wrote your own policy, add `-v $PWD/policy.json:/policy.json:ro` before the image name and pass `--policy /policy.json`.

Point the web server that faces your visitors at port 8080 and have it send `X-Forwarded-For`. In Nginx that line is `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for`. Then set `trustProxy` to `true` in your policy, because that header comes from a machine that you control.

Moat keeps its counters and draws in memory, so one running copy should see all the traffic for a site. A single copy is enough for most booking sites, because the pages that bots hammer are answered from memory. A free host that puts idle programs to sleep is fine for a first look, although it forgets everything each time it falls asleep.

## Inside a Node app

```js
import express from "express";
import { Moat, Model } from "@rohitdurbha/moat";
import { PRESETS } from "@rohitdurbha/moat/presets";
import { middleware } from "@rohitdurbha/moat/node";
import model from "@rohitdurbha/moat/model.json" with { type: "json" };

const app = express();
app.use(middleware(new Moat(PRESETS.cinema, { model: new Model(model), onDecision: console.log })));
```

## How to roll it out

1. Run `moat audit` on an old log to see whether you have the problem at all.
2. Put Moat in front in watch mode for a few days and read what it records.
3. Switch one route to act mode first, by keeping only that route in the policy.
4. Add the remaining routes when nobody has complained.
