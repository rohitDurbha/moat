// A fair draw. Everyone who asks within the window has the same chance, so being first is worth nothing.
// The secret seed is fixed and its fingerprint published before anyone enters. Once the draw closes the
// seed is published too, so anybody can repeat the draw and confirm that nobody moved up the list.

const text = new TextEncoder();
const hex = (b) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
const sha256 = async (s) => hex(await crypto.subtle.digest("SHA-256", text.encode(s)));

async function hmac(key, message) {
  const k = await crypto.subtle.importKey("raw", text.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, text.encode(message)));
}

export const randomId = (bytes = 16) => hex(crypto.getRandomValues(new Uint8Array(bytes)));

async function rank(seed, entries) {
  const marks = await Promise.all(entries.map(async (id) => [await hmac(seed, id), id]));
  return marks.sort((a, b) => (a[0] < b[0] ? -1 : 1)).map((m) => m[1]);
}

export class Draw {
  constructor({ key, opens, closes, winners = 1, pass = 120 }) {
    Object.assign(this, { key, opens, closes, winners, pass, id: randomId(8), entries: [], byWho: new Map(), order: null });
    this.seed = randomId(32);
    this.spent = new Set(); // entries whose turn ran out or was used
    this.turns = new Map(); // entry -> time its turn started
    this.ready = sha256(this.seed).then((c) => (this.commit = c));
  }

  /** One entry per identity. Entering again returns the same ticket. */
  enter(who) {
    const had = this.byWho.get(who);
    if (had) return had;
    const ticket = randomId(12);
    this.byWho.set(who, ticket);
    this.entries.push(ticket);
    return ticket;
  }

  async settle(now) {
    if (now < this.closes) return false;
    if (!this.order) {
      this.entries.sort();
      this.order = await rank(this.seed, this.entries);
      this.position = new Map(this.order.map((t, i) => [t, i]));
    }
    // Whoever does not use their turn in time gives it to the next person.
    let free = this.winners - [...this.turns.keys()].filter((t) => !this.lapsed(t, now)).length;
    for (const t of this.order) {
      if (free <= 0) break;
      if (this.turns.has(t)) continue;
      this.turns.set(t, now);
      free--;
    }
    return true;
  }

  lapsed(ticket, now) {
    return !this.spent.has(ticket) && now - this.turns.get(ticket) > this.pass * 1000;
  }

  async status(ticket, now) {
    await this.ready;
    if (!this.entries.includes(ticket)) return { state: "unknown" };
    if (!(await this.settle(now))) return { state: "waiting", seconds: Math.ceil((this.closes - now) / 1000), entries: this.entries.length };
    const place = this.position.get(ticket) + 1;
    if (this.spent.has(ticket)) return { state: "used", place };
    if (this.turns.has(ticket)) {
      if (this.lapsed(ticket, now)) return { state: "expired", place };
      return { state: "won", place, seconds: Math.ceil(this.pass - (now - this.turns.get(ticket)) / 1000) };
    }
    return { state: "next", place, entries: this.entries.length };
  }

  async use(ticket, now) {
    const s = await this.status(ticket, now);
    if (s.state !== "won") return false;
    this.spent.add(ticket);
    return true;
  }

  /** Gives a turn back when the purchase itself failed, so the winner can try again. */
  giveBack(ticket) {
    this.spent.delete(ticket);
  }

  finished(now) {
    return this.order !== null && this.turns.size === this.order.length && [...this.turns.keys()].every((t) => this.spent.has(t) || this.lapsed(t, now));
  }

  /** What the public may see. The seed stays hidden until the draw has closed. */
  async proof(now) {
    await this.ready;
    const open = !(await this.settle(now));
    return {
      id: this.id, key: this.key, commit: this.commit, opens: this.opens, closes: this.closes, winners: this.winners,
      entries: open ? this.entries.length : [...this.entries],
      ...(open ? {} : { seed: this.seed, order: this.order }),
    };
  }
}

/** Repeats a closed draw from its public record. */
export async function checkDraw(proof) {
  if (!proof.seed) return { fair: false, reason: "The draw is still open" };
  if ((await sha256(proof.seed)) !== proof.commit) return { fair: false, reason: "The seed does not match the fingerprint published before the draw" };
  const order = await rank(proof.seed, proof.entries);
  if (order.join() !== proof.order.join()) return { fair: false, reason: "The published order is not the order this seed gives" };
  return { fair: true, entries: order.length };
}
