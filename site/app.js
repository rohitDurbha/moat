import { SCENES } from "./simulate.js";

const $ = (id) => document.getElementById(id);
const num = (n) => Math.round(n).toLocaleString("en-US");
const el = (tag, text, cls) => {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
};

// The simulation

const still = matchMedia("(prefers-reduced-motion: reduce)");
const worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
let scene = "cinema", seed = 1, id = 0, timers = [];

for (const [key, s] of Object.entries(SCENES)) {
  const b = el("button", s.name);
  b.role = "tab";
  b.dataset.scene = key;
  b.onclick = () => choose(key);
  $("tabs").append(b);
}
$("tabs").addEventListener("keydown", (e) => {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (!step) return;
  const keys = Object.keys(SCENES);
  choose(keys[(keys.indexOf(scene) + step + keys.length) % keys.length]);
  $("tabs").querySelector("[aria-selected=true]").focus();
});

function choose(key) {
  scene = key;
  const s = SCENES[key];
  for (const b of $("tabs").children) {
    b.setAttribute("aria-selected", b.dataset.scene === key);
    b.tabIndex = b.dataset.scene === key ? 0 : -1;
  }
  $("story").textContent = s.story;
  for (const [name, n, max] of [["people", s.people, s.people * 2], ["bots", s.bots, s.bots * 3]]) {
    Object.assign($(name), { min: name === "bots" ? 0 : 10, max, value: n });
    $(name + "-n").textContent = n;
  }
  run();
}

function run() {
  timers.forEach(clearTimeout);
  timers = [];
  const s = SCENES[scene];
  for (const side of ["bare", "moat"]) {
    const box = $(side);
    box.classList.add("busy");
    box.querySelector(".grid").replaceChildren(...Array.from({ length: s.places }, () => el("i")));
  }
  worker.postMessage({ id: ++id, scene, people: +$("people").value, bots: +$("bots").value, seed });
}

const runs = {};
worker.onmessage = ({ data }) => {
  if (data.id !== id) return;
  runs[data.side] = data.run;
  if (data.side === "moat") (show("bare", runs.bare), show("moat", runs.moat));
};

function show(side, r) {
  const s = SCENES[scene], box = $(side), cells = [...box.querySelectorAll(".grid i")];
  const span = { sale: (t) => (t - 60) * 60, freed: (t) => t / 2.2, inbox: (_, i) => i * 35 }[s.kind];
  let end = 0;
  r.taken.forEach((x, i) => {
    const c = cells[i];
    c.classList.add(x.bot ? "bot" : "p" + (1 + (Number(x.who.split(" ")[1]) % 5)));
    const wait = still.matches ? 0 : span(x.t, i) + i * 5;
    end = Math.max(end, wait);
    timers.push(setTimeout(() => c.classList.add("on"), wait));
  });
  timers.push(setTimeout(() => {
    const people = r.taken.filter((x) => !x.bot).length;
    const score = `People got ${people} of ${s.places} ${s.unit}`;
    box.querySelector(".score").textContent = score;
    box.querySelector(".load").textContent = `${num(r.reached)} requests reached the site`;
    box.querySelector(".grid").setAttribute("aria-label", score);
    box.classList.remove("busy");
  }, end + 200));
}

for (const name of ["people", "bots"]) {
  $(name).oninput = () => ($(name + "-n").textContent = $(name).value);
  $(name).onchange = run;
}
$("again").onclick = () => (seed++, run());
choose("cinema");

// Where it fits

const FITS = [
  ["Cinemas and events", "cinema", "Ask for the seat map every second and book the moment a seat is released.", "The seat map is shared for a few seconds and a busy release goes to a draw."],
  ["Courts and tee times", "courts", "Watch for cancellations all evening and take every good hour.", "A canceled hour collects entries first, and one player can only win so many."],
  ["Driving tests, visas and clinics", "appointments", "Grab every returned date and sell it to people who cannot wait any longer.", "Returned dates go to a draw among people who asked, with one win for each applicant."],
  ["Restaurants", "restaurants", "Reserve the best tables with no intention of eating there.", "Holding and canceling again and again stops working for a while."],
  ["Limited releases", "drops", "Refresh the product page several times a second and empty the stock.", "Orders from the first seconds are drawn at random, so speed buys nothing."],
  ["Job boards", "jobs", "Send hundreds of applications a day from a single account.", "Each account gets a sensible daily number, however quickly it can send them."],
  ["Travel", "travel", "Search fares without pause and hold seats that nobody pays for.", "Searches share their answers, and unpaid holds run out of chances."],
  ["Class registration", "classes", "Wait on a full class and take the place a second after someone drops it.", "The free place goes to a draw among the students who are watching it."],
  ["Archives and publishers", "archive", "Copy every page, again and again, until the server struggles.", "A page that is the same for everybody is built once and then handed out."],
];
for (const [name, preset, bots, moat] of FITS) {
  const row = el("div", undefined, "row"), h = el("h3", name), a = el("a", `See the ${preset} policy`);
  a.href = `https://github.com/rohitDurbha/moat/blob/main/presets/${preset}.json`;
  h.append(a);
  row.append(h, el("p", bots), el("p", moat));
  $("rows").append(row);
}

