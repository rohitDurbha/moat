/** The part of a run that the page draws. Order is kept, and a person is a number from 1 to 5 for a color. */
export const pack = (r) => ({
  taken: r.taken.map((x) => (x.bot ? 0 : 1 + (Number(x.who.split(" ")[1]) % 5))),
  requests: r.requests, reached: r.reached, people: r.people, bots: r.bots,
});
