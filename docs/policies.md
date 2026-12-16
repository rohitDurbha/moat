# Writing a policy

A policy is a small JSON file that tells Moat which addresses on your site matter and how each one should be treated. Moat has no built-in idea of a cinema or a job board. Everything that is specific to your business lives in this file, which is why the same engine can serve all of them.

The quickest start is a ready policy, and you only need its name. These are `cinema`, `courts`, `appointments`, `restaurants`, `drops`, `jobs`, `travel`, `classes` and `archive`.

```
npx github:rohitDurbha/moat proxy --to https://tickets.example.com --policy cinema
```

A ready policy assumes common addresses such as `/showtimes/12/seats`. Yours will probably differ, so copy the closest file from [`presets`](../presets) and change the addresses, or let your own log write the first draft.

```
npx github:rohitDurbha/moat suggest access.log > policy.json
```

The command guesses the role of each route from its name. If your names are unusual, add `--ai` and set `OPENROUTER_API_KEY`. A free language model then reads the route names, such as `GET /showtimes/:n/seats`, and nothing else from the log. On 113 routes that I labeled by hand, many of them shortened or not in English, the name rules got 63% right and the free models got 91% to 94%. Please read the result before you use it.

## An example

```json
{
  "name": "Northside tennis",
  "mode": "watch",
  "identity": ["cookie:session", "address"],
  "routes": [
    { "match": "GET /courts/:court/times", "role": "availability", "refresh": 15 },
    { "match": "POST /courts/:court/book", "role": "claim", "key": "court", "draw": 120, "winners": 1, "perDay": 2 },
    { "match": "POST /login", "role": "login" }
  ]
}
```

## Roles

| Role | Use it for | What Moat does | Settings |
| --- | --- | --- | --- |
| `availability` | A page or call that shows what is free | Gives everyone the same answer until it is `refresh` seconds old | `refresh` 10 |
| `hold` | Reserving something for a while without paying | Limits how many one visitor holds, and pauses visitors who let `lapses` of them run out | `perVisitor` 2, `lifetime` 600, `lapses` 3, `rest` 900 |
| `claim` | Taking something scarce | Collects requests for `draw` seconds and picks `winners` at random, but only when at least `busy` visitors showed interest | `draw` 20, `winners` 1, `pass` 120, `busy` 3, `interest` 1800, `perDay` 0 |
| `submit` | Sending something that a person has to read | Limits how many one visitor sends | `burst` 5 a minute, `perHour` 20, `perDay` 60 |
| `login` | Checking a password, a code or a voucher | Pauses a visitor after `failures` wrong attempts | `failures` 6, `rest` 600 |
| `content` | Pages that look the same for everyone | Builds the page once and hands out copies | `refresh` 60 |
| `open` | Anything that should be left alone | Nothing | |

All of the times in this table are in seconds. A `perDay` of 0 on a claim means that there is no daily limit. `key` names the part of the address that identifies the scarce thing, so `/courts/4/book` and `/courts/5/book` get separate draws.

In a `match`, `:name` stands for one part of the path, `*` does the same without a name, and `**` stands for everything that follows. When several routes fit an address, the first one is used.

## Settings for the whole site

| Setting | Meaning |
| --- | --- |
| `mode` | `watch` changes nothing and records what Moat would have done. `act` does it. |
| `identity` | How to tell visitors apart. The first one that a request carries is used. An account number is best, such as `header:x-user-id` set by your own server. |
| `personal` | Headers or cookies that mark a signed-in visitor, who never receives a shared `content` page. |
| `ignore` | Requests that your pages send by themselves, such as `POST /ping`. |
| `allow` | Addresses that are never touched, such as your own monitoring. |
| `stepUp` | A page of yours that asks a visitor to confirm who they are. Moat sends automated-looking visitors there before a claim. Without it, the model only writes to the record. |
| `trustProxy` | Set it to `true` only when something you control sets `x-forwarded-for`. |

## Choosing an identity

The draw gives each identity one chance, so the identity decides how fair the result is. An account that needed a verified phone or a license number is hard to make a thousand times, while a network address is cheap. If all you have is the address, Moat still removes the reward for speed and the load from constant checking, but somebody with many addresses gets many tickets.

## What your pages receive

When a claim goes to a draw, a browser that sent an ordinary form sees a waiting page that finishes the booking by itself. Code that calls your API receives status 202 with a `ticket`, the number of `seconds` left and a `status_url`. Once the draw closes, send the same request again with the header `x-moat-ticket`. A place that a winner does not use in `pass` seconds goes to the next ticket.

## Checking a draw

Moat publishes a fingerprint of a secret number before anyone enters, and the number itself after the draw closes. The order of the tickets follows from that number and the list of entries, so anyone can repeat the calculation.

```
curl https://your-site.example/.moat/draw/6d6ad20bb1888860 > proof.json
npx github:rohitDurbha/moat check proof.json
```
