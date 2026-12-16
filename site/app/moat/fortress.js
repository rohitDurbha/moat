// The fort that the middle of the page is about. It has nine points, like Palmanova, the Italian town
// that was drawn as a star in 1593. Scrolling shows its four parts, and then each point guards one industry.
import { grid, starFort } from "./field.js";
import { PLANS, scatter } from "./places.js";
import { Water } from "./water.js";
import { any, bridge, clamp, ease, fit, loop, mix, pop, still, swing, token, LINE, PEOPLE } from "./tokens.js";

const POINTS = 9, TURN = (2 * Math.PI) / POINTS;
export const ORDER = ["cinema", "drops", "courts", "restaurants", "travel", "appointments", "classes", "jobs", "archive"];

export class Fortress {
  /** @param tell receives small facts for the text beside the picture */
  constructor(box, below, above, tell = () => {}) {
    Object.assign(this, { box, below, above, tell, water: new Water(below), part: 0, reach: 0, filled: true, sinking: [], fill: 0, turn: 0, aim: 0, scene: "cinema", run: null, asked: 0, built: 0, builtAt: -9 });
    this.circle = Array.from({ length: 27 }, (_, i) => ({ a: (i / 27) * 2 * Math.PI + any(-0.06, 0.06), kind: [3, 11, 20].includes(i) ? 0 : 1 + (i % 5), hop: any(0, 6), pace: any(0.6, 1.7) }));
    box.moat = this;
    this.size();
    this.watch = new ResizeObserver(() => (clearTimeout(this.later), (this.later = setTimeout(() => this.size(), 120))));
    this.watch.observe(box);
    this.quiet = still();
    if (this.quiet) this.frame(4, 0);
    else this.stop = loop(box, (t, dt) => this.frame(t + 3, dt));
  }

  size() {
    const { width: W, height: H } = this.box.getBoundingClientRect();
    if (!W || (W === this.W && H === this.H)) return;
    // The wheel of icons has to fit around the fort, so its icons and their names decide how large the fort can be.
    const phone = innerWidth <= 700, stacked = innerWidth <= 1080, icon = Math.min(phone ? 38 : clamp(Math.min(innerWidth, innerHeight) * 0.056, 44, 84), H * 0.15), name = phone ? 0 : parseFloat(getComputedStyle(document.documentElement).fontSize) * 1.3;
    const far = Math.min(H / 2 - 8 - icon * 0.6, (H / 2 - 8 - icon * 0.5 - name) / 0.94, stacked ? (W / 2 + 10 - icon * 0.5) / 0.985 : Infinity), out = icon * 0.5 + 8;
    const S = Math.min(W, H, (far - out) / 0.39), R = S * 0.298, m = S * 0.074;
    Object.assign(this, { W, H, S, R, m, inner: R * 0.665, unit: clamp(S * 0.018, 7, 19), x: W / 2, y: H / 2 });
    this.poly = starFort(POINTS, R, { depth: 0.75 });
    this.water.shape(grid(this.poly, W, H, [W / 2, H / 2], 360), m, W, H, [W / 2, H / 2]);
    this.c = fit(this.above, W, H);
    this.box.style.setProperty("--r", `${S * 0.39 + out}px`);
    this.box.style.setProperty("--s", `${icon}px`);
    this.curtain = R * 0.75 * Math.cos(TURN * (0.5 - 0.16)) ; // how far the wall is from the middle where the bridge lands
    if (this.quiet) this.frame(4, 0);
  }

  /** Scrolling calls this. `part` is 0 to 4 and `reach` is how far into that part the page is. */
  go(part, reach) {
    if (part !== this.part) {
      this.part = part;
      this.since = this.clock;
      this.sinking = this.sinking.filter((b) => b.wet);
      this.walk = null;
    }
    this.reach = reach;
    if (this.quiet) this.frame(4, 0);
  }

