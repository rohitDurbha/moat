// Opens the built site at many window sizes and measures it, so that text never touches the moat, the robots' wheel or other text.
// Run `npm run build` first and then `npm run check`.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { chromium } from "playwright";

const SIZES = [[320, 568], [360, 740], [375, 667], [390, 844], [430, 932], [768, 1024], [820, 1180], [1024, 768], [1180, 820], [1280, 620], [1280, 720], [1366, 657], [1440, 715], [1440, 789], [1440, 900], [1512, 860], [1728, 1000], [1920, 1080], [2300, 1250], [2560, 1300], [3440, 1300]];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const dist = new URL("../dist", import.meta.url).pathname;
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://site").pathname;
  try { const body = await readFile(join(dist, path === "/" ? "index.html" : path)); res.writeHead(200, { "content-type": TYPES[extname(path)] ?? "text/html" }).end(body); } catch { res.writeHead(404).end(); }
}).listen(0);
await new Promise((r) => server.once("listening", r));
const home = `http://127.0.0.1:${server.address().port}/`;

/** Runs inside the page. Every block of text becomes the boxes of its lines, and the boxes are compared. */
function measure({ blocks, walls, clear = 4 }) {
  const out = [], found = [];
  const seen = (e) => { for (let p = e; p && p !== document.body; p = p.parentElement) { const s = getComputedStyle(p); if (s.visibility === "hidden" || s.display === "none" || Number(s.opacity) < 0.05) return false; } return true; };
  for (const [name, selector] of Object.entries(blocks)) {
    document.querySelectorAll(selector).forEach((e, i) => {
      if (!seen(e)) return;
      const range = document.createRange();
      range.selectNodeContents(e);
      const solid = e.matches("button, a.button, .liquid, svg, .number");
      // A line box is taller than its letters, so a fifth is taken off above and below.
      const boxes = (solid ? [e.getBoundingClientRect()] : [...range.getClientRects()]).filter((b) => b.width > 1 && b.height > 1).map((b) => { const cut = solid ? 0 : b.height * 0.2; return { l: b.left, r: b.right, t: b.top + cut, b: b.bottom - cut }; });
      if (boxes.length) found.push({ name: document.querySelectorAll(selector).length > 1 ? `${name} "${e.textContent.trim().slice(0, 18) || e.getAttribute("aria-label")}"` : name, group: name, e, boxes });
    });
  }
  for (const f of found) for (const b of f.boxes) {
    if (b.l < -0.5 || b.r > innerWidth + 0.5) out.push(`${f.name} leaves the side of the window`);
    if (walls?.inside && (b.t < 0 || b.b > innerHeight + 0.5)) out.push(`${f.name} leaves the top or bottom of the window`);
  }
  for (let i = 0; i < found.length; i++) for (let j = i + 1; j < found.length; j++) {
    const p = found[i], q = found[j];
    if (p.e.contains(q.e) || q.e.contains(p.e) || (p.group === "steps" && q.group === "steps")) continue;
    const hit = p.boxes.some((a) => q.boxes.some((b) => a.l < b.r + clear && b.l < a.r + clear && a.t < b.b + clear && b.t < a.b + clear));
    if (hit) out.push(`${p.name} touches ${q.name}`);
  }
  if (walls) {
    const box = document.querySelector(walls.of), m = box.moat, o = box.getBoundingClientRect(), shift = walls.middle ? [o.left + o.width / 2, o.top + o.height / 2] : [o.left, o.top];
    const far = (x, y) => {
      let best = Infinity, inside = false;
      const P = m.poly;
      for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
        const [ax, ay] = P[i], [bx, by] = P[j], ex = bx - ax, ey = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey)));
        best = Math.min(best, Math.hypot(x - ax - ex * t, y - ay - ey * t));
        if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
      }
      return inside ? -best : best;
    };
    for (const f of found) {
      if (walls.skip?.includes(f.group)) continue;
      let worst = -Infinity, near = Infinity;
      for (const b of f.boxes) for (let k = 0; k <= 12; k++) for (const [x, y] of [[b.l + ((b.r - b.l) * k) / 12, b.t], [b.l + ((b.r - b.l) * k) / 12, b.b], [b.l, b.t + ((b.b - b.t) * k) / 12], [b.r, b.t + ((b.b - b.t) * k) / 12]]) { const d = far(x - shift[0], y - shift[1]); worst = Math.max(worst, d); near = Math.min(near, d); }
      if (walls.land && worst > -walls.gap) out.push(`${f.name} is ${Math.round(-worst)} px from the wall and needs ${walls.gap}`);
      if (!walls.land && near < m.m + walls.gap) out.push(`${f.name} is ${Math.round(near - m.m)} px from the water and needs ${walls.gap}`);
    }
  }
  return [...new Set(out)];
}

