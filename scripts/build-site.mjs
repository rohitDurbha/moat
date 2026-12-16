// Copies the page and the engine it runs into _site. There is no bundler.
import { cpSync, existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";

rmSync("_site", { recursive: true, force: true });
cpSync("site", "_site", { recursive: true });
cpSync("src", "_site/src", { recursive: true, filter: (f) => !/adapters|cli\.js|model\.json/.test(f) });
for (const f of readdirSync("_site").filter((f) => f.endsWith(".js"))) writeFileSync(`_site/${f}`, readFileSync(`_site/${f}`, "utf8").replaceAll('"../src/', '"./src/'));
if (existsSync("src/model.json")) cpSync("src/model.json", "_site/model.json");
if (existsSync("docs/results.json")) cpSync("docs/results.json", "_site/results.json");