  /** Shows one industry with the result of a real run of the engine. */
  show(scene, run, filled) {
    const now = this.clock ?? 0, moved = scene !== this.scene;
    if (moved) {
      const want = -ORDER.indexOf(scene) * TURN;
      this.aim = want + Math.round((this.aim - want) / (2 * Math.PI)) * 2 * Math.PI; // the short way round
      this.changed = now;
    }
    const r = run?.[filled ? "moat" : "bare"];
    Object.assign(this, { scene, filled, run: r && { ...r, start: now + (moved ? 0.7 : 0.4), seats: scatter(r.taken.length) } });
    if (this.quiet) Object.assign(this, { turn: this.aim, fill: filled ? 1 : 0 }), this.run && (this.run.start = -99), this.frame(4, 0);
  }

  send(angle = this.part === 4 ? this.between() : any(0, 2 * Math.PI), far = null) {
    if (this.sinking.length > 46) return;
    this.sinking.push({ a: angle, t: this.clock, run: any(0.3, 0.55), from: this.R + this.m + any(30, 70), stop: far ?? this.R * any(0.95, 1.06) + this.m * 0.3, spin: any(-1, 1), wet: false, through: this.fill < 0.35 });
  }

  /** A way to the fort that passes between two icons of the wheel and leaves the bridge free. */
  between() {
    const gap = [0, 1, 2, 3, 5, 6, 7, 8][Math.floor(Math.random() * 8)];
    return -Math.PI / 2 + (gap + 0.5) * TURN + any(-0.12, 0.12);
  }

  touch(x, y, press) {
    if (this.quiet) return;
    const dx = x - this.x, dy = y - this.y, r = Math.hypot(dx, dy);
    if (press && r > this.R * 0.7) return this.send(Math.atan2(dy, dx));
    if (r > this.R * 0.75 && r < this.R + this.m && this.clock - (this.waved ?? 0) > 0.11) (this.waved = this.clock), this.water.drop(x, y, this.clock, 0.35);
  }

  frame(clock, dt) {
    this.clock = clock;
    const { c, W, H, part, quiet } = this;
    c.clearRect(0, 0, W, H);

    const want = part === 0 ? clamp((this.reach - 0.18) / 0.42) : part === 4 ? (this.filled ? 1 : 0) : 1;
    this.fill = quiet ? want : mix(this.fill, want, 1 - Math.exp(-dt * (part === 4 ? 2.6 : 7)));
    this.turn = quiet ? this.aim : mix(this.turn, this.aim, 1 - Math.exp(-dt * 5));
    this.water.fill = this.fill < 0.004 ? 0 : this.fill;
    this.water.turn = this.turn;
    this.wheel?.style.setProperty("--turn", `${this.turn}rad`);

    // The counters start again when the moat fills, so the numbers with and without it are never mixed.
    if (part === 0 && this.full !== this.fill >= 0.35) {
      Object.assign(this, { full: this.fill >= 0.35, asked: 0, built: 0, builtAt: -9 });
      this.tell({ asked: 0, built: 0, full: this.full });
    }
    this.bots(clock, dt);
    const fade = quiet ? 1 : ease((clock - (this.since ?? 0)) / 0.6);
    c.save();
    c.translate(this.x, this.y);
    if (part < 4) this.treasure(clock, part === 0 ? 1 : fade);
    if (part === 1) this.crossing(clock, fade);
    if (part === 2) this.gate(clock, fade);
    if (part === 3) this.tower(clock, fade);
    if (part === 4) this.plan(clock);
    c.restore();
    this.water.draw(clock);
  }

