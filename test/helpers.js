import { FEATURES } from "../src/features.js";

/** A clock that tests move by hand. */
export function clock(start = 1_800_000_000_000) {
  const c = () => c.t;
  c.t = start;
  c.pass = (seconds) => (c.t += seconds * 1000);
  return c;
}

export const ask = (method, path, { ip = "10.0.0.1", headers = {}, query = "", body } = {}) => ({ method, path, query, headers, ip, body });
export const ok = (body = "fine", headers = {}) => async () => ({ status: 200, headers, body });

/** A stand-in model that calls a visitor automated when more than half of the requests had no referrer. */
export const fakeModel = {
  thresholds: { careful: 0.5 },
  usual: () => ({ ready: () => true, wants: () => false, compare: (_, x) => x }),
  score: (x) => (x[FEATURES.indexOf("no_referrer")] > 0.5 ? 0.9 : 0.1),
};
