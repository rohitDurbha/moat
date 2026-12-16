import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Archive, BriefcaseBusiness, CalendarCheck2, Clapperboard, Footprints, GraduationCap, Plane, RotateCw, UtensilsCrossed, Volleyball } from "lucide-react";
import { Fortress, ORDER, TURN } from "../moat/fortress.js";
import { SCENES } from "../../lib/simulate.js";
import RUNS from "../../data/runs.json";
import { LiquidToggle } from "../kit/liquid-toggle.jsx";
import { NumberTicker } from "../kit/number-ticker.jsx";
import { TextMorph } from "../kit/text-morph.tsx";
import { Reveal } from "../kit/Reveal.jsx";

const PARTS = [
  ["The water", "Everyone who asks within the same few seconds receives the same answer, so asking faster gets a bot no closer."],
  ["The drawbridge", "When many people want one thing, the bridge comes down once and a sealed draw decides who may cross."],
  ["The gate", "Each account may hold, send or try only so much before the gate closes on it for a while."],
  ["The tower", "A small model watches for visits that move like clockwork, and it never turns anyone away by itself."],
];
const ICONS = { cinema: Clapperboard, drops: Footprints, courts: Volleyball, restaurants: UtensilsCrossed, travel: Plane, appointments: CalendarCheck2, classes: GraduationCap, jobs: BriefcaseBusiness, archive: Archive };

export function Story() {
  const room = useRef(null), stage = useRef(null), below = useRef(null), above = useRef(null), wheel = useRef(null), fort = useRef(null), worker = useRef(null), wanted = useRef(0);
  const [part, setPart] = useState(0), [facts, setFacts] = useState({ asked: 0, built: 0 });
  const [scene, setScene] = useState("cinema"), [filled, setFilled] = useState(true), [runs, setRuns] = useState(RUNS), [busy, setBusy] = useState(false);
  const s = SCENES[scene], run = runs[scene][filled ? "moat" : "bare"], people = useMemo(() => run.taken.filter(Boolean).length, [run]);

  useEffect(() => {
    const f = (fort.current = new Fortress(stage.current, below.current, above.current, setFacts));
    f.wheel = wheel.current;
    const read = () => {
      const r = room.current.getBoundingClientRect(), step = innerHeight * 0.95, at = Math.max(0, -r.top / step), p = Math.min(4, Math.floor(at));
      f.go(p, p === 4 ? 1 : at - p);
      setPart(p);
    };
    read();
    addEventListener("scroll", read, { passive: true });
    addEventListener("resize", read);
    return () => (removeEventListener("scroll", read), removeEventListener("resize", read), f.free(), worker.current?.terminate());
  }, []);

  useEffect(() => { if (part === 4) fort.current.show(scene, runs[scene], filled); }, [part === 4, scene, filled, runs]);

  const jump = (p) => scrollTo({ top: room.current.offsetTop + innerHeight * 0.95 * p + innerHeight * (p === 0 ? 0.02 : 0.12), behavior: "smooth" });
  const choose = (key) => (setScene(key), part < 4 && jump(4));
  const keys = (e) => {
    const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!d) return;
    e.preventDefault();
    const next = ORDER[(ORDER.indexOf(scene) + d + 9) % 9];
    setScene(next);
    wheel.current.querySelector(`[data-scene=${next}]`).focus();
  };
  const again = () => {
    worker.current ??= new Worker(new URL("../../lib/worker.js", import.meta.url), { type: "module" });
    worker.current.onmessage = ({ data }) => data.id === wanted.current && (setBusy(false), setRuns((r) => ({ ...r, [data.scene]: data.run })));
    setBusy(true);
    worker.current.postMessage({ id: ++wanted.current, scene, seed: 1 + Math.floor(Math.random() * 1e6) });
  };
  const touch = (press) => (e) => {
    const r = stage.current.getBoundingClientRect();
    fort.current?.touch(e.clientX - r.left, e.clientY - r.top, press);
  };
  const guarding = part === 4;

  return (
    <section className="story" ref={room} id="holds" aria-label="How Moat works">
      <div className="pin">
        <div className="stage" ref={stage} onPointerMove={touch(false)} onPointerDown={touch(true)}>
          <canvas ref={below} aria-hidden="true" /><canvas ref={above} aria-hidden="true" />
          <div className="wheel" ref={wheel} data-on={guarding} role="radiogroup" aria-label="What are you guarding?" onKeyDown={keys} inert={!guarding}>
            {ORDER.map((key, i) => {
              const Icon = ICONS[key];
              return (
                <button key={key} data-scene={key} role="radio" aria-checked={scene === key} aria-label={SCENES[key].name} tabIndex={scene === key ? 0 : -1} style={{ "--a": `${(i * TURN * 180) / Math.PI}deg` }} onClick={() => setScene(key)}>
                  <span><Icon strokeWidth={1.6} /><em>{SCENES[key].name}</em></span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="say">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={guarding ? "guard" : part} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
              {guarding ? (
                <Enter className="guarding">
                  <p className="ask">What are you guarding?</p>
                  <h2><TextMorph>{s.name}</TextMorph></h2>
                  <p className="tale">{s.story}</p>
                </Enter>
              ) : (
                <Enter><h2 className="huge">{PARTS[part][0]}</h2><p>{PARTS[part][1]}</p></Enter>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        <div className="facts">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={guarding ? "guard" : part} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
              {part === 0 && <Pair a={<NumberTicker value={facts.asked} />} at="requests ran at the wall" b={<NumberTicker value={facts.built} />} bt="answers had to be built" />}
              {part === 1 && <Pair a="34" at="people and bots waiting" b="8" bt="may cross, whoever came first" />}
              {part === 2 && <Pair a="1" at="account, as fast as it likes" b="4" bt="turns before the gate closes" />}
              {part === 3 && <Pair a="1.4%" at="of ordinary visits looked wrong in its worst test" b="0" bt="people turned away by the model alone" />}
              {guarding && <Pair a={<><NumberTicker value={people} /><small> of {s.places}</small></>} at={`${s.unit} went to people`} b={<NumberTicker value={run.reached} />} bt={`of ${run.requests.toLocaleString("en-US")} requests reached the site`} />}
            </motion.div>
          </AnimatePresence>
        </div>

        <motion.div className="valve" animate={{ opacity: guarding ? 1 : 0, y: guarding ? 0 : 16 }} inert={!guarding} id="guards-controls">
          <button className={filled ? "" : "is"} onClick={() => setFilled(false)}>Without Moat</button>
          <LiquidToggle on={filled} onChange={setFilled} label="Fill the moat" />
          <button className={filled ? "is" : ""} onClick={() => setFilled(true)}>With Moat</button>
          <button className="again" onClick={again} disabled={busy}><RotateCw size="1.1em" className={busy ? "turning" : ""} />New crowd</button>
        </motion.div>

        <ol className="steps">{[...PARTS.map(([t]) => t), "What it guards"].map((t, i) => <li key={t}><button aria-current={part === i ? "step" : undefined} onClick={() => jump(i)}><i />{t}</button></li>)}</ol>
      </div>
      <span id="guards" className="anchor" />
    </section>
  );
}

function Enter({ children, className }) {
  const [show, setShow] = useState(false);
  useEffect(() => { const f = requestAnimationFrame(() => requestAnimationFrame(() => setShow(true))); return () => cancelAnimationFrame(f); }, []);
  return <Reveal show={show} className={className}>{children}</Reveal>;
}

const Pair = ({ a, at, b, bt }) => <dl><div><dt>{at}</dt><dd>{a}</dd></div><div><dt>{bt}</dt><dd>{b}</dd></div></dl>;