  // Bots that run at the walls. An empty moat lets them through.
  bots(clock, dt) {
    const { c, unit, part } = this, busy = part === 0 ? 0.07 : part === 4 ? (this.filled ? 0.16 : 9) : part === 1 ? 0.5 : 9;
    if (!this.quiet) {
      this.due = Math.min(this.due ?? 0, busy) - dt;
      if (this.due <= 0) (this.due = any(0.5, 1.5) * busy), busy < 9 && this.send();
    }
    this.sinking = this.sinking.filter((b) => clock - b.t < b.run + (b.through ? 0.9 : 1.4));
    for (const b of this.sinking) {
      const k = clamp((clock - b.t) / b.run), stop = b.through ? this.R * 0.3 : b.stop, r = mix(b.from, stop, b.through ? ease(k) : k), after = clamp((clock - b.t - b.run) / (b.through ? 0.8 : 1.3));
      const x = this.x + r * Math.cos(b.a), y = this.y + r * Math.sin(b.a);
      if (k >= 1 && !b.wet) {
        b.wet = true;
        if (!b.through) this.water.drop(x, y, clock, any(0.7, 1.1));
        if (part === 0 && b.through === !this.full) {
          // Everyone who asks within five seconds shares one answer.
          this.asked++;
          if (b.through || clock - this.builtAt > 5) this.built++, (this.builtAt = clock);
          this.tell({ asked: this.asked, built: this.built, full: this.full });
        }
      }
      c.save();
      c.translate(x, y + after * 4 * !b.through);
      c.rotate(b.spin * after * !b.through + (k < 1 ? Math.sin(clock * 26) * 0.14 : 0));
      token(c, 0, 0, unit, 0, 1 - (b.through ? 0 : 0.75 * ease(after)), 1 - after ** (b.through ? 3 : 1.5));
      c.restore();
    }
  }

