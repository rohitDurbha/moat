import { Reveal } from "../kit/Reveal.jsx";

const SPOTS = [
  ["A thousand real accounts", "still hold a thousand tickets in the draw, so Moat works best where an account costs something."],
  ["A bot as patient as a person", "is rarely recognized. It waits for the bridge with everybody else, and that is the point."],
  ["A crawler that opens every page once", "gains nothing from shared answers, and neither does your server."],
  ["A flood of traffic", "needs a network shield as well, because Moat only sees what reaches your door."],
];

export const Shallow = () => (
  <section className="shallow">
    <Reveal><h2>Where the water is shallow</h2></Reveal>
    <ul>{SPOTS.map(([a, b]) => <Reveal as="li" key={a}><strong>{a}</strong><span>{b}</span></Reveal>)}</ul>
  </section>
);