// Results

fetch("results.json").then((r) => (r.ok ? r.json() : null)).then((r) => {
  if (!r) return;
  const body = $("results-body");
  body.append(...r.intro.map((t) => Object.assign(el("p", t), { style: "margin-top:16px;max-width:64ch" })));
  const key = el("ul", undefined, "bars-key");
  key.innerHTML = '<li><i></i>Bots put together from recorded pages</li><li class="real"><i></i>Bots recorded in a study</li>';
  const bars = el("div", undefined, "bars");
  for (const b of r.bars) {
    const row = el("div", undefined, "bar" + (b.real ? " real" : "")), track = el("div", undefined, "track"), fill = el("div", undefined, "fill");
    fill.style.width = b.value * 100 + "%";
    track.append(fill);
    row.append(el("b", b.name), track, el("span", Math.round(b.value * 100) + "%"));
    bars.append(row);
  }
  body.append(key, bars, ...r.notes.map((t) => el("p", t, "note")));
  $("results").hidden = false;
}).catch(() => {});

// The log check

const reader = new Worker(new URL("./log-worker.js", import.meta.url), { type: "module" });
const say = (t) => ($("drop-state").textContent = t);
const read = (file) => {
  $("report").hidden = true;
  say(file ? `Reading ${file.name}` : "Reading the made-up log");
  reader.postMessage({ file });
};
$("file").onchange = (e) => e.target.files[0] && read(e.target.files[0]);
$("sample").onclick = () => read(null);
for (const [type, on] of [["dragover", true], ["dragleave", false], ["drop", false]])
  $("drop").addEventListener(type, (e) => {
    e.preventDefault();
    $("drop").classList.toggle("over", on);
    if (type === "drop" && e.dataTransfer.files[0]) read(e.dataTransfer.files[0]);
  });

reader.onmessage = ({ data }) => {
  if (data.progress !== undefined) return say(`Read ${Math.round(data.progress * 100)}% of the file`);
  if (data.error) return say(data.error);
  const r = data.report, q = r.requests_from, pct = (a, b) => (a ? "" : "0%") || ((100 * a) / Math.max(1, b)).toFixed(a / b < 0.1 ? 1 : 0) + "%";
  say(`Read ${num(r.requests)} requests${r.unreadable ? ` and skipped ${num(r.unreadable)} lines that could not be read` : ""}.`);
  const box = $("report");
  const parts = [["people", "Everyone else", q.everyone_else], ["said", "Bots that say so", q.declared_bots], ["quiet", "Bots that look like people", q.disguised_bots]];
  const split = el("div", undefined, "split"), list = el("ul", undefined, "splits"), who = el("div");
  for (const [cls, name, n] of parts) {
    const i = el("i", undefined, cls);
    i.style.flex = Math.max(n, 0.001);
    if (n) split.append(i);
    const li = el("li", undefined, cls);
    li.append(el("i"), `${name} ${pct(n, r.requests)}`);
    list.append(li);
  }
  who.append(el("h3", "Who sent the requests"), Object.assign(split, { style: "margin-top:12px" }), list);
  const saved = r.page_requests - r.page_requests_with_shared_answers;
  const table = (title, heads, rows, cls) => {
    const d = el("div"), w = el("div", undefined, "scroll"), t = el("table", undefined, cls), h = el("tr");
    for (const [name, n] of heads) h.append(el("th", name, n ? "n" : ""));
    t.append(h);
    for (const cells of rows) {
      const tr = el("tr");
      cells.forEach((c, i) => tr.append(el("td", c, heads[i][1] ? "n" : "")));
      t.append(tr);
    }
    w.append(t);
    d.append(el("h3", title), w);
    return d;
  };
  box.replaceChildren(
    who,
    el("p", `Sharing each answer for ${r.refresh} seconds would have spared your site ${num(saved)} of ${num(r.page_requests)} page requests, which is ${pct(saved, r.page_requests)}.`, "big"),
    table("Busiest addresses", [["Address"], ["Requests", 1], ["From bots", 1]], r.routes.slice(0, 8).map((x) => [x.id, num(x.requests), pct(x.automated, x.requests)])),
  );
  if (r.disguised.length) box.append(table("Visitors that look like people and act like bots", [["Network"], ["Requests", 1], ["What stood out"]], r.disguised.slice(0, 8).map((x) => [x.address, num(x.requests), x.reasons[0] ?? "An unusual mix of requests"]), "why"));
  const save = el("a", "Save a first policy from this log", "button");
  save.href = URL.createObjectURL(new Blob([JSON.stringify({ name: "my site", identity: ["cookie:session", "address"], ...r.policy }, null, 2)], { type: "application/json" }));
  save.download = "policy.json";
  const last = el("div");
  last.append(save);
  box.append(last);
  box.hidden = false;
};
