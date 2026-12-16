import { Reveal } from "../kit/Reveal.jsx";

const SPOTS = [
  ["A person with a thousand real accounts", "They get a thousand entries in the draw. Moat works best where an account is hard to create, for example when it needs a verified phone number."],
  ["A bot that behaves like a person", "Moat will rarely recognize it. The bot still has to enter the same draw as everyone else, so it gets no head start."],
  ["A crawler that opens every page once", "Moat only saves work when the same page is requested more than once, so this crawler costs you as much as before."],
  ["An attack that floods your site", "Moat does not replace protection against denial of service attacks, so keep the protection that you already have."],
];

export const Shallow = () => (
  <section className="shallow">
    <Reveal><h2>What Moat does not stop</h2></Reveal>
    <ul>{SPOTS.map(([a, b]) => <Reveal as="li" key={a}><strong>{a}</strong><span>{b}</span></Reveal>)}</ul>
  </section>
);
