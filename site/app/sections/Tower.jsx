import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { FileSearch } from "lucide-react";
import RESULTS from "../../data/results.json";
import { NumberTicker } from "../kit/number-ticker.jsx";
import { Bot } from "../kit/Bot.jsx";
import { Reveal } from "../kit/Reveal.jsx";
import { REPO } from "./Bar.jsx";

const share = (a, b) => (100 * a) / Math.max(1, b);

export function Tower() {
  const worker = useRef(null), input = useRef(null), field = useRef(null), [state, setState] = useState({}), [over, setOver] = useState(false);
  const read = (file) => {
    worker.current ??= new Worker(new URL("../../lib/log-worker.js", import.meta.url), { type: "module" });
    worker.current.onmessage = ({ data }) => setState((s) => ({ ...s, ...data, busy: data.progress !== undefined }));
    setState({ busy: true, name: file?.name ?? "a sample log of a made-up cinema" });
    worker.current.postMessage({ file });
  };
  // The made-up evening is read by itself the first time somebody gets here, so there is something to see.
  useEffect(() => {
    const o = new IntersectionObserver(([e]) => e.isIntersecting && (o.disconnect(), worker.current || read(null)), { threshold: 0.2 });
    o.observe(field.current);
    return () => (o.disconnect(), worker.current?.terminate(), (worker.current = null));
  }, []);
  const { report: r, busy, error, progress, name } = state;
  return (
    <section className="tower" id="tower" data-over={over}
      onDragOver={(e) => (e.preventDefault(), setOver(true))} onDragLeave={() => setOver(false)}
      onDrop={(e) => (e.preventDefault(), setOver(false), e.dataTransfer.files[0] && read(e.dataTransfer.files[0]))}>
      <div className="beam" data-busy={busy} aria-hidden="true" />
      <span id="log" className="old-link" />
      <div className="lookout">
      <div className="tower-head">
        <Reveal><h2>Find out how many of your visitors are bots</h2>
          <p>Open an access log from your server, and Moat will count the bots in it. The file is read inside this browser tab and is never uploaded. Logs from Apache, Nginx, Caddy and Cloudflare all work.</p></Reveal>
        <div className="actions">
          <button className="button" onClick={() => input.current.click()}><FileSearch size="1.15em" />Open my log file</button>
          <button className="quiet" onClick={() => read(null)}>Use the sample log</button>
          <input ref={input} type="file" hidden accept=".log,.txt,.gz,.json,.jsonl" onChange={(e) => e.target.files[0] && read(e.target.files[0])} />
        </div>
        <p className="small" role="status">{error ?? (busy ? `Reading ${name}${progress ? `, ${Math.round(progress * 100)}% so far` : ""}` : r ? `Read ${r.requests.toLocaleString("en-US")} requests from ${name}` : "No log has been opened yet.")}</p>
      </div>
      <div ref={field}><Field r={busy ? null : r} busy={busy} /></div>
      </div>
      <AnimatePresence>{r && !busy && <motion.div key={name} className="sight" initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}><Sight r={r} /></motion.div>}</AnimatePresence>
      <Tubes />
    </section>
  );
}

const N = 240, kinds = (r) => {
  const q = r.requests_from, black = Math.round((q.disguised_bots / r.requests) * N), said = Math.round((q.declared_bots / r.requests) * N);
  return { black, said };
};
// The bots are scattered among the people with a fixed shuffle, because that is how they arrive.
const PLACE = Array.from({ length: N }, (_, i) => [Math.sin(i * 127.1 + 3) * 43758.5 % 1, i]).sort((a, b) => a[0] - b[0]).map(([, i]) => i);
const RANK = PLACE.reduce((a, place, rank) => ((a[place] = rank), a), []);

