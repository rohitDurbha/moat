// For anything that speaks the web standard Request and Response, such as Cloudflare Workers, Deno, Bun, Hono and Next.js.

/**
 * @param {import("../engine.js").Moat} moat
 * @param {(request: Request) => Promise<Response>} site
 * @param {(request: Request) => string} [ip]
 */
export function protect(moat, site, ip = (r) => r.headers.get("cf-connecting-ip") ?? "unknown") {
  return async (request) => {
    const url = new URL(request.url);
    const body = request.method === "GET" || request.method === "HEAD" ? undefined : await request.clone().arrayBuffer();
    const req = { method: request.method, path: url.pathname, query: url.search.slice(1), headers: Object.fromEntries(request.headers), ip: ip(request), body };
    const a = await moat.handle(req, async () => {
      const r = await site(request);
      const headers = Object.fromEntries(r.headers);
      const cookies = r.headers.getSetCookie?.() ?? [];
      if (cookies.length) headers["set-cookie"] = cookies;
      delete headers["content-encoding"];
      delete headers["content-length"];
      return { status: r.status, headers, body: await r.arrayBuffer() };
    });
    const headers = new Headers();
    for (const [k, v] of Object.entries(a.headers ?? {})) for (const one of [].concat(v)) headers.append(k, one);
    const empty = a.status === 204 || a.status === 304 || request.method === "HEAD";
    return new Response(empty ? null : a.body, { status: a.status, headers });
  };
}
