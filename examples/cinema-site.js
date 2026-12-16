// A small cinema that knows nothing about bots. Used by the example and the tests.
import http from "node:http";

export function cinema({ seats = 1 } = {}) {
  const shows = new Map();
  const show = (id) => shows.get(id) ?? (shows.set(id, { free: seats, sold: [] }), shows.get(id));
  const stats = { drawn: 0, booked: [] };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    const [, a, id, what] = url.pathname.split("/");
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const reply = (status, type, text, h = {}) => (res.writeHead(status, { "content-type": type, ...h }), res.end(text));
      if (a === "showtimes" && what === "seats" && req.method === "GET") {
        stats.drawn++;
        return reply(200, "application/json", JSON.stringify({ show: id, free: show(id).free }));
      }
      if (a === "showtimes" && what === "book" && req.method === "POST") {
        const s = show(id);
        if (!s.free) return reply(409, "text/plain", "Sold out");
        s.free--;
        const who = new URLSearchParams(body).get("name") ?? req.headers["x-user"] ?? "someone";
        s.sold.push(who);
        stats.booked.push(who);
        return reply(200, "text/html", `<h1>Booked for ${who.replace(/[<>&]/g, "")}</h1>`);
      }
      if (url.pathname === "/") return reply(200, "text/html", `<form method="post" action="/showtimes/7/book"><input name="name" value="Ann"><button>Book</button></form>`);
      reply(404, "text/plain", "Not found");
    });
  });
  return Object.assign(server, { stats, show });
}
