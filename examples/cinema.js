// A crowd tries to book ten released seats over real HTTP, first on the plain site and then behind Moat.
// Run it with `npm run demo`. It takes about twenty seconds and needs nothing installed.
import { once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";
import { cinema } from "./cinema-site.js";
import { Moat } from "../src/index.js";
import { proxy } from "../src/adapters/node.js";

const SEATS = 10, PEOPLE = 40, BOTS = 8;

const policy = {
  name: "demo", mode: "act", identity: ["header:x-user"],
  routes: [
    { match: "GET /showtimes/:show/seats", role: "availability", refresh: 1 },
    { match: "POST /showtimes/:show/book", role: "claim", key: "show", draw: 4, winners: SEATS, pass: 10, busy: 3 },
  ],
};

async function visitor(base, name, { every, react, until }) {
  const ask = (path, o = {}) => fetch(base + path, { ...o, headers: { "x-user": name, ...o.headers } });
  while (Date.now() < until) {
    const { free } = await (await ask("/showtimes/7/seats")).json();
    if (free > 0) {
      await wait(react());
      let r = await ask("/showtimes/7/book", { method: "POST" });
      if (r.status === 202) {
        const { ticket, seconds } = await r.json();
        await wait(seconds * 1000 + react());
        r = await ask("/showtimes/7/book", { method: "POST", headers: { "x-moat-ticket": ticket } });
      }
      return r.ok;
    }
    await wait(every());
  }
}

async function round(withMoat) {
  const site = cinema({ seats: 0 }).listen(0);
  await once(site, "listening");
  let front = site;
  if (withMoat) {
    front = proxy(new Moat(policy), `http://localhost:${site.address().port}`).listen(0);
    await once(front, "listening");
  }
  const base = `http://localhost:${front.address().port}`, until = Date.now() + 8000;
  setTimeout(() => (site.show("7").free = SEATS), 2500);
  const between = (a, b) => () => a + (b - a) * Math.random();
  await Promise.all([
    ...Array.from({ length: PEOPLE }, (_, i) => wait(Math.random() * 1500).then(() => visitor(base, `person ${i}`, { every: between(700, 2500), react: between(400, 1500), until }))),
    ...Array.from({ length: BOTS }, (_, i) => visitor(base, `bot ${i}`, { every: () => 100, react: () => 2, until })),
  ]);
  const bots = site.stats.booked.filter((n) => n.startsWith("bot")).length;
  console.log(`${withMoat ? "Behind Moat  " : "On its own   "}  people got ${site.stats.booked.length - bots} of ${SEATS} seats, bots got ${bots}, and the site drew the seat map ${site.stats.drawn} times`);
  for (const s of new Set([front, site])) (s.closeAllConnections(), s.close());
}

console.log(`${PEOPLE} people and ${BOTS} bots are waiting for ${SEATS} seats.\n`);
await round(false);
await round(true);
