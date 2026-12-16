// Two ways to use Moat with Node. `proxy` stands in front of a site written in any language,
// and `middleware` goes inside an Express or Connect app.

import http from "node:http";
import https from "node:https";
import { gunzipSync, brotliDecompressSync, inflateSync } from "node:zlib";

const HOP = new Set(["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailer", "transfer-encoding", "upgrade"]);
const MAX_BODY = 10 * 1024 * 1024;

function readAll(stream, limit = Infinity) {
  return new Promise((resolve, reject) => {
    const parts = [];
    let size = 0;
    stream.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error("The request is too large"), { status: 413 }));
        stream.destroy();
      } else parts.push(c);
    });
    stream.on("end", () => resolve(Buffer.concat(parts)));
    stream.on("error", reject);
  });
}

const split = (url) => {
  const q = url.indexOf("?");
  return q < 0 ? [url, ""] : [url.slice(0, q), url.slice(q + 1)];
};

function send(res, a, head) {
  const headers = {};
  for (const [k, v] of Object.entries(a.headers ?? {})) if (!HOP.has(k) && k !== "content-length") headers[k] = v;
  const body = a.body === undefined || a.body === null ? Buffer.alloc(0) : typeof a.body === "string" ? Buffer.from(a.body) : Buffer.from(a.body.buffer ?? a.body, a.body.byteOffset ?? 0, a.body.byteLength);
  if (a.status !== 204 && a.status !== 304) headers["content-length"] = body.length;
  res.writeHead(a.status, headers);
  res.end(head ? undefined : body);
}

/** A redirect to the site's own address is turned into one that stays behind Moat. */
const home = (location, origin, host, secure) => (host && (location === origin || location.startsWith(origin + "/")) ? `${secure ? "https" : "http"}://${host}${location.slice(origin.length)}` : location);

const unpack = { gzip: gunzipSync, br: brotliDecompressSync, deflate: inflateSync };

/** Starts nothing by itself. Call listen() on what it returns. */
export function proxy(moat, origin) {
  const target = new URL(origin);
  const client = target.protocol === "https:" ? https : http;
  const agent = new client.Agent({ keepAlive: true, maxSockets: 256 });

  return http.createServer(async (req, res) => {
    try {
      const body = req.method === "GET" || req.method === "HEAD" ? undefined : await readAll(req, MAX_BODY);
      const [path, query] = split(req.url);
      const ip = req.socket.remoteAddress?.replace(/^::ffff:/, "");
      const ask = () =>
        new Promise((resolve, reject) => {
          const headers = {};
          for (const [k, v] of Object.entries(req.headers)) if (!HOP.has(k) && k !== "x-moat-ticket") headers[k] = v;
          headers.host = target.host;
          headers["x-forwarded-for"] = [req.headers["x-forwarded-for"], ip].filter(Boolean).join(", ");
          headers["x-forwarded-host"] = req.headers.host ?? "";
          headers["accept-encoding"] = "gzip, br";
          if (body) headers["content-length"] = body.length;
          const out = client.request({ protocol: target.protocol, hostname: target.hostname, port: target.port, method: req.method, path: req.url, headers, agent }, async (r) => {
            try {
              let data = await readAll(r);
              const h = { ...r.headers };
              const packed = unpack[h["content-encoding"]];
              if (packed && data.length) {
                data = packed(data);
                delete h["content-encoding"];
              }
              h.location &&= home(h.location, target.origin, req.headers.host, req.socket.encrypted || req.headers["x-forwarded-proto"] === "https");
              resolve({ status: r.statusCode, headers: h, body: data });
            } catch (e) {
              reject(e);
            }
          });
          out.on("error", reject);
          out.end(body);
        });
      send(res, await moat.handle({ method: req.method, path, query, headers: req.headers, ip, body }, ask), req.method === "HEAD");
    } catch (e) {
      if (!res.headersSent) send(res, { status: e.status ?? 502, headers: { "content-type": "text/plain" }, body: e.status ? e.message : "The site did not answer" });
      else res.destroy();
    }
  });
}

/** Express or Connect middleware. Put it before your routes and after anything that parses the body. */
export function middleware(moat) {
  return (req, res, next) => {
    const [path, query] = split(req.originalUrl ?? req.url);
    const body = req.body === undefined || typeof req.body === "string" || Buffer.isBuffer(req.body) ? req.body : JSON.stringify(req.body);
    let direct = false;
    const ask = () =>
      new Promise((resolve) => {
        // Collect what the route writes, so that it can be shared or counted before it is sent.
        const parts = [];
        const write = res.write, end = res.end, writeHead = res.writeHead;
        const grab = (c, enc) => c && typeof c !== "function" && parts.push(Buffer.isBuffer(c) ? c : Buffer.from(c, typeof enc === "string" ? enc : "utf8"));
        res.writeHead = (status, a, b) => {
          res.statusCode = status;
          for (const [k, v] of Object.entries((typeof a === "object" ? a : b) ?? {})) res.setHeader(k, v);
          return res;
        };
        res.write = (c, enc) => (grab(c, enc), true);
        res.end = (c, enc) => {
          grab(c, enc);
          Object.assign(res, { write, end, writeHead });
          const headers = { ...res.getHeaders() };
          for (const k of Object.keys(headers)) res.removeHeader(k);
          resolve({ status: res.statusCode, headers, body: Buffer.concat(parts) });
          return res;
        };
        direct = true;
        next(); // an error in the route reaches the app's own error page, which is collected like any answer
      });
    moat.handle({ method: req.method, path, query, headers: req.headers, ip: req.ip ?? req.socket.remoteAddress, body }, ask).then(
      (a) => send(res, a, req.method === "HEAD"),
      (e) => (direct ? res.destroy(e) : next(e)),
    );
  };
}