function Field({ r, busy }) {
  const { black, said } = r ? kinds(r) : {};
  return (
    <>
      <div className="field" data-busy={busy} role="img" aria-label={r ? `Out of ${N} requests, ${black} come from bots disguised as people and ${said} from bots that give their name.` : "No log has been read yet."}>
        {RANK.map((k, i) => {
          const bot = r && k < black + said;
          return <i key={i} data-kind={!r ? undefined : bot ? "bot" : Math.floor(Math.abs(Math.sin(i * 78.2 + 9) * 9301.7) % 5)} data-named={bot && k >= black ? true : undefined} style={{ "--d": ((i % 20) / 20 + Math.floor(i / 20) / 12) / 2 }}>{bot && <Bot named={k >= black} />}</i>;
        })}
      </div>
      <ul className="keys"><li><i />Person</li><li><Bot />Bot disguised as a person</li><li className="named"><Bot named />Bot that gives its name</li></ul>
    </>
  );
}

function Sight({ r }) {
  const q = r.requests_from, saved = r.page_requests - r.page_requests_with_shared_answers;
  const save = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ name: "my site", identity: ["cookie:session", "address"], ...r.policy }, null, 2)], { type: "application/json" }));
    a.download = "policy.json";
    a.click();
  };
  return (
    <>
        <dl>
          <div><dt>of requests came from bots disguised as people</dt><dd><NumberTicker value={share(q.disguised_bots, r.requests)} suffix="%" /></dd></div>
          <div><dt>of requests came from bots that give their name, such as Googlebot</dt><dd><NumberTicker value={share(q.declared_bots, r.requests)} suffix="%" /></dd></div>
          <div><dt>fewer pages for your server to build if Moat reuses each one for 10 seconds</dt><dd><NumberTicker value={share(saved, r.page_requests)} suffix="%" /></dd></div>
        </dl>
      {r.disguised.length > 0 && (
        <div className="rhythms">
          <h3>When each visitor opened a page, with one line for every page</h3>
          {r.ordinary[0] && <Rhythm times={r.ordinary[0]} title="A person" why="Opens pages at irregular times" />}
          {r.disguised.slice(0, 5).map((v, i) => <Rhythm key={i} bot times={v.rhythm} title={v.address} why={v.reasons[0] ?? "Opens an unusual mix of pages"} n={v.requests} />)}
        </div>
      )}
      {!r.compared && <p>There are too few visitors in this log to tell disguised bots from people, so try a few days of traffic.</p>}
      <button className="button" onClick={save}>Download Moat settings made from this log</button>
    </>
  );
}

const Rhythm = ({ times, title, why, n, bot }) => {
  const end = times[times.length - 1] || 1;
  return (
    <div className="rhythm" data-bot={bot}>
      <b>{bot ? <Bot /> : <i />}{title}</b>
      <svg viewBox="0 0 600 30" preserveAspectRatio="none" aria-hidden="true">{times.map((t, i) => <motion.line key={i} x1={4 + (t / end) * 592} x2={4 + (t / end) * 592} y1="30" initial={{ y2: 30 }} animate={{ y2: 3 }} transition={{ delay: 0.3 + (t / end) * 0.9, duration: 0.25 }} />)}</svg>
      <span>{n ? `${n.toLocaleString("en-US")} requests. ` : ""}{why}</span>
    </div>
  );
};

// What the model recognised in its tests. Each glass is filled as high as the share it found.
function Tubes() {
  return (
    <div className="glasses">
      <Reveal><h3>How often Moat recognizes each kind of bot</h3><p>{RESULTS.notes[0]}</p></Reveal>
      <ol>
        {RESULTS.bars.map((b) => (
          <li key={b.name} data-real={b.real}>
            <div className="glass"><motion.i initial={{ height: "0%" }} whileInView={{ height: `${Math.max(1.5, b.value * 100)}%` }} viewport={{ once: true, amount: 0.4 }} transition={{ type: "spring", stiffness: 40, damping: 13 }} /></div>
            <strong>{Math.round(b.value * 100)}%</strong><span>{b.name}</span>
          </li>
        ))}
      </ol>
      <p className="small">{RESULTS.notes[1]} <a href={`${REPO}/blob/main/docs/evaluation.md`}>Read all test results</a></p>
    </div>
  );
}
