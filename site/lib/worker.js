import { SCENES, play } from "./simulate.js";
import { pack } from "./pack.js";

onmessage = async ({ data: { id, scene, seed } }) => {
  const bare = pack(await play(SCENES[scene], { seed })), moat = pack(await play(SCENES[scene], { seed, moat: true }));
  postMessage({ id, scene, run: { bare, moat } });
};
