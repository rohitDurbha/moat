import { BOT, BOT_MIDDLE, BOT_WIDTH } from "./bot.js";

// The two kinds of visitors. A bot is always a black robot and a person is always a soft round color,
// so the pictures can be read without a legend and without seeing color.
export const PEOPLE = ["#f9b4c9", "#f7d978", "#9fdcba", "#c7b8f5", "#fbc09a"];
export const INK = "#000000";
export const LINE = "#24536b";

const robot = new Path2D(BOT);

/** Draws one visitor. A robot needs more room than a circle to be read, and `wide` says how much wider it is. */
export function token(c, x, y, size, kind, scale = 1, alpha = 1, wide = 1.7) {
  if (scale <= 0 || alpha <= 0) return;
  const r = (size / 2) * scale;
  c.globalAlpha = alpha;
  c.fillStyle = kind === 0 ? INK : PEOPLE[kind - 1];
  if (kind === 0) {
    const k = (2 * r * wide) / BOT_WIDTH;
    c.save();
    c.translate(x, y);
    c.scale(k, k);
    c.translate(-BOT_MIDDLE[0], -BOT_MIDDLE[1]);
    c.fill(robot);
    c.restore();
  } else {
    c.beginPath();
    c.arc(x, y, r, 0, 7);
    c.fill();
  }
  c.globalAlpha = 1;
}

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const mix = (a, b, t) => a + (b - a) * t;
export const ease = (t) => 1 - (1 - clamp(t)) ** 3;
export const swing = (t) => ((t = clamp(t)), t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
export const pop = (t) => ((t = clamp(t)), 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2);
export const any = (a, b) => a + (b - a) * Math.random();

/** A bridge between two points that comes down from both ends and meets in the middle. */
export function bridge(c, x0, y0, x1, y1, width, open) {
  if (open <= 0.01) return;
  const len = Math.hypot(x1 - x0, y1 - y0), half = (len / 2) * ease(open);
  c.save();
  c.translate(x0, y0);
  c.rotate(Math.atan2(y1 - y0, x1 - x0));
  for (const [from, to] of [[0, half], [len - half, len]]) {
    c.fillStyle = "rgba(20,60,80,.16)";
    c.fillRect(from + 3, -width / 2 + 5, to - from, width);
    c.fillStyle = "#fff";
    c.strokeStyle = LINE;
    c.lineWidth = 1.2;
    c.fillRect(from, -width / 2, to - from, width);
    c.strokeRect(from, -width / 2, to - from, width);
    c.lineWidth = 0.6;
    c.beginPath();
    for (let x = from + 7; x < to - 2; x += 7) c.moveTo(x, -width / 2), c.lineTo(x, width / 2);
    c.stroke();
  }
  c.restore();
}

/** Keeps a canvas sharp and the same size as its box. */
export function fit(canvas, w, h) {
  const k = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(w * k);
  canvas.height = Math.round(h * k);
  const c = canvas.getContext("2d");
  c.setTransform(k, 0, 0, k, 0, 0);
  return c;
}

/** Runs draw(seconds, delta) while the element is on screen and the tab is open. */
export function loop(element, draw) {
  let on = false, frame = 0, last = 0, clock = 0;
  const step = (now) => {
    const delta = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    clock += delta;
    draw(clock, delta);
    frame = requestAnimationFrame(step);
  };
  const set = (next) => {
    if (next === on) return;
    on = next;
    cancelAnimationFrame(frame);
    if (on) (last = performance.now()), (frame = requestAnimationFrame(step));
  };
  let seen = false;
  const look = new IntersectionObserver(([e]) => set((seen = e.isIntersecting) && !document.hidden), { rootMargin: "80px" });
  const tab = () => set(seen && !document.hidden);
  look.observe(element);
  document.addEventListener("visibilitychange", tab);
  return () => (set(false), look.disconnect(), document.removeEventListener("visibilitychange", tab));
}

export const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
