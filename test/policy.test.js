import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { definePolicy } from "../src/policy.js";

test("routes match in order, with names and wildcards", () => {
  const p = definePolicy({ routes: [{ match: "GET /a/:x/b", role: "availability" }, { match: "GET /a/**", role: "content" }, { match: "/any.html", role: "open" }] });
  assert.deepEqual(p.find("GET", "/a/12/b").params, { x: "12" });
  assert.equal(p.find("GET", "/a/12/c/d").route.role, "content");
  assert.equal(p.find("POST", "/a/12/b"), null);
  assert.equal(p.find("DELETE", "/any.html").route.role, "open");
  assert.equal(p.find("GET", "/anyxhtml"), null);
  assert.equal(p.find("HEAD", "/a/1/b").route.role, "availability");
  assert.equal(p.find("GET", "/a/%E0%A4%A/b").params.x, "%E0%A4%A");
});

test("mistakes are explained together", () => {
  assert.throws(() => definePolicy({ mode: "on", routes: [{ match: "GET /", role: "seats" }, { role: "open" }, { match: "/x", role: "hold", lifetime: "5m" }] }), (e) => {
    assert.match(e.message, /mode must be/);
    assert.match(e.message, /unknown role "seats"/);
    assert.match(e.message, /route 2 has no match/);
    assert.match(e.message, /needs a number for lifetime/);
    return true;
  });
});

test("every preset that ships can be used and starts in watch mode", () => {
  const dir = new URL("../presets/", import.meta.url);
  const files = readdirSync(dir);
  assert.ok(files.length >= 8);
  for (const f of files) {
    const p = definePolicy(JSON.parse(readFileSync(new URL(f, dir))));
    assert.equal(p.mode, "watch", f);
    assert.ok(p.routes.length >= 3, f);
  }
});
