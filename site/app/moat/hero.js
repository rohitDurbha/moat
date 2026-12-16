// The first screen. The page is the island, bots run at it from every side, and the bridge comes down
// for a few people at a time.
import { along, distance, grid, wallFort } from "./field.js";
import { Water } from "./water.js";
import { any, bridge, clamp, ease, fit, loop, mix, pop, still, swing, token, LINE } from "./tokens.js";

const SEATS = 8, CYCLE = 9;

export class Hero {
  constructor(box, below, above) {
    Object.assign(this, { box, below, above, bots: [], crowd: [], water: new Water(below), clock: 2 });
    this.size();
    this.watch = new ResizeObserver(() => {
      clearTimeout(this.later);
      this.later = setTimeout(() => this.size(), 120);
    });
    this.watch.observe(box);
    if (!still()) this.stop = loop(box, (t, dt) => this.frame(t + 2, dt));
  }

  size() {
    const { width: W, height: H } = this.box.getBoundingClientRect();
    if (!W || (W === this.W && Math.abs(H - this.H) < 2)) return;
    const v = Math.min(W, H), phone = W < 700, m = phone ? 25 : v * 0.095, b = phone ? 70 : v * 0.25, f = b * (phone ? 0.4 : 0.32);
    const ground = phone ? 92 : clamp(v * 0.17, 110, 220), edge = phone ? 1 : v * 0.012;
    const x0 = edge + m + f, y0 = edge + m + f, x1 = W - x0, y1 = H - ground - m;
    Object.assign(this, { W, H, m, ground, x0, y0, x1, y1, unit: phone ? 11 : clamp(v * 0.017, 13, 22) });
    const top = phone ? 0 : clamp(Math.round((x1 - x0) / (v * 0.9)) - 1, 1, 3), side = phone ? Math.round((y1 - y0) / 330) : 0;
    this.poly = wallFort(x0, y0, x1, y1, b, [top, side, 0, side]);
    this.walls = along(this.poly, 26).filter((p) => p.y < H - ground * 0.6);
    this.water.shape(grid(this.poly, W, H), m, W, H);
    this.c = fit(this.above, W, H);
    this.gate = { x: W * 0.5, y: y1 };
    this.box.style.setProperty("--x", `${x0}px`);
    this.box.style.setProperty("--top", `${y0}px`);
    this.box.style.setProperty("--bottom", `${H - y1}px`);
    // The headline is as large as the island allows. Its longest line is a little over eleven times its size, and about five on a phone.
    const room = y1 - y0 - (phone ? 190 : clamp(v * 0.155, 120, 200));
    this.box.style.setProperty("--fs", `${Math.min((x1 - x0 - (phone ? 26 : 0)) / (phone ? 5.2 : 11.5), room / (phone ? 5.1 : 1.95))}px`);
    this.box.style.setProperty("--b", `${b}px`);
    this.box.style.setProperty("--f", `${f}px`);
    this.crowd = [];
    const n = phone ? 22 : clamp(Math.round(W / 26), 40, 90);
    for (let i = 0; i < n; i++) this.crowd.push(this.person(i / n));
    if (still()) this.frame(2, 0);
  }

  person(u = Math.random()) {
    const spread = Math.min(this.W * 0.42, 780), side = (u - 0.5) * 2;
    return {
      kind: Math.random() < 0.12 ? 0 : 1 + Math.floor(Math.random() * 5),
      x: this.gate.x + Math.sign(side) * Math.abs(side) ** 1.15 * spread, y: this.H - any(this.W < 700 ? 0.46 : 0.3, this.W < 700 ? 0.86 : 0.7) * this.ground,
      sway: any(0, 7), born: this.clock, state: "wait",
    };
  }

  /** A bot runs at the nearest wall. With a target it runs at that point, and the water stops it on the way. */
  send(target) {
    const p = target ? this.walls.reduce((a, w) => ((w.x - target.x) ** 2 + (w.y - target.y) ** 2 < (a.x - target.x) ** 2 + (a.y - target.y) ** 2 ? w : a)) : this.walls[Math.floor(Math.random() * this.walls.length)];
    if (!p || this.bots.length > 60) return;
    const reach = any(0.28, 0.68) * this.m, slide = any(-30, 30);
    this.bots.push({ x0: p.x + p.nx * (this.m + 90) + p.ny * slide, y0: p.y + p.ny * (this.m + 90) - p.nx * slide, x1: p.x + p.nx * reach, y1: p.y + p.ny * reach, t: this.clock, run: any(0.28, 0.5), wet: false, spin: any(-1, 1) });
  }

