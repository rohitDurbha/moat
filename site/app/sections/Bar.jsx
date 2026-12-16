import { useEffect, useState } from "react";
import { motion, useScroll, useSpring } from "motion/react";
import { Star } from "../kit/Star.jsx";

export const REPO = "https://github.com/rohitDurbha/moat";
export const LINKS = [["How it works", "#holds"], ["Kinds of sites", "#guards"], ["Check your log", "#tower"], ["Add Moat", "#raise"]];

/** Comes back when the visitor scrolls up, and the line of water under it shows how far down the page is. */
export function Bar() {
  const [on, setOn] = useState(false), { scrollY, scrollYProgress } = useScroll(), level = useSpring(scrollYProgress, { stiffness: 140, damping: 30 });
  useEffect(() => scrollY.on("change", (y) => {
    const before = scrollY.getPrevious() ?? 0;
    if (y < innerHeight * 0.9) setOn(false);
    else if (Math.abs(y - before) > 2) setOn(y < before);
  }), [scrollY]);
  return (
    <header className="bar" data-on={on} inert={!on}>
      <a className="name" href="#top"><Star />Moat</a>
      <nav>{LINKS.map(([t, to]) => <a key={to} href={to}>{t}</a>)}<a href={REPO}>GitHub</a></nav>
      <motion.i className="bar-water" style={{ scaleX: level }} />
    </header>
  );
}