  // Eight places in the middle of the island
  treasure(clock, alpha) {
    const { c, unit } = this, r = this.inner * 0.34;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * 2 * Math.PI - Math.PI / 2;
      c.globalAlpha = 0.55 * alpha;
      c.strokeStyle = LINE;
      c.lineWidth = 1;
      c.beginPath();
      c.arc(r * Math.cos(a), r * Math.sin(a), unit * 0.72, 0, 7);
      c.stroke();
    }
    c.globalAlpha = 1;
    if (this.part === 0 && this.fill < 0.35) for (let i = 0; i < Math.min(8, this.asked % 12); i++) { const a = (i / 8) * 2 * Math.PI - Math.PI / 2; token(c, r * Math.cos(a), r * Math.sin(a), unit * 1.05, 0, 1, 1, 1.3); }
  }

  ringSpot(i, n, clock) {
    const a = Math.PI / 2 + (i / n - 0.5) * 1.5, r = this.R + this.m + this.unit * (1.7 + 1.5 * (i % 3)) ;
    return [r * Math.cos(a) + Math.sin(clock * 0.9 + i) * 1.4, r * Math.sin(a) * 0.97 + Math.cos(clock * 1.2 + i * 2) * 1.4];
  }

  // The drawbridge. A few of those who wait are picked, and they cross together.
  crossing(clock, alpha) {
    const { c, unit } = this, n = 34, at = this.quiet ? 4.4 : (clock - (this.since ?? 0)) % 8, round = Math.floor((clock - (this.since ?? 0)) / 8);
    if (this.walk?.round !== round) this.walk = { round, who: scatter(n).sort((a, b) => Math.sin(a * 9.1 + round * 5) - Math.sin(b * 9.1 + round * 5)).slice(0, 8) };
    const open = clamp((at - 1.2) / 0.7) * (1 - clamp((at - 5.8) / 0.6)), y0 = this.R + this.m * 0.6, land = this.curtain;
    c.globalAlpha = alpha;
    bridge(c, 0, land - 1, 0, this.gap(), unit * 2.4, open);
    const gone = clamp((at - 7.2) / 0.6);
    for (let i = 0; i < n; i++) {
      const [x0, y] = this.ringSpot(i, n, clock), turn = this.walk.who.indexOf(i), kind = [6, 15, 27].includes(i) ? 0 : 1 + (i % 5);
      if (turn < 0) { token(c, x0, y, unit, kind, 1, alpha); continue; }
      const go = at - 1.8 - turn * 0.28, a = swing(go / 0.8), b = swing((go - 0.75) / 0.8), s = swing((go - 1.4) / 0.6), spot = (turn / 8) * 2 * Math.PI - Math.PI / 2, r = this.inner * 0.34;
      const x = mix(mix(x0, (turn % 2 ? 1 : -1) * unit * 0.5, a), r * Math.cos(spot), s), yy = mix(mix(mix(y, y0 + unit, a), land - unit, b), r * Math.sin(spot), s);
      const halo = clamp((at - 0.5) / 0.5) * (1 - clamp(go / 0.4));
      if (halo > 0) { c.globalAlpha = halo * alpha; c.strokeStyle = LINE; c.lineWidth = 1.4; c.beginPath(); c.arc(x, yy, unit * (kind ? 0.85 : 1.15), 0, 7); c.stroke(); }
      token(c, x, yy, unit, kind, 1 - gone, alpha * (1 - gone), mix(1.7, 1.3, s));
    }
  }

  gap() {
    return this.R * 0.75 * Math.cos(TURN * 0.34) + this.m;
  }

  // The gate. One account comes again and again until it has had its share.
  gate(clock, alpha) {
    const { c, unit } = this, at = this.quiet ? 6.4 : (clock - (this.since ?? 0)) % 9, land = this.curtain, out = this.gap() + unit * 1.8, each = 1.25, trip = Math.floor(at / each), done = Math.min(4, trip + (at % each > 0.62 ? 1 : 0)), shut = clamp((at - 4 * each) / 0.35) * (1 - clamp((at - 8.5) / 0.4));
    c.globalAlpha = alpha;
    bridge(c, 0, land - 1, 0, this.gap(), unit * 2.4, 1);
    const r = this.inner * 0.34;
    for (let i = 0; i < 4; i++) {
      const a = (i / 8) * 2 * Math.PI - Math.PI / 2, t = clamp((at - i * each - 0.62) / 0.3) * (1 - clamp((at - 8.5) / 0.4));
      token(c, r * Math.cos(a), r * Math.sin(a), unit, 4, pop(t) * (t > 0), alpha);
    }
    // The account outside, with marks for what it has used
    const k = at < 4 * each ? (at % each) / each : 0, y = k < 0.5 ? mix(out, land - unit, swing(k / 0.5)) : mix(land - unit, out, swing((k - 0.5) / 0.5));
    const knock = shut > 0 ? Math.max(0, Math.sin((at - 4 * each) * 5)) ** 8 * unit * 0.7 : 0;
    token(c, 0, y - knock, unit * 1.15, 4, 1, alpha);
    for (let i = 0; i < 4; i++) {
      const a = Math.PI * (0.5 + (i - 1.5) * 0.17);
      c.beginPath();
      c.arc(unit * 3.4 * Math.cos(a), out - unit * 0.6 + unit * 3.4 * Math.sin(a), unit * 0.3, 0, 7);
      c.strokeStyle = LINE;
      c.lineWidth = 1.2;
      c.fillStyle = i < done ? LINE : "#fff";
      c.globalAlpha = alpha;
      c.fill();
      c.stroke();
    }
    if (shut > 0) {
      c.strokeStyle = LINE;
      c.lineWidth = 2.4;
      for (let i = -2; i <= 2; i++) { c.beginPath(); c.moveTo(i * unit * 0.55, land - unit * 0.4); c.lineTo(i * unit * 0.55, land - unit * 0.4 + unit * 1.5 * ease(shut)); c.stroke(); }
      c.lineWidth = 3.4;
      c.beginPath(); c.moveTo(-unit * 1.5, land - unit * 0.4); c.lineTo(unit * 1.5, land - unit * 0.4); c.stroke();
    }
    c.globalAlpha = 1;
  }

  // The tower. Its light goes round, and whoever moves like clockwork stays lit.
  tower(clock, alpha) {
    const { c, unit } = this, beam = clock * 0.7, far = this.R + this.m + unit * 5.2, t = clock - (this.since ?? 0);
    const g = c.createConicGradient(beam - 0.5, 0, 0);
    g.addColorStop(0, "rgba(247,217,120,0)");
    g.addColorStop(0.5 / (2 * Math.PI), "rgba(247,217,120,.62)");
    g.addColorStop(0.505 / (2 * Math.PI), "rgba(247,217,120,0)");
    c.globalAlpha = alpha;
    c.fillStyle = g;
    c.beginPath();
    c.arc(0, 0, far, 0, 7);
    c.fill();
    c.fillStyle = "#fff"; c.strokeStyle = LINE; c.lineWidth = 1.4;
    for (const r of [unit * 1.7, unit * 1.1]) { c.beginPath(); c.arc(0, 0, r, 0, 7); c.fill(); c.stroke(); }

    for (const p of this.circle) {
      // People move when they feel like it. A bot moves every second, to the moment.
      const beat = p.kind === 0 ? (clock % 1) : ((clock * p.pace + p.hop + 0.4 * Math.sin(clock * 0.7 + p.hop)) % 3.4), hop = beat < 0.3 ? Math.sin((beat / 0.3) * Math.PI) * unit * 0.75 : 0;
      const r = this.R + this.m + unit * 2.4 - hop, x = r * Math.cos(p.a), y = r * Math.sin(p.a);
      const behind = ((((beam - p.a) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)), lit = p.kind === 0 && (t > 1 || this.quiet) ? (this.quiet ? 1 : clamp(1.6 - behind / 2.4)) : 0;
      if (lit > 0) {
        c.globalAlpha = alpha * lit;
        c.strokeStyle = "#000";
        c.lineWidth = 1.6;
        c.beginPath(); c.arc(x, y, unit * (1.35 + 0.12 * Math.sin(clock * 6)), 0, 7); c.stroke();
      }
      token(c, x, y, unit, p.kind, 1, alpha);
    }
    c.globalAlpha = 1;
  }

  // One industry, its places, and who got them
  plan(clock) {
    const { c, unit, run } = this, plan = PLANS[this.scene], R = this.inner * 0.93, came = this.quiet ? 1 : ease((clock - Math.max(this.changed ?? 0, this.since ?? 0)) / 0.7);
    c.save();
    c.globalAlpha = came * 0.8;
    c.scale(R, R);
    c.strokeStyle = LINE;
    c.lineWidth = 1 / R;
    c.lineJoin = "round";
    plan.draw(c);
    c.restore();
    bridge(c, 0, this.curtain - 1, 0, this.gap(), unit * 2.1, this.fill > 0.5 && Math.abs(this.turn - this.aim) < 0.02 ? clamp((clock - (run?.start ?? 0) + 0.5) / 0.6) : 0);
    if (!run) return;
    const n = run.taken.length, t = clock - run.start, span = this.filled ? 2.6 : 1.1;
    for (let i = 0; i < n; i++) {
      const [px, py, size] = plan.at[run.seats[i]] ?? [0, 0, 0.1], kind = run.taken[i], s = size * R;
      const k = this.quiet ? 1 : clamp((t - (i / n) * span) / (this.filled ? 0.95 : 0.45));
      if (k <= 0) continue;
      const a = (i * 2.399) % (2 * Math.PI), r = this.R + this.m + unit * 3;
      let x, y;
      if (this.filled) {
        // Everybody who was drawn comes over the bridge.
        const b = swing(k / 0.45), d = swing((k - 0.4) / 0.6), side = ((i * 7) % 5 - 2) * unit * 0.28;
        x = mix(mix(side * 5, side, b), px * R, d);
        y = mix(mix(this.gap() + unit * 4, this.curtain - unit, b), py * R, d);
      } else {
        x = mix(r * Math.cos(a), px * R, ease(k));
        y = mix(r * Math.sin(a), py * R, ease(k));
      }
      token(c, x, y, mix(unit, s, k), kind, 1, came, mix(1.7, 1.24, k));
    }
  }

  free() {
    this.stop?.();
    this.watch.disconnect();
    clearTimeout(this.later);
    this.water.free();
  }
}
export { PEOPLE, POINTS, TURN };
