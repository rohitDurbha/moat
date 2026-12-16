// Makes up an evening at a small cinema, as an access log. Nobody in it is real.

export function* sampleLog() {
  let s = 20261216;
  const u = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pause = (median) => median * Math.exp(0.9 * Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(6.2832 * u()));
  const start = Date.UTC(2026, 10, 20, 17), rows = [];
  const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36";
  const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1";
  const add = (t, ip, method, target, status, ref, agent) => rows.push([t, ip, method, target, status, ref, agent]);
  const home = "https://cinema.example";

  for (let p = 0; p < 420; p++) {
    const ip = `203.0.${Math.floor(u() * 250)}.${1 + Math.floor(u() * 250)}`, agent = u() < 0.5 ? CHROME : IPHONE;
    let t = u() * 13000, ref = "-";
    const films = 1 + Math.floor(u() * 5);
    const open = (target, extras) => {
      add(t, ip, "GET", target, 200, ref, agent);
      ref = home + target;
      for (let i = 0; i < extras; i++) add(t + 0.2 + u(), ip, "GET", `/static/${["app.js", "style.css", "logo.svg", "poster-" + Math.floor(u() * 30) + ".jpg"][i % 4]}`, u() < 0.4 ? 304 : 200, ref, agent);
      t += 2 + pause(18);
    };
    open("/", 6);
    for (let i = 0; i < films; i++) {
      const show = 100 + Math.floor(u() * 40);
      open(`/films/${1 + Math.floor(u() * 14)}`, 4);
      if (u() < 0.6) {
        open(`/showtimes/${show}`, 2);
        add(t, ip, "GET", `/api/showtimes/${show}/seats`, 200, ref, agent);
        t += pause(12);
        if (u() < 0.3) {
          add(t, ip, "POST", `/api/showtimes/${show}/hold`, 200, ref, agent);
          t += pause(60);
          add(t, ip, "POST", `/api/showtimes/${show}/book`, 200, ref, agent);
          t += 2 + pause(15);
        }
      }
    }
  }
  for (let b = 0; b < 9; b++) {
    const ip = `198.51.100.${10 + b}`, show = 120 + (b % 3), every = [2, 3, 5][b % 3];
    for (let t = u() * 60; t < 14000; t += every * (0.95 + 0.1 * u())) add(t, ip, "GET", `/api/showtimes/${show}/seats`, 200, `${home}/showtimes/${show}`, CHROME);
  }
  for (let t = 5; t < 14000; t += 20) add(t, "192.0.2.44", "GET", `/films/${1 + (Math.floor(t / 20) % 14)}`, 200, "-", "Mozilla/5.0 (compatible; examplebot/2.1; +https://search.example/bot)");

  rows.sort((a, b) => a[0] - b[0]);
  const two = (n) => String(n).padStart(2, "0");
  for (const [t, ip, method, target, status, ref, agent] of rows) {
    const d = new Date(start + t * 1000);
    yield `${ip} - - [${two(d.getUTCDate())}/Nov/2026:${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())} +0000] "${method} ${target} HTTP/1.1" ${status} 5120 "${ref}" "${agent}"`;
  }
}
