import { SCENES, play } from "./simulate.js";

onmessage = async ({ data }) => {
  const options = { people: data.people, bots: data.bots, seed: data.seed };
  const scene = SCENES[data.scene];
  postMessage({ id: data.id, side: "bare", run: await play(scene, options) });
  postMessage({ id: data.id, side: "moat", run: await play(scene, { ...options, moat: true }) });
};
