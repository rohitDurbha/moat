import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CloudUpload } from "lucide-react";
import { ORDER } from "../moat/fortress.js";
import { SCENES } from "../../lib/simulate.js";
import { CopyButton as Copy } from "../kit/copy-button.tsx";
import SegmentedControl from "../kit/segmented-control.tsx";
import { Reveal } from "../kit/Reveal.jsx";
import { REPO } from "./Bar.jsx";

const clean = (v) => v.trim().replace(/^https?:\/\//, "").replace(/\/.*$/, "") || "tickets.example.com";
const WAYS = [{ value: "cloud", label: "Cloudflare, free" }, { value: "server", label: "Your server" }, { value: "node", label: "Node app" }];

export function Raise() {
  const [site, setSite] = useState(""), [policy, setPolicy] = useState("cinema"), [way, setWay] = useState("cloud"), host = clean(site);
  const server = `npx github:rohitDurbha/moat proxy --to https://${host} --policy ${policy}`;
  const node = `npm i github:rohitDurbha/moat\n\nimport { Moat } from "@rohitdurbha/moat";\nimport { PRESETS } from "@rohitdurbha/moat/presets";\nimport { middleware } from "@rohitdurbha/moat/node";\n\napp.use(middleware(new Moat(PRESETS.${policy})));`;
  return (
    <section className="raise" id="raise">
      <Reveal><h2>Raise one around your own site</h2></Reveal>
      <form className="sentence" onSubmit={(e) => e.preventDefault()}>
        <label htmlFor="site">My site lives at</label>
        <input id="site" value={site} onChange={(e) => setSite(e.target.value)} placeholder="tickets.example.com" autoCapitalize="off" spellCheck="false" inputMode="url" />
        <label htmlFor="policy">and people come for</label>
        <select id="policy" value={policy} onChange={(e) => setPolicy(e.target.value)}>{ORDER.map((k) => <option key={k} value={k}>{SCENES[k].name.toLowerCase()}</option>)}</select>
      </form>
      <SegmentedControl options={WAYS} value={way} onValueChange={setWay} label="Where Moat should run" className="ways" />
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={way} className="way" initial={{ opacity: 0, y: 14, filter: "blur(4px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} exit={{ opacity: 0, y: -8, filter: "blur(4px)" }} transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}>
          {way === "cloud" && (
            <>
              <div>
                <p>One button puts Moat in front of your site from Cloudflare's own network. There is nothing to install, and the free plan covers 100,000 requests a day.</p>
                <a className="button" href={`https://deploy.workers.cloudflare.com/?url=${REPO}`}><CloudUpload size="1.2em" />Deploy to Cloudflare</a>
              </div>
              <div className="card">
                <p>Cloudflare will ask for three settings, and these are yours.</p>
                {[["SITE", `https://${host}`], ["POLICY", policy], ["MODE", "watch"]].map(([k, v]) => <div className="setting" key={k}><code>{k}</code><code>{v}</code><Copy value={v} label={`Copy ${k}`} iconOnly variant="plain" /></div>)}
              </div>
            </>
          )}
          {way === "server" && (
            <>
              <p>Run this on any machine that can reach your site, then point your domain at that machine. A container image is ready as well, and the <a href={`${REPO}/blob/main/docs/deploy.md`}>guide</a> covers both.</p>
              <Terminal text={server} />
            </>
          )}
          {way === "node" && (<><p>An Express or Connect app can carry its own moat, so no other machine is involved.</p><Terminal text={node} plain /></>)}
        </motion.div>
      </AnimatePresence>
      <p className="small">Moat begins in watch mode, where it changes nothing and writes down what it would have done. Set the mode to act once that record looks right to you.</p>
    </section>
  );
}

const Terminal = ({ text, plain }) => (
  <div className="terminal"><pre><code>{plain ? text : <><i>$ </i>{text}</>}</code></pre><Copy value={text} variant="plain" /></div>
);