  /** Where the pointer is decides what happens. In the water it makes a wave, and a press sends in a bot. */
  touch(x, y, press) {
    if (still()) return;
    const d = distance(this.poly, x, y);
    if (press) return this.send({ x, y });
    if (d > 0 && d < this.m && this.clock - (this.waved ?? 0) > 0.11) (this.waved = this.clock), this.water.drop(x, y, this.clock, 0.35);
  }

  frame(clock, dt) {
    this.clock = clock;
    const { c, W, H, m, gate, unit } = this, quiet = still();
    c.clearRect(0, 0, W, H);

    // Bots
    if (!quiet) {
      this.due = (this.due ?? 0) - dt;
      if (this.due <= 0) (this.due = any(0.04, 0.26) * clamp(1500 / W, 0.7, 2.2)), this.send();
    }
    this.bots = this.bots.filter((b) => clock - b.t < b.run + 1.5);
    for (const b of this.bots) {
      const run = (clock - b.t) / b.run, sunk = clamp((clock - b.t - b.run) / 1.4);
      if (run >= 1 && !b.wet) (b.wet = true), this.water.drop(b.x1, b.y1, clock, any(0.7, 1.1));
      const k = clamp(run), x = mix(b.x0, b.x1, k), y = mix(b.y0, b.y1, k) + sunk * 5;
      c.save();
      c.translate(x, y);
      c.rotate(b.spin * sunk * 0.9);
      token(c, 0, 0, unit, 0, 1 - 0.75 * ease(sunk), 1 - sunk ** 1.5);
      c.restore();
    }

    // The bridge, and the people who are drawn
    const at = quiet ? 5.4 : (clock - 2) % CYCLE, round = Math.floor((clock - 2) / CYCLE);
    if (round !== this.round) {
      this.round = round;
      this.crowd = this.crowd.filter((p) => p.state === "wait");
      for (const p of this.crowd) p.turn = undefined;
      this.drawn = [...this.crowd].sort(() => Math.random() - 0.5).slice(0, SEATS);
      this.drawn.forEach((p, i) => ((p.turn = i), (p.from = [p.x, p.y])));
    }
    const open = clamp((at - 1.6) / 0.7) * (1 - clamp((at - 6.2) / 0.6)), wide = unit * 2.5;
    bridge(c, gate.x, gate.y + m + 1, gate.x, gate.y - 1, wide, open);

    const gap = unit * 1.75, seatY = gate.y - unit * 1.9, gone = clamp((at - 7.9) / 0.8);
    c.lineWidth = 1;
    c.strokeStyle = LINE;
    for (let i = 0; i < SEATS; i++) {
      c.globalAlpha = 0.5;
      c.beginPath();
      c.arc(gate.x + (i - (SEATS - 1) / 2) * gap, seatY, unit * 0.62, 0, 7);
      c.stroke();
    }
    c.globalAlpha = 1;

    for (const p of this.crowd) {
      const here = pop((clock - p.born) / 0.5);
      if (p.turn === undefined) {
        token(c, p.x + Math.sin(clock * 0.8 + p.sway) * 1.6, p.y + Math.cos(clock * 1.1 + p.sway) * 1.6, unit, p.kind, quiet ? 1 : here);
        continue;
      }
      const [x0, y0] = p.from, order = [3, 4, 2, 5, 1, 6, 0, 7][p.turn], seat = gate.x + (order - (SEATS - 1) / 2) * gap;
      const go = at - 2.2 - p.turn * 0.3, lane = gate.x + (p.turn % 2 ? 1 : -1) * wide * 0.2;
      const a = swing(go / 0.9), b = swing((go - 0.85) / 0.8), s = swing((go - 1.5) / 0.6);
      const x = mix(mix(x0, lane, a), seat, s), y = mix(mix(mix(y0, gate.y + m + unit, a), gate.y - unit, b), seatY, s);
      const ring = clamp((at - 0.7) / 0.5) * (1 - clamp(go / 0.4));
      if (ring > 0) {
        c.globalAlpha = ring;
        c.lineWidth = 1.4;
        c.beginPath();
        c.arc(x, y, unit * (0.7 + 0.5 * (1 - ring)), 0, 7);
        c.stroke();
      }
      if (s >= 1) p.state = "in";
      token(c, x, y, unit, p.kind, 1 - gone, 1 - gone);
    }
    if (!quiet && this.crowd.length - SEATS < this.W / 28 && at > 5 && Math.random() < dt * 3) this.crowd.push(this.person());
    this.water.draw(clock);
  }

  free() {
    this.stop?.();
    this.watch.disconnect();
    clearTimeout(this.later);
    this.water.free();
  }
}
