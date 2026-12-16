// Reads a log inside this tab. The file is never sent anywhere.
import { Audit } from "../../src/audit.js";
import { Model } from "../../src/model.js";
import modelUrl from "../../src/model.json?url";
import { sampleLog } from "./sample-log.js";

const model = fetch(modelUrl).then((r) => r.json()).then((m) => new Model(m));

onmessage = async ({ data: { file } }) => {
  try {
    const audit = new Audit({ model: await model });
    if (!file) for (const line of sampleLog()) audit.line(line);
    else {
      let bytes = 0, rest = "", told = 0;
      const count = new TransformStream({ transform(chunk, out) { bytes += chunk.byteLength; out.enqueue(chunk); } });
      let stream = file.stream().pipeThrough(count);
      if (/\.gz$/i.test(file.name)) stream = stream.pipeThrough(new DecompressionStream("gzip"));
      const reader = stream.pipeThrough(new TextDecoderStream()).getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const lines = (rest + value).split("\n");
        rest = lines.pop();
        for (const l of lines) audit.line(l);
        if (Date.now() - told > 200) (told = Date.now()), postMessage({ progress: bytes / file.size });
      }
      audit.line(rest);
    }
    if (!audit.read) throw new Error("None of the lines could be read. Logs from Apache, Nginx, Caddy and Cloudflare work, and so does one JSON object per line.");
    postMessage({ report: audit.finish() });
  } catch (e) {
    postMessage({ error: e.message });
  }
};
