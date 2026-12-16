// What stands in the middle of the fort. Every industry has its own plan, drawn from above,
// and the places in it are where people and bots end up. Units are parts of the inner radius.

const row = (n, y, gap, size) => Array.from({ length: n }, (_, i) => [(i - (n - 1) / 2) * gap, y, size]);
const arc = (n, r, spread, cy, size) => Array.from({ length: n }, (_, i) => { const a = Math.PI / 2 + (i / (n - 1) - 0.5) * spread; return [r * Math.cos(a), cy + r * Math.sin(a), size]; });
const box = (c, x, y, w, h, r = 0.02) => (c.beginPath(), c.roundRect(x, y, w, h, r), c.stroke());
const line = (c, ...p) => { c.beginPath(); p.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke(); };
const ring = (c, x, y, r) => (c.beginPath(), c.arc(x, y, r, 0, 7), c.stroke());

export const PLANS = {
  cinema: {
    at: [9, 10, 11, 12, 12, 10].flatMap((n, i) => arc(n, 0.95 + i * 0.2, ((n - 1) * 0.152) / (0.95 + i * 0.2), -1.2, 0.122)),
    draw(c) {
      c.lineWidth *= 2.4;
      c.beginPath(); c.arc(0, -1.62, 1.02, Math.PI / 2 - 0.56, Math.PI / 2 + 0.56); c.stroke();
    },
  },
  courts: {
    at: [-0.42, 0.42].flatMap((y) => [-0.6, 0, 0.6].flatMap((x) => [-0.21, -0.07, 0.07, 0.21].flatMap((dy) => [[x - 0.12, y + dy, 0.115], [x + 0.12, y + dy, 0.115]]))),
    draw(c) {
      for (const y of [-0.42, 0.42]) for (const x of [-0.6, 0, 0.6]) {
        box(c, x - 0.25, y - 0.35, 0.5, 0.7, 0.01);
        line(c, [x - 0.19, y - 0.35], [x - 0.19, y + 0.35]); line(c, [x + 0.19, y - 0.35], [x + 0.19, y + 0.35]);
        line(c, [x - 0.28, y], [x + 0.28, y]);
      }
    },
  },
  appointments: {
    at: Array.from({ length: 6 }, (_, j) => row(8, -0.34 + j * 0.2, 0.19, 0.125)).flat(),
    draw(c) {
      box(c, -0.82, -0.78, 1.64, 1.6, 0.06); line(c, [-0.82, -0.5], [0.82, -0.5]);
      for (const x of [-0.5, 0, 0.5]) box(c, x - 0.025, -0.88, 0.05, 0.2, 0.025);
      c.globalAlpha *= 0.4;
      for (let i = 1; i < 8; i++) line(c, [-0.76 + i * 0.19, -0.44], [-0.76 + i * 0.19, 0.76]);
      for (let j = 1; j < 6; j++) line(c, [-0.76, -0.44 + j * 0.2], [0.76, -0.44 + j * 0.2]);
    },
  },
  restaurants: {
    at: [[-0.62, -0.5], [0, -0.66], [0.62, -0.5], [-0.82, 0.02], [-0.28, -0.1], [0.28, -0.1], [0.82, 0.02], [-0.52, 0.54], [0.02, 0.48], [0.56, 0.54]].flatMap(([x, y]) => [0, 1, 2, 3].map((i) => [x + 0.175 * Math.cos((i + 0.5) * Math.PI / 2), y + 0.175 * Math.sin((i + 0.5) * Math.PI / 2), 0.125])),
    draw(c) {
      for (const [x, y] of [[-0.62, -0.5], [0, -0.66], [0.62, -0.5], [-0.82, 0.02], [-0.28, -0.1], [0.28, -0.1], [0.82, 0.02], [-0.52, 0.54], [0.02, 0.48], [0.56, 0.54]]) ring(c, x, y, 0.12), ring(c, x, y, 0.055);
    },
  },
  drops: {
    at: Array.from({ length: 8 }, (_, j) => row(8, -0.7 + j * 0.2, 0.205, 0.12)).flat(),
    draw(c) {
      for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) { const x = (i - 3.5) * 0.205, y = -0.7 + j * 0.2; box(c, x - 0.092, y - 0.08, 0.184, 0.16, 0.008); line(c, [x - 0.092, y - 0.045], [x + 0.092, y - 0.045]); }
    },
  },
  jobs: {
    at: Array.from({ length: 8 }, (_, j) => row(8, -0.74 + j * 0.212, 0.2, 0.11)).flat(),
    draw(c) {
      for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) { const x = (i - 3.5) * 0.2, y = -0.74 + j * 0.212; line(c, [x + 0.03, y - 0.096], [x - 0.075, y - 0.096], [x - 0.075, y + 0.096], [x + 0.075, y + 0.096], [x + 0.075, y - 0.05], [x + 0.03, y - 0.096], [x + 0.03, y - 0.05], [x + 0.075, y - 0.05]); }
    },
  },
  travel: {
    at: Array.from({ length: 15 }, (_, j) => [-0.25, -0.12, 0.12, 0.25].map((x) => [x, -0.62 + j * 0.109, 0.094])).flat(),
    draw(c) {
      c.beginPath(); c.moveTo(-0.34, 0.98); c.lineTo(-0.34, -0.6); c.bezierCurveTo(-0.34, -0.88, -0.14, -1.02, 0, -1.04); c.bezierCurveTo(0.14, -1.02, 0.34, -0.88, 0.34, -0.6); c.lineTo(0.34, 0.98); c.stroke();
      line(c, [-0.34, -0.16], [-1.0, 0.26], [-1.0, 0.4], [-0.34, 0.24]); line(c, [0.34, -0.16], [1.0, 0.26], [1.0, 0.4], [0.34, 0.24]);
      line(c, [-0.18, -0.82], [0.18, -0.82]);
    },
  },
  classes: {
    at: Array.from({ length: 5 }, (_, j) => row(9, -0.3 + j * 0.24, 0.19, 0.115)).flat(),
    draw(c) {
      box(c, -0.5, -0.84, 1.0, 0.06, 0.01); box(c, -0.16, -0.68, 0.32, 0.14, 0.02);
      for (let j = 0; j < 5; j++) for (const x of [-0.57, 0, 0.57]) line(c, [x - 0.26, -0.385 + j * 0.24], [x + 0.26, -0.385 + j * 0.24]);
    },
  },
  archive: {
    at: Array.from({ length: 4 }, (_, j) => row(16, -0.57 + j * 0.4, 0.103, 0.082)).flat(),
    draw(c) {
      box(c, -0.88, -0.8, 1.76, 1.6, 0.02);
      for (let j = 0; j < 4; j++) {
        line(c, [-0.88, -0.4 + j * 0.4], [0.88, -0.4 + j * 0.4]);
        for (let i = 0; i < 16; i++) { const h = 0.27 + 0.06 * Math.abs(Math.sin(i * 2.7 + j * 1.9)); box(c, (i - 7.5) * 0.103 - 0.046, -0.4 + j * 0.4 - h, 0.092, h, 0.006); }
      }
    },
  },
};

/** Orders places so that neighbours do not fill one after another. */
export const scatter = (n) => Array.from({ length: n }, (_, i) => i).sort((a, b) => ((a * 37 + 11) % 101) - ((b * 37 + 11) % 101) || a - b);
