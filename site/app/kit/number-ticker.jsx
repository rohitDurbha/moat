// A number that counts to its value. Adapted from "Number ticker" by Magic UI (MIT, see LICENSE-magicui).
// Changed here so that it follows every new value and not only the first one.
import { useEffect, useRef } from "react";
import { useMotionValue, useSpring } from "motion/react";
import { still } from "../moat/tokens.js";

export function NumberTicker({ value, decimals = 0, suffix = "", ...rest }) {
  const ref = useRef(null), target = useMotionValue(value), spring = useSpring(target, { damping: 34, stiffness: 120 });
  const write = (v) => ref.current && (ref.current.textContent = v.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) + suffix);
  useEffect(() => { if (still()) write(value); else target.set(value); }, [value, target]);
  useEffect(() => spring.on("change", (v) => write(Math.abs(v - target.get()) < 0.5 / 10 ** decimals ? target.get() : v)));
  return <span ref={ref} className="number" {...rest}>{value.toLocaleString("en-US", { maximumFractionDigits: decimals }) + suffix}</span>;
}
