// A switch whose drop stretches as it crosses. Adapted from "Liquid toggle" by Bencho (MIT, see LICENSE-bencho).
// Changed here so that the page decides its state.
import { useEffect, useRef, useState } from "react";
import { animate, motion, useMotionValue, useSpring, useTransform, useVelocity } from "motion/react";

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const TRACK = 104, THUMB = 40, PAD = 6, SHUT = PAD, OPEN = TRACK - THUMB - PAD, SOFT = { stiffness: 380, damping: 34, mass: 0.6 };

export function LiquidToggle({ on, onChange, label }) {
  const [held, setHeld] = useState(false), [hot, setHot] = useState(false);
  const rail = useRef(null), grip = useRef(null);
  const x = useMotionValue(on ? OPEN : SHUT), eased = useSpring(useVelocity(x), SOFT), swell = useSpring(hot ? 1.05 : 1, SOFT);
  const longer = (v) => 1 + Math.min(0.4, Math.abs(v) / 600) * 0.5;
  const scaleX = useTransform([eased, swell], ([v, s]) => longer(v) * s), scaleY = useTransform([eased, swell], ([v, s]) => s / longer(v));
  const level = useTransform(x, [SHUT, OPEN], ["0%", "100%"]);

  useEffect(() => {
    if (held) return;
    const run = animate(x, on ? OPEN : SHUT, { type: "spring", stiffness: 170, damping: 21.5, mass: 0.9 });
    return () => run.stop();
  }, [on, held, x]);

  const local = (clientX) => clientX - rail.current.getBoundingClientRect().left;
  return (
    <button
      ref={rail} className="liquid" role="switch" aria-checked={on} aria-label={label} data-on={on}
      onPointerDown={(e) => { grip.current = { id: e.pointerId, grab: null, moved: false }; setHeld(true); try { rail.current.setPointerCapture(e.pointerId); } catch {} }}
      onPointerMove={(e) => {
        const g = grip.current;
        if (!g || g.id !== e.pointerId) return;
        g.grab ??= local(e.clientX) - x.get();
        const next = clamp(local(e.clientX) - g.grab, SHUT, OPEN);
        if (Math.abs(next - x.get()) > 0.4) g.moved = true;
        x.set(next);
        if (next > (SHUT + OPEN) / 2 !== on) onChange(!on);
      }}
      onPointerUp={() => { if (!grip.current) return; if (!grip.current.moved) onChange(!on); grip.current = null; setHeld(false); }}
      onPointerCancel={() => { grip.current = null; setHeld(false); }}
      onPointerEnter={() => setHot(true)} onPointerLeave={() => setHot(false)}
      onKeyDown={(e) => { if (e.key === " " || e.key === "Enter") e.preventDefault(), onChange(!on); }}
    >
      <motion.span className="liquid-water" style={{ width: level }} />
      <motion.span className="liquid-drop" style={{ x, scaleX, scaleY }} />
    </button>
  );
}
