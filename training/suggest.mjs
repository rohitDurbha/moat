// Compares the name rules with free language models on routes labelled by hand.
// The routes were written before either was run on them, and many are shortened or not in English on purpose.
import { readFileSync } from "node:fs";
import { guessRole } from "../src/audit.js";
import { askModel, freeModels, suggestRoles } from "../src/suggest.js";

const key = process.env.OPENROUTER_API_KEY;
const set = JSON.parse(readFileSync(new URL("routes.json", import.meta.url)));
const routes = set.map((r) => r.route);
const score = (roles) => {
  const ok = roles.filter((r, i) => r === set[i].role).length;
  const scarce = set.map((r, i) => [r, i]).filter(([r]) => ["availability", "hold", "claim"].includes(r.role));
  return `${((100 * ok) / set.length).toFixed(1)}% of all ${set.length}, ${((100 * scarce.filter(([r, i]) => roles[i] === r.role).length) / scarce.length).toFixed(1)}% of the ${scarce.length} that touch something scarce`;
};
console.log("names only".padEnd(44), score(routes.map((r) => guessRole(...r.split(" ")))));
if (key) {
  for (const model of await freeModels()) {
    const t = Date.now();
    try {
      const roles = await askModel(routes, { key, model });
      console.log(model.padEnd(44), score(roles), `${Math.round((Date.now() - t) / 1000)}s`);
      console.log("   misses", set.filter((r, i) => r.role !== roles[i]).slice(0, 12).map((r) => `${r.route} (${r.role}, said ${roles[set.indexOf(r)]})`).join(", "));
    } catch (e) {
      console.log(model.padEnd(44), e.message);
    }
  }
  const { roles, by } = await suggestRoles(routes, { key });
  console.log("what the command would use".padEnd(44), score(roles), by);
}
