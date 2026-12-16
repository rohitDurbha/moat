// A policy says which routes matter on a site and how each one should be protected.
// The engine knows nothing about cinemas or jobs. Everything specific to an industry lives in here.

export const ROLES = {
  availability: { refresh: 10 }, // shows what is free. Everyone gets the same answer, renewed every `refresh` seconds.
  hold: { perVisitor: 2, lifetime: 600, lapses: 3, rest: 900 }, // reserves something for a while without paying
  // takes something scarce. Requests in the same window are drawn at random. When fewer than `busy` visitors
  // showed interest in the same thing during the last `interest` seconds, nobody has to wait.
  // `perDay` limits how many one visitor can take in a day, and 0 means no limit.
  claim: { draw: 20, winners: 1, pass: 120, busy: 3, interest: 1800, perDay: 0 },
  submit: { perHour: 20, burst: 5, perDay: 60 }, // sends a form that a person has to read
  login: { failures: 6, rest: 600 }, // checks a password, a code or a voucher
  content: { refresh: 60 }, // ordinary pages that are the same for everyone who is not signed in
  open: {}, // never touched
};

const DEFAULTS = {
  name: "unnamed",
  mode: "watch", // "watch" only records what it would have done, "act" does it
  identity: ["address"], // the first one present wins, for example ["header:x-user-id", "cookie:session", "address"]
  personal: ["authorization"], // a request carrying any of these is never given a shared page
  trustProxy: false, // read the visitor address from x-forwarded-for
  stepUp: null, // page that asks a visitor to confirm who they are
  ignore: [], // requests a page sends by itself, such as "POST /ping". They say nothing about the visitor.
  allow: [], // addresses that are never touched, such as your own monitoring
  routes: [],
};

function compile(match) {
  const [method, pattern] = match.includes(" ") ? match.split(/\s+/, 2) : ["*", match];
  const names = [];
  const body = pattern
    .split("/")
    .map((p) => {
      if (p === "**") return ".*";
      if (p === "*") return "[^/]+";
      if (p[0] === ":") {
        names.push(p.slice(1));
        return "([^/]+)";
      }
      return p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
    .join("/");
  return { method: method.toUpperCase(), test: new RegExp(`^${body}/?$`), names };
}

const plain = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s; // a broken escape is kept as it came
  }
};

export function definePolicy(input) {
  const policy = { ...DEFAULTS, ...input };
  const bad = [];
  if (!["watch", "act"].includes(policy.mode)) bad.push(`mode must be "watch" or "act", not "${policy.mode}"`);
  policy.routes = policy.routes.map((r, i) => {
    if (!r.match) bad.push(`route ${i + 1} has no match`);
    if (!ROLES[r.role]) bad.push(`route ${i + 1} has an unknown role "${r.role}". Use one of ${Object.keys(ROLES).join(", ")}`);
    const full = { ...ROLES[r.role], ...r };
    for (const [k, v] of Object.entries(full)) {
      if (typeof ROLES[r.role]?.[k] === "number" && !(typeof v === "number" && v >= 0)) bad.push(`route ${i + 1} needs a number for ${k}`);
    }
    return { ...full, index: i, compiled: r.match ? compile(r.match) : null };
  });
  if (bad.length) throw new Error("The policy cannot be used.\n- " + bad.join("\n- "));

  const silent = policy.ignore.map(compile);
  policy.ignored = (method, path) => silent.some((c) => (c.method === "*" || c.method === method) && c.test.test(path));
  policy.find = (method, path) => {
    for (const r of policy.routes) {
      if (r.compiled.method !== "*" && r.compiled.method !== method && !(r.compiled.method === "GET" && method === "HEAD")) continue;
      const m = r.compiled.test.exec(path);
      if (m) return { route: r, params: Object.fromEntries(r.compiled.names.map((n, i) => [n, plain(m[i + 1])])) };
    }
    return null;
  };
  return policy;
}
