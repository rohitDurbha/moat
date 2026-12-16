import { useEffect, useRef } from "react";
import { grid } from "../moat/field.js";
import { Water } from "../moat/water.js";
import { loop, still } from "../moat/tokens.js";
import { REPO } from "./Bar.jsx";

/** The page ends in open water, with a shore at the top. */
export function Ending() {
  const box = useRef(null), canvas = useRef(null), scene = useRef({});
  useEffect(() => {
    const water = new Water(canvas.current), s = scene.current;
    s.water = water;
    s.clock = 3;
    const size = () => {
      const { width: w, height: h } = box.current.getBoundingClientRect();
      if (w === s.w && h === s.h) return;
      Object.assign(s, { w, h });
      const n = Math.max(3, Math.round(w / 420)), step = w / n, shore = [[-400, -400], [w + 400, -400], [w + 400, 36]];
      for (let i = n; i > 0; i--) { const x = i * step; shore.push([x - step * 0.28, 36], [x - step * 0.36, 62], [x - step * 0.5, 84], [x - step * 0.64, 62], [x - step * 0.72, 36]); }
      shore.push([-400, 36]);
      water.shape(grid(shore, w, h, [0, 0], 360), h * 1.6, w, h);
      if (still()) water.draw(3);
    };
    size();
    const watch = new ResizeObserver(size);
    watch.observe(box.current);
    const stop = still() ? null : loop(box.current, (t) => water.draw((s.clock = t + 3)));
    return () => (stop?.(), watch.disconnect(), water.free());
  }, []);
  const touch = (strength, every) => (e) => {
    const s = scene.current, r = box.current.getBoundingClientRect();
    if (still() || s.clock - (s.waved ?? 0) < every) return;
    s.waved = s.clock;
    s.water.drop(e.clientX - r.left, e.clientY - r.top, s.clock, strength);
  };
  return (
    <footer className="ending" ref={box} onPointerMove={touch(0.5, 0.09)} onPointerDown={touch(1.2, 0)}>
      <canvas ref={canvas} aria-hidden="true" />
      <strong className="wordmark">Moat<i aria-hidden="true">Moat</i></strong>
      <div className="colophon">
        <p>Free and open source under Apache 2.0, built by <a href="https://github.com/rohitDurbha">Rohit Durbha</a>.</p>
        <p>The fort is based on Palmanova, an Italian town built in the shape of a star in 1593. Some buttons and controls come from <a href="https://uiarc.dev">Arc</a>, <a href="https://magicui.design">Magic UI</a>, <a href="https://bencho.dev">Bencho</a> and <a href="https://transitions.dev">transitions.dev</a>.</p>
        <p><a href={REPO}>GitHub</a><a href={`${REPO}/blob/main/docs/alternatives.md`}>Moat compared with other tools</a><a href={`${REPO}/blob/main/docs/evaluation.md`}>Test results</a></p>
      </div>
    </footer>
  );
}