const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"] });
let wrong = 0;
for (const [width, height] of SIZES) {
  // Reduced motion gives the finished picture at once, so nothing is measured halfway through a move.
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: "reduce" }), errors = [], report = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(home);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
  const places = new Map(), say = (where, list) => list.forEach((x) => places.set(x, [...(places.get(x) ?? []), where]));
  const go = async (y) => { await page.evaluate((y) => scrollTo({ top: typeof y === "string" ? document.querySelector(y).getBoundingClientRect().top + scrollY : y * innerHeight, behavior: "instant" }), y); await page.waitForTimeout(200); };

  say("page", await page.evaluate(() => (document.documentElement.scrollWidth > innerWidth ? [`is ${document.documentElement.scrollWidth - innerWidth} px too wide`] : [])));
  say("opening", await page.evaluate(measure, { blocks: { headline: "h1", text: ".opening-foot p", button: ".opening-foot .button", name: ".corner.name", github: ".corner.right" }, walls: { of: ".opening", land: true, gap: 10, inside: true } }));
  say("opening", await page.evaluate(() => {
    // The row of seats is drawn on the canvas, so its place is worked out from the same numbers.
    const m = document.querySelector(".opening").moat, half = m.unit * 1.75 * 4, top = m.gate.y - m.unit * 2.6;
    return ["h1", ".opening-foot p", ".opening-foot .button"].flatMap((s) => { const e = document.querySelector(s), r = document.createRange(); r.selectNodeContents(e); return [...(s.endsWith("button") ? [e.getBoundingClientRect()] : r.getClientRects())].some((b) => b.bottom > top - 4 && b.left < m.gate.x + half + 6 && b.right > m.gate.x - half - 6) ? [`${s} touches the row of seats`] : []; });
  }));

  say("opening", await page.evaluate(() => {
    const m = document.querySelector(".opening").moat, hint = document.querySelector(".hint").getBoundingClientRect(), out = [];
    if (m.crowd.some((p) => p.y + m.unit * 0.5 > hint.top && p.x + m.unit > hint.left && p.x - m.unit < hint.right)) out.push("somebody in the crowd stands on the legend");
    if (m.dry < 60) out.push("there is no dry ground for the crowd");
    const h = document.querySelector("h1"), lines = new Set([...(() => { const r = document.createRange(); r.selectNodeContents(h); return r.getClientRects(); })()].map((b) => Math.round(b.top))).size;
    if (lines > (document.querySelector(".opening").dataset.tall === "true" ? 5 : 2)) out.push(`the headline has ${lines} lines`);
    return out;
  }));

  const story = { heading: ".say h2", ask: ".say .ask", text: ".say p:not(.ask)", state: ".facts .ask", number: ".facts dd", meaning: ".facts dt", steps: ".steps button", switch: ".liquid", side: ".valve > button:not(.liquid)", icon: ".wheel[data-on=true] button", label: ".wheel[data-on=true] button:not([aria-checked=true]) em" };
  for (let part = 0; part < 5; part++) {
    await go(`#holds`);
    await page.evaluate((p) => scrollBy({ top: innerHeight * (0.95 * p + (p === 4 ? 0.12 : 0.7)), behavior: "instant" }), part);
    await page.waitForTimeout(300);
    for (const key of part < 4 ? [null] : await page.$$eval(".wheel button", (b) => b.map((x) => x.dataset.scene))) {
      if (key) { await page.evaluate((k) => document.querySelector(`[data-scene=${k}]`).click(), key); await page.waitForTimeout(260); }
      say(key ?? `part ${part + 1}`, await page.evaluate(measure, { blocks: story, clear: 3, walls: { of: ".stage", middle: true, gap: 4, skip: ["icon"], inside: true } }));
    }
  }
  await go(".speed");
  say("speed", await page.evaluate(measure, { blocks: { heading: ".speed h2", number: ".race dd", meaning: ".race dt", curve: ".race svg text", note: ".race .small" } }));
  await go(".field");
  await page.waitForSelector(".sight", { timeout: 20000 });
  await page.waitForTimeout(800);
  say("log check", await page.evaluate(measure, { blocks: { heading: ".tower h2, .tower h3", text: ".tower p", number: ".sight dd", meaning: ".sight dt", button: ".tower .button", link: ".tower .quiet", key: ".keys li", who: ".rhythm b", why: ".rhythm span", share: ".glasses strong", kind: ".glasses li span" } }));
  say("setup", await page.evaluate(measure, { blocks: { heading: ".raise h2", words: ".sentence label", site: ".sentence input", text: ".raise p", button: ".raise .button", setting: ".setting" } }));
  say("limits", await page.evaluate(measure, { blocks: { heading: ".shallow h2", name: ".shallow strong", text: ".shallow li span" } }));
  say("end", await page.evaluate(measure, { blocks: { text: ".colophon p" } }));
  report.push(...[...places].map(([what, where]) => `${what} (${[...new Set(where)].join(", ")})`), ...errors.map((e) => `script error: ${e}`));
  wrong += report.length;
  console.log(`${width} by ${height}: ${report.length ? "" : "nothing touches"}`);
  for (const line of report) console.log(`  ${line}`);
  await page.close();
}
await browser.close();
server.close();
if (wrong) { console.error(`\n${wrong} things to fix`); process.exit(1); }
