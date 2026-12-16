// Reads access logs into plain request records. Works in Node and in the browser.
// A record is { t, actor, method, path, query, status, bytes, ref, agent }.

const COMBINED =
  /^(\S+) \S+ (\S+) \[([^\]]+)\] "((?:[^"\\]|\\.)*)" (\d{3}) (\S+)(?: "((?:[^"\\]|\\.)*)" "((?:[^"\\]|\\.)*)")?/;
const MONTH = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };

export function parseTime(s) {
  // 22/Jan/2019:03:56:14 +0330
  const m = /^(\d+)\/(\w{3})\/(\d{4}):(\d\d):(\d\d):(\d\d) ([+-])(\d\d)(\d\d)$/.exec(s);
  if (!m) {
    const t = Date.parse(s);
    return Number.isNaN(t) ? null : t;
  }
  const offset = (Number(m[8]) * 60 + Number(m[9])) * (m[7] === "-" ? -1 : 1);
  return Date.UTC(m[3], MONTH[m[2]], m[1], m[4], m[5], m[6]) - offset * 60000;
}

export function splitTarget(target) {
  let s = target;
  const scheme = s.indexOf("://");
  if (scheme > 0 && scheme < 8) {
    const slash = s.indexOf("/", scheme + 3);
    s = slash < 0 ? "/" : s.slice(slash);
  }
  const hash = s.indexOf("#");
  if (hash >= 0) s = s.slice(0, hash);
  const q = s.indexOf("?");
  return q < 0 ? [s || "/", ""] : [s.slice(0, q) || "/", s.slice(q + 1)];
}

function fromCombined(line) {
  const m = COMBINED.exec(line);
  if (!m) return null;
  const t = parseTime(m[3]);
  if (t === null) return null;
  const parts = m[4].split(" ");
  if (parts.length < 2) return null;
  const [path, query] = splitTarget(parts[1]);
  const ref = m[7] && m[7] !== "-" ? m[7] : "";
  const agent = m[8] && m[8] !== "-" ? m[8] : "";
  return {
    t, actor: `${m[1]}|${agent}`, method: parts[0].toUpperCase(), path, query,
    status: Number(m[5]), bytes: m[6] === "-" ? 0 : Number(m[6]) || 0, ref, agent,
  };
}

const PICK = {
  t: ["time", "timestamp", "@timestamp", "ts", "time_iso8601", "EdgeStartTimestamp", "date", "msec", "time_local"],
  ip: ["remote_addr", "ip", "client_ip", "clientIp", "ClientIP", "c-ip", "remote_ip", "client", "host"],
  method: ["method", "request_method", "ClientRequestMethod", "httpMethod", "cs-method"],
  url: ["uri", "url", "request_uri", "path", "ClientRequestURI", "cs-uri-stem"],
  status: ["status", "statusCode", "EdgeResponseStatus", "sc-status", "response"],
  bytes: ["bytes", "body_bytes_sent", "size", "EdgeResponseBytes", "sc-bytes", "bytes_sent"],
  ref: ["referer", "referrer", "http_referer", "ClientRequestReferer", "cs(Referer)"],
  agent: ["user_agent", "userAgent", "http_user_agent", "ClientRequestUserAgent", "agent", "cs(User-Agent)"],
};

function fromObject(o) {
  let flat = o.request && typeof o.request === "object" ? { ...o, ...o.request } : o;
  if (typeof o.request === "string" && o.request.includes(" ")) {
    const [method, url] = o.request.split(" "); // Nginx often writes "GET /path HTTP/1.1" in one field
    flat = { method, url, ...o };
  }
  const pick = (k) => {
    for (const name of PICK[k]) if (flat[name] !== undefined && flat[name] !== "") return flat[name];
  };
  let t = pick("t");
  if (typeof t === "string" && /^\d{9,19}(\.\d+)?$/.test(t)) t = Number(t);
  if (typeof t === "number") t = t > 1e17 ? t / 1e6 : t > 1e14 ? t / 1e3 : t > 1e11 ? t : t * 1000;
  else t = t === undefined ? null : parseTime(String(t));
  const url = pick("url");
  if (t === null || url === undefined) return null;
  const [path, query] = splitTarget(String(url));
  const agent = String(pick("agent") ?? "");
  return {
    t, actor: `${pick("ip") ?? "unknown"}|${agent}`, method: String(pick("method") ?? "GET").toUpperCase(), path, query,
    status: Number(pick("status") ?? 200), bytes: Number(pick("bytes") ?? 0) || 0, ref: String(pick("ref") ?? ""), agent,
  };
}

/** One line of an Apache, Nginx, Caddy, Cloudflare or generic JSON log. Returns null when it cannot be read. */
export function parseLine(line) {
  const s = line.trim();
  if (!s) return null;
  if (s[0] === "{") {
    try {
      return fromObject(JSON.parse(s));
    } catch {
      return null;
    }
  }
  return fromCombined(s);
}
