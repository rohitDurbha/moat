import test from "node:test";
import assert from "node:assert/strict";
import { parseLine, Audit } from "../src/index.js";

test("reads Apache and Nginx lines", () => {
  const r = parseLine('54.36.149.41 - - [22/Jan/2019:03:56:14 +0330] "GET /filter/27?x=1&y=2 HTTP/1.1" 200 30577 "-" "Mozilla/5.0 (compatible; AhrefsBot/6.1)" "-"');
  assert.equal(r.t, Date.UTC(2019, 0, 22, 0, 26, 14));
  assert.deepEqual([r.method, r.path, r.query, r.status, r.bytes, r.ref], ["GET", "/filter/27", "x=1&y=2", 200, 30577, ""]);
});

test("reads JSON lines from common servers", () => {
  const nginx = parseLine('{"time":"2026-12-01T10:00:00Z","remote_addr":"1.2.3.4","request_method":"POST","uri":"/book?id=3","status":201}');
  assert.deepEqual([nginx.method, nginx.path, nginx.query, nginx.status], ["POST", "/book", "id=3", 201]);
  const cloudflare = parseLine('{"EdgeStartTimestamp":1764583200000000000,"ClientIP":"1.2.3.4","ClientRequestMethod":"GET","ClientRequestURI":"/a","EdgeResponseStatus":200}');
  assert.equal(new Date(cloudflare.t).getUTCFullYear(), 2025);
  const caddy = parseLine('{"ts":1764583200.5,"request":{"remote_ip":"1.2.3.4","method":"GET","uri":"/a"},"status":200}');
  assert.equal(caddy.t, 1764583200500);
});

test("skips what it cannot read without stopping", () => {
  for (const bad of ["", "nonsense", "{broken", '1.1.1.1 - - [bad] "GET / HTTP/1.1" 200 1', '{"a":1}']) assert.equal(parseLine(bad), null);
});

test("the audit counts what shared answers would save and hides addresses", () => {
  const a = new Audit({ refresh: 10 });
  const t0 = Date.UTC(2026, 11, 1, 10);
  for (let i = 0; i < 600; i++) a.add({ t: t0 + i * 1000, actor: "203.0.113.77|Mozilla", agent: "Mozilla", method: "GET", path: "/showtimes/9/seats", query: "", status: 200, ref: "" });
  const r = a.finish();
  assert.equal(r.requests, 600);
  assert.equal(r.page_requests_with_shared_answers, 60);
  assert.equal(r.routes[0].role, "availability");
  assert.equal(r.policy.routes[0].match, "GET /showtimes/*/seats");
  assert.ok(!JSON.stringify(r).includes("203.0.113.77"));
});

test("a JSON log from Nginx with the whole request in one field", () => {
  for (const time of ['"time":1700000000.5', '"msec":"1700000000.500"', '"time_iso8601":"2023-11-14T22:13:20.500Z"']) {
    const r = parseLine(`{${time},"remote_addr":"10.1.1.1","request":"POST /p/1?a=b HTTP/1.1","status":"201","http_referer":"","http_user_agent":"x"}`);
    assert.deepEqual([r.t, r.method, r.path, r.query, r.status, r.actor], [1700000000500, "POST", "/p/1", "a=b", 201, "10.1.1.1|x"]);
  }
});
