import { useEffect, useRef, useState } from "react";
import { animate } from "motion/react";
import { Hero } from "../moat/hero.js";
import { still } from "../moat/tokens.js";
import { Star } from "../kit/Star.jsx";
import { Bot } from "../kit/Bot.jsx";
import { REPO } from "./Bar.jsx";

export function Opening() {
  const box = useRef(null), below = useRef(null), above = useRef(null), scene = useRef(null), bend = useRef(null), [calm, setCalm] = useState(still());

  useEffect(() => {
    const s = (scene.current = new Hero(box.current, below.current, above.current));
    return () => s.free();
  }, []);

  // The headline arrives like a reflection on moving water and then settles.
  useEffect(() => {
    if (calm) return;
    const run = animate(70, 0, { duration: 1.9, ease: [0.16, 1, 0.3, 1], onUpdate: (v) => bend.current?.setAttribute("scale", v), onComplete: () => setCalm(true) });
    return () => run.stop();
  }, []);

  const touch = (press) => (e) => {
    if (e.target.closest("a, button")) return;
    const r = box.current.getBoundingClientRect();
    scene.current?.touch(e.clientX - r.left, e.clientY - r.top, press);
  };
  return (
    <section className="opening" id="top" ref={box} onPointerMove={touch(false)} onPointerDown={touch(true)}>
      <canvas ref={below} aria-hidden="true" /><canvas ref={above} role="img" aria-label="Your site drawn as a fort with a moat around it. Bots are small black robots that run into the water and sink. Eight people at a time cross the bridge to their seats." />
      <svg width="0" height="0" aria-hidden="true"><filter id="water" x="-5%" y="-20%" width="110%" height="140%"><feTurbulence type="fractalNoise" baseFrequency="0.006 0.045" numOctaves="2" seed="4" /><feDisplacementMap ref={bend} in="SourceGraphic" scale="70" xChannelSelector="R" yChannelSelector="G" /></filter></svg>
      <a className="name corner" href="#top"><Star size={40} />Moat</a>
      <a className="corner right" href={REPO}>GitHub</a>
      <div className="island">
        <h1 className={calm ? "" : "reflected"}>A moat that stops bots <br />from taking over your site</h1>
        <div className="opening-foot">
          <p>Moat sits in front of your website, so bots that refresh it all day see nothing new and popular spots are given out by a random draw.</p>
          <a className="button" href="#raise">Add Moat to your site</a>
        </div>
      </div>
      <p className="hint"><Bot />Bots <i className="round" />People{!still() && <span>{matchMedia("(hover: hover)").matches ? "Click" : "Tap"} anywhere to add a bot</span>}</p>
    </section>
  );
}
