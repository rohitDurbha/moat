// One answer for everyone who asks within the same few seconds.
// A bot that asks ten times a second gets the copy a person gets, costs the site nothing extra,
// and learns about a change at the same moment as everybody else.

export class SharedAnswers {
  constructor({ max = 5000 } = {}) {
    this.max = max;
    this.kept = new Map();
    this.served = 0;
    this.fetched = 0;
  }

  static beat(now, refresh) {
    return Math.floor(now / (refresh * 1000));
  }

  /** @param load called at most once per key and beat, however many ask */
  async get(key, refresh, now, load) {
    const beat = SharedAnswers.beat(now, refresh);
    const left = Math.max(1, Math.ceil(((beat + 1) * refresh * 1000 - now) / 1000));
    const had = this.kept.get(key);
    if (had && had.beat === beat) {
      this.served++;
      return { answer: await had.answer, shared: true, left };
    }
    this.fetched++;
    const entry = { beat, answer: null };
    entry.answer = Promise.resolve().then(load).then(
      (a) => {
        // Failures and private answers are not kept.
        if (!keepable(a) && this.kept.get(key) === entry) this.kept.delete(key);
        return a;
      },
      (e) => {
        if (this.kept.get(key) === entry) this.kept.delete(key);
        throw e;
      },
    );
    this.kept.delete(key);
    this.kept.set(key, entry);
    if (this.kept.size > this.max) this.kept.delete(this.kept.keys().next().value);
    return { answer: await entry.answer, shared: false, left };
  }
}

export function keepable(a) {
  const cc = String(a.headers?.["cache-control"] ?? "").toLowerCase();
  return a.status === 200 && !a.headers?.["set-cookie"] && !/private|no-store/.test(cc);
}

/**
 * Learns which parts of an address change nothing, such as tracking tags and session numbers, so that a
 * thousand addresses for one page become one saved copy. It only trusts a part after many equal answers and
 * forgets it at the first different one.
 */
export class LearnedKeys {
  constructor({ proof = 20, recheck = 50 } = {}) {
    Object.assign(this, { proof, recheck, parts: new Map(), bodies: new Map(), turn: 0 });
  }

  split(query) {
    return query.split("&").filter(Boolean).map((p) => {
      const i = p.indexOf("=");
      return i < 0 ? [p, ""] : [p.slice(0, i), p.slice(i + 1)];
    });
  }

  ignored(route, name) {
    const s = this.parts.get(route + " " + name);
    return !!s && s.same >= this.proof && s.other === 0;
  }

  /** The address with the parts that do not matter removed. Now and then it keeps them all to check again. */
  key(route, path, query) {
    const pairs = this.split(query).sort((a, b) => (a[0] + a[1] < b[0] + b[1] ? -1 : 1));
    if (++this.turn % this.recheck === 0) return path + "?" + pairs.map((p) => p.join("=")).join("&");
    return path + "?" + pairs.filter((p) => !this.ignored(route, p[0])).map((p) => p.join("=")).join("&");
  }

  /** Tell it what came back, with a fingerprint of the body. */
  learn(route, path, query, body) {
    const pairs = this.split(query);
    for (const [name, value] of pairs) {
      const rest = path + "|" + pairs.filter((p) => p[0] !== name && !this.ignored(route, p[0])).map((p) => p.join("=")).sort().join("&") + "|" + name;
      const before = this.bodies.get(rest);
      this.bodies.delete(rest);
      this.bodies.set(rest, { value, body });
      if (this.bodies.size > 20000) this.bodies.delete(this.bodies.keys().next().value);
      if (!before || before.value === value) continue;
      const id = route + " " + name;
      const s = this.parts.get(id) ?? { same: 0, other: 0 };
      if (before.body === body) s.same++;
      else s.other++;
      this.parts.set(id, s);
    }
  }
}
