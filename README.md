# Moat

[![The Moat website, which says that Moat stops bots from taking over your site. Small black robots sink in the water around a white fort while a crowd of colored circles waits at the bridge.](site/public/card.png)](https://rohitdurbha.github.io/moat/)

Moat stops bots from taking over your site. It is free, and it is made for booking pages, shops, job boards and other sites where bots grab things before people can.

These bots are usually small scripts that somebody runs at home. A script asks a cinema for its seat map every second and books the moment a seat comes back. Another one takes every canceled tennis court, or sends a thousand job applications before lunch. Most defences try to work out which visitors are bots, and everyone else ends up clicking on pictures of traffic lights.

Moat does not need to know who is a bot. It sits in front of your site and removes the advantage that a bot gets from being fast.

* **Everyone gets the same answer at the same moment.** The seat map is renewed every few seconds for all visitors together, so asking a thousand times shows nothing new and costs your server nothing.
* **Popular spots go to a random draw.** When several people want the same thing, Moat collects requests for a short while and picks at random, and anyone can check the result afterwards.
* **Each account has limits that you set.** This covers unpaid holds, repeated forms and failed logins.
* **You can see which visitors look like bots.** A small model compares each visitor with the others on your site and explains in plain words what stood out. The score never turns anyone away by itself.

Nobody has to solve a puzzle at any point. On the [website](https://rohitdurbha.github.io/moat/) you can compare nine kinds of sites with and without Moat. The real code runs there in your browser against a simulated crowd.

## See whether you have the problem

Moat can read an access log that you already have. It runs on your own machine and sends nothing anywhere.

```
npx github:rohitDurbha/moat audit access.log
```

It reports how many requests came from bots that give their name, such as Googlebot, and how many came from bots disguised as people. It also shows which pages they request most and how many fewer pages your server would have to build with Moat. The [website](https://rohitdurbha.github.io/moat/#tower) does the same inside a browser tab.

I ran it on a public log with 10.4 million requests from an online shop. It took three and a half minutes on a free GitHub machine, and this is part of what it printed.

```
Bots that give their name  1,121,555  10.8%
Bots disguised as people      68,183  0.7%

Sharing each answer for 10 seconds turns 2,455,900 page requests into 1,926,275, 21.6% fewer.

Bots disguised as people
  5.160.x.x           13,526  Opened 176 different pages of the same kind
  172.20.x.x          11,237  Keeps asking for one page, about every 34 seconds
  34.247.x.x           6,830  Keeps asking for one page, about every 60 seconds
```

This shop was also part of the training data, so treat it as an example of the output and look at the evaluation for the fair numbers.

## Put it in front of your site

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/rohitDurbha/moat)

The button copies Moat into your own free Cloudflare account and asks for three settings. `SITE` is the address of your site, `POLICY` is the name of a ready policy from the table below, and `MODE` is best left on `watch` at first. There is nothing to install, and the free plan covers 100,000 requests a day.

If you would like to run it on a machine of your own, one command does the same job.

```
npx github:rohitDurbha/moat proxy --to https://tickets.example.com --policy cinema
```

Moat begins in watch mode, where it changes nothing and writes down what it would have done. When you are happy with the record, set `MODE` to `act` or add `--act` to the command.

A container image and a middleware for Node are ready as well. You will find the steps for each one in [docs/deploy.md](docs/deploy.md).

## One engine for many kinds of sites

Moat knows nothing about cinemas or job boards. A small policy file says which addresses matter and what role each of them plays, and there is a ready one for each of these. You can use the name in the last column wherever Moat asks for a policy.

| Where | What bots do there | Policy |
| --- | --- | --- |
| Cinemas and events | Watch the seat map and grab returned seats | [cinema](presets/cinema.json) |
| Tennis courts and tee times | Take every good cancellation | [courts](presets/courts.json) |
| Driving tests, visas and clinics | Collect free appointments and resell them | [appointments](presets/appointments.json) |
| Restaurants | Reserve tables that nobody will sit at | [restaurants](presets/restaurants.json) |
| Limited releases | Empty the stock in the first second | [drops](presets/drops.json) |
| Job boards | Send applications by the hundred | [jobs](presets/jobs.json) |
| Travel | Search fares without pause and hold seats | [travel](presets/travel.json) |
| Class registration | Wait for a place in a full class | [classes](presets/classes.json) |
| Archives and publishers | Copy every page until the server struggles | [archive](presets/archive.json) |

If yours is missing, [docs/policies.md](docs/policies.md) explains how to write your own policy.

## Watch it work

```
git clone https://github.com/rohitDurbha/moat && cd moat && npm run demo
```

Forty people and eight bots try to book ten seats over real HTTP, first on a plain site and then on the same site behind Moat. There is nothing to install, and it takes about twenty seconds. One run on my machine looked like this.

```
On its own     people got 2 of 10 seats, bots got 8, and the site drew the seat map 357 times
Behind Moat    people got 7 of 10 seats, bots got 3, and the site drew the seat map 6 times
```

The draw is random, so your numbers will differ a little from run to run.

## How good is the model?

The model was trained on one website and tested on another, and then the other way round. These are the lower numbers of the two directions.

| What the bot does | Recognized |
| --- | --- |
| Refreshes one page until it changes | 96% |
| Waits on a page and then books at once | 96% |
| Sends the same form again and again | 94% |
| Checks the same few pages in a loop | 85% |
| Copies every page of one kind | 65% |
| Follows links and pauses like a person | 1% |

It wrongly flagged between 0.1% and 1.4% of ordinary visits on those two sites, and one decision takes about 0.03 milliseconds.

Please read these numbers with two things in mind. The bots in the table are put together from recorded page loads, because public data has almost no recordings of disguised bots. I also tried Moat on 84 recorded visits by scripted browsers that were built to pass as people in a controlled study, and it recognized none of them. With examples from the same site in training it ranked them well, but a new site does not have such examples. That result is why Moat does not depend on recognizing anyone, and why the shared answers and the draw do the real work.

[docs/evaluation.md](docs/evaluation.md) has every number, including the bad ones.

## What it cannot do

* Somebody with a thousand real accounts still holds a thousand tickets in a draw. Moat works best where an account costs something, such as a verified phone or a license number.
* It cannot stop a booking from being resold. Put a name on the booking if resale is your problem.
* It keeps its state in memory, so one running copy should see all the traffic for a site.
* A crawler that opens every page only once gains nothing new from shared answers, and neither does your server. Moat helps an archive most when the same pages are asked for again and again.
* It is not a shield against floods of traffic, so keep the network protection you have.

Waiting rooms, bot detection and lotteries all existed before Moat. [docs/alternatives.md](docs/alternatives.md) compares them fairly and says when you should choose something else.

## Credits

The fort on the website is based on Palmanova, an Italian town built in the shape of a star in 1593. Its controls come from [Arc](https://uiarc.dev), [Magic UI](https://magicui.design), [Bencho](https://bencho.dev) and [transitions.dev](https://transitions.dev), and their licenses are in [`site/app/kit`](site/app/kit).

The draw follows an idea from [a paper by Hakimov, Heller, Kübler and Kurino](https://www.aeaweb.org/doi/10.1257/aer.20191204) about booking systems that scalpers cannot profit from. The model was trained on access logs shared by Elias Dabbas, by Athanasios Lagopoulos and Grigorios Tsoumakas (CC BY 4.0), and on the controlled study by Christos Iliou and colleagues.

Moat was built by [Rohit Durbha](https://github.com/rohitDurbha) and is released under the Apache 2.0 license.
