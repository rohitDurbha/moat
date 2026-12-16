// Geometry. A fort is a polygon, its moat is everything within a fixed distance of the walls,
// and both are stored as a grid of distances that the water shader reads.

/** A star fort with `points` bastions, drawn the way military engineers drew them around 1600. */
export function starFort(points, radius, { depth = 0.7, flank = 0.16, turn = -Math.PI / 2 } = {}) {
  const out = [], step = (2 * Math.PI) / points, at = (r, a) => [r * radius * Math.cos(a), r * radius * Math.sin(a)];
  for (let i = 0; i < points; i++) {
    const a = turn + i * step, neck = step * flank, shoulder = step * (flank + 0.085);
    out.push(at(depth, a - neck), at(depth + (1 - depth) * 0.36, a - shoulder), at(1, a), at(depth + (1 - depth) * 0.36, a + shoulder), at(depth, a + neck));
  }
  return out;
}

/** A long fort that follows the edges of a rectangle, with a bastion on every corner and more along wide sides. */
export function wallFort(x0, y0, x1, y1, size, sides = [1, 0, 1, 0]) {
  const b = size, f = size * 0.36, out = [];
  // Walks clockwise along the top, the right, the bottom and the left.
  const corners = [[x0, y0, 1, 0, 0, -1], [x1, y0, 0, 1, 1, 0], [x1, y1, -1, 0, 0, 1], [x0, y1, 0, -1, -1, 0]];
  const ends = [x1 - x0, y1 - y0, x1 - x0, y1 - y0];
  corners.forEach(([x, y, dx, dy, nx, ny], i) => {
    const p = (along, away) => [x + dx * along + nx * away, y + dy * along + ny * away];
    const L = ends[i];
    out.push(p(-f, f), p(b * 0.78, f), p(b, 0)); // out of this corner's bastion
    for (let k = 1; k <= sides[i]; k++) {
      const m = (L * k) / (sides[i] + 1);
      out.push(p(m - b * 0.62, 0), p(m - b * 0.5, f * 0.8), p(m, f * 1.45), p(m + b * 0.5, f * 0.8), p(m + b * 0.62, 0));
    }
    out.push(p(L - b, 0), p(L - b * 0.78, f)); // into the next corner's bastion
  });
  return out;
}

/** Signed distance from a point to a polygon. Negative inside. */
export function distance(poly, x, y) {
  let best = Infinity, inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[j], ex = bx - ax, ey = by - ay, wx = x - ax, wy = y - ay;
    const t = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey))), dx = wx - ex * t, dy = wy - ey * t;
    best = Math.min(best, dx * dx + dy * dy);
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return (inside ? -1 : 1) * Math.sqrt(best);
}

/** The distances on a grid over a width by height picture, ready to be used as a texture. */
export function grid(poly, width, height, shift = [0, 0], cells = 420) {
  const size = Math.max(width, height) / cells, w = Math.ceil(width / size) + 1, h = Math.ceil(height / size) + 1, data = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) data[j * w + i] = distance(poly, i * size - shift[0], j * size - shift[1]);
  return { data, w, h, size };
}

/** Evenly spaced points along the walls with the direction that faces the water. */
export function along(poly, gap) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length], len = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.round(len / gap));
    for (let k = 0; k < n; k++) out.push({ x: ax + ((bx - ax) * (k + 0.5)) / n, y: ay + ((by - ay) * (k + 0.5)) / n, nx: (by - ay) / len, ny: -(bx - ax) / len });
  }
  return out;
}
