# What already exists

I looked for something that already does all of this before I wrote it, and again afterwards. Every single idea in Moat already exists somewhere. What I could not find was one open source tool that puts them together for places that come free at any moment, such as a canceled court or a returned ticket. That is not proof that nobody has built one, so please open an issue if you know of it.

| Kind of tool | Examples | What they do well | Where Moat differs |
| --- | --- | --- | --- |
| Waiting rooms | [Queue-it](https://queue-it.com), [Cloudflare Waiting Room](https://developers.cloudflare.com/waiting-room/), DataDome Priority Protect | Protect a scheduled sale from a crowd. Queue-it also puts early arrivals in random order. | They need a start time. Moat opens a small draw whenever somebody asks for a contested place, so it covers cancellations and restocks. |
| Commercial bot detection | DataDome, HUMAN, Kasada, Akamai, Cloudflare, Netacea, Imperva | Large teams, signals from the browser and data from thousands of sites. They will recognize more bots than Moat does. | Moat is free, runs on your server and does not depend on recognizing anyone. |
| Puzzles and proof of work | reCAPTCHA, hCaptcha, Turnstile, [ALTCHA](https://altcha.org), [Anubis](https://github.com/TecharoHQ/anubis), Prosopo | Make each visit a little more expensive. | Visitors to a site with Moat never see a puzzle. |
| Open source firewalls | [CrowdSec](https://www.crowdsec.net), [open-appsec](https://www.openappsec.io) | Block attackers with shared lists and rules. | They answer whether a visitor is hostile. Moat makes being first worthless, even for a polite bot. |
| Draws inside booking software | [CourtReserve](https://intercom.help/courtreserve/en/articles/11908541-reservation-lottery-timed-reservation-randomization), some campsite systems | A draw for a chosen release time, inside their own product. | Moat works with any site and at any hour, and anyone can check the result of a draw. |

## The idea behind the draw

Rustamdjan Hakimov, Philipp Heller, Dorothea Kübler and Morimitsu Kurino studied markets where scalpers book free appointments and sell them. In [their paper](https://www.aeaweb.org/doi/10.1257/aer.20191204) in the American Economic Review, they proposed collecting applications for a while and then allocating the slots at random. Their theory and lab experiments show that scalpers profit when the first request wins, and that the batch system takes that profit away. One condition matters a lot, which is that the slot is tied to a person and cannot be handed on. Moat supplies the draw, and your site has to supply the name on the booking.

## Where I would choose something else

* A single large sale with a known start and hundreds of thousands of people needs a hosted waiting room.
* A site under attack by a flood of traffic needs a network shield, since Moat only sees what reaches your server.
* Payment fraud and stolen accounts need signals from the browser that Moat does not collect.
