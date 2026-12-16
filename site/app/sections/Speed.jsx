import { useMemo, useState } from "react";
import { motion } from "motion/react";
import RACE from "../../data/race.json";
import { NumberTicker } from "../kit/number-ticker.jsx";
import { RulerSlider } from "../kit/ruler-slider.tsx";

const W = 1200, H = 444, curve = RACE.curve, last = curve.length - 1;
const x = (i) => 18 + (i / last) * (W - 36), y = (v) => H - 36 - v * (H - 80);
const often = (s) => (s >= 60 ? "every minute" : s >= 1 ? `every ${s} seconds`.replace("every 1 seconds", "every second") : `${Math.round(1 / s)} times a second`);

/** A smooth line through the measured points that never rises above or falls below them. */
function through(points) {
  let d = `M0 ${points[0][1]}H${points[0][0]}`;
  for (let i = 1; i < points.length; i++) { const [a, b] = points[i - 1], [c, e] = points[i], m = (a + c) / 2; d += `C${m} ${b} ${m} ${e} ${c} ${e}`; }
  return d + `H${W}`;
}
const level = curve.reduce((s, c) => s + c.moat, 0) / curve.length;
const wave = (lift) => { let d = `M-240 ${y(level)}`; for (let i = 0; i < 13; i++) d += `q30 ${-lift} 60 0t60 0`; return d + `V${H}H-240Z`; };

export function Speed() {
  const [i, setI] = useState(8), c = curve[i], rock = useMemo(() => through(curve.map((c, i) => [x(i), y(c.bare)])), []);
  return (
    <section className="speed" aria-labelledby="speed">
      <h2 id="speed">A bot that checks 100 times faster gets no better odds</h2>
      <div className="race">
        <figure>
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Without Moat the chance that a bot gets a seat rises from ${Math.round(curve[0].bare * 100)} to ${Math.round(curve[last].bare * 100)} percent as it checks more often. With Moat it stays near ${Math.round(level * 100)} percent.`}>
            <defs><pattern id="hatch" width="9" height="9" patternTransform="rotate(38)" patternUnits="userSpaceOnUse"><path d="M0 0V9" stroke="#24536b" strokeWidth=".8" opacity=".45" /></pattern></defs>
            <path d={`${rock}V${H}H0Z`} fill="#fff" /><path d={`${rock}V${H}H0Z`} fill="url(#hatch)" /><path d={rock} fill="none" stroke="#000" strokeWidth="2.4" />
            <g className="sea"><path d={wave(5)} fill="var(--deep)" opacity=".75" /><path d={wave(-6)} fill="var(--shallow)" opacity=".8" /></g>
            <text x={W - 46} y={H - 11} textAnchor="end">With Moat</text><text x={W - 46} y={y(1) - 16} textAnchor="end">Without Moat</text>
            <motion.g initial={false} animate={{ x: x(i), y: y(c.bare) - 15 }} transition={{ type: "spring", stiffness: 190, damping: 24 }}><rect x="-13" y="-13" width="26" height="26" rx="4" /></motion.g>
            <motion.g initial={false} animate={{ x: x(i) }} transition={{ type: "spring", stiffness: 190, damping: 24 }}><circle className="ripple" cy={y(level)} r="10" /><rect x="-10" y={y(level) - 5} width="20" height="20" rx="3" opacity=".85" /></motion.g>
          </svg>
        </figure>
        <div className="race-side">
          <dl>
            <div><dt>chance that the bot gets a seat without Moat</dt><dd><NumberTicker value={c.bare * 100} suffix="%" /></dd></div>
            <div><dt>chance that it gets a seat with Moat</dt><dd><NumberTicker value={c.moat * 100} suffix="%" /></dd></div>
          </dl>
          <RulerSlider label="The bot checks the page" min={0} max={last} step={1} majorEvery={20} spacing={34} value={i} onValueChange={setI} format={(v) => often(curve[v]?.check ?? 1)} />
          <p className="small">In this simulation of the real Moat code, one bot and {RACE.people} people want the same {RACE.places} seats. Each point comes from {RACE.runs} runs.</p>
        </div>
      </div>
    </section>
  );
}
