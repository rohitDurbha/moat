// The page a person sees while a draw is open. It asks for the result and, after a win, sends the original request again.

const safe = (v) => JSON.stringify(v).replace(/</g, "\\u003c");

export function waitingPage(req, ticket) {
  const again = {
    url: req.path + (req.query ? "?" + req.query : ""), method: req.method,
    type: req.headers["content-type"] ?? "", body: typeof req.body === "string" ? req.body : req.body ? new TextDecoder().decode(req.body) : "",
  };
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>You are in the draw</title>
<style>body{font:17px/1.5 system-ui,sans-serif;max-width:30rem;margin:18vh auto;padding:0 1.25rem;color:#1d1d1f;background:#fff}h1{font-size:1.5rem;margin:0 0 .5rem}small{color:#5d5d63}@media(prefers-color-scheme:dark){body{background:#161618;color:#f2f2f4}small{color:#a5a5ad}}</style>
<h1 id="h" aria-live="polite">You are in the draw</h1>
<p id="p">Everyone who asks before it closes has the same chance, so there is no need to refresh or hurry.</p>
<p><small>Afterwards you can <a href="${ticket.proof_url}">check that the draw was fair</a>.</small></p>
<script>
const t=${safe(ticket)},again=${safe(again)},h=document.getElementById("h"),p=document.getElementById("p");
async function ask(){
  const s=await (await fetch(t.status_url,{cache:"no-store"})).json();
  if(s.state==="waiting"){h.textContent="You are in the draw";p.textContent="It closes in "+s.seconds+" seconds. "+(s.entries===1?"You are the only one so far.":s.entries+" people are in it.")+" There is no need to refresh."; return setTimeout(ask,Math.min(5,Math.max(1,s.seconds))*1000)}
  if(s.state==="won"){h.textContent="It is your turn";p.textContent="Completing your request."; const headers={"x-moat-ticket":t.ticket}; if(again.type)headers["content-type"]=again.type; const r=await fetch(again.url,{method:again.method,headers,body:again.method==="GET"?undefined:again.body}); const x=await r.text(); if(r.redirected)return location.assign(r.url); document.open();document.write(x);document.close();return}
  if(s.state==="next"){h.textContent="Not this time, so far";p.textContent="You came in at number "+s.place+" of "+s.entries+". If a winner does not finish, the next person gets the turn, so you can leave this open."; return setTimeout(ask,10000)}
  h.textContent="This draw is over";p.textContent="Go back and try another one.";
}
setTimeout(ask,1000);
</script></html>`;
}
