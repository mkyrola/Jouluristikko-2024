# Seemoto Jouluristikko

Seemoton joulun digiristikko ja arvonta. Each year gets its own Netlify site and
subdomain (joulu2025.seemoto.com, joulu2026.seemoto.com, …). The `master` branch is
the 2025 version; `joulu2026` is this one.

## How it works

- `site/` is the whole page (plain HTML/CSS/JS, no build step). It gets only the
  **layout**: which squares take a letter, the words and the hidden-word squares.
  The answers are never sent to the browser.
- `netlify/functions/check.mjs` (`POST /api/check`) scores the grid on the server and
  returns only the percentage and whether the hidden word is right.
- `netlify/functions/submit.mjs` (`POST /api/submit`) re-scores the grid, requires the
  hidden word and at least `minPercent` % right, allows one entry per email address
  (Netlify Blobs store `entries-<year>`, durable across instances and deploys), and
  files the entry as a Zoho Desk ticket "Jouluristikko <year> - <name>" in the same
  department and under the same contact as earlier years. Closed after `closesAt`.
- `site/data/event<year>.json` has the title, closing time, prize text and minimum
  percentage. The functions read the same file.

## A new year

1. Put the designer's empty puzzle in `puzzle/<year>/SeemotoJoulu<year>.pdf` and the
   filled grid in `puzzle/<year>/private/SeemotoJoulu<year>-Ratkaisu.pdf`
   (`private/` is git-ignored: **this repository is public**).
2. `python scripts/build-puzzle.py <year>` (needs poppler on PATH, Pillow, numpy).
   It finds the grid from the ruled lines, reads the letters from the solution PDF,
   checks that every letter square is an empty square in the image, reads the red
   numbers 1..N as the hidden word, and writes the image, the layout JSON and
   `puzzle/<year>/private/solution.txt`.
3. Change `YEAR` in `site/js/main.js`, the file names in `netlify/lib/event.mjs`,
   the texts in `site/index.html`, and `site/data/event<year>.json`.
4. New Netlify site, environment variables (below), custom domain
   `joulu<year>.seemoto.com`, and a CNAME in Cloudflare (DNS only) to the site's
   `*.netlify.app` name.
5. In the webshop (seemoto-commerce) update `app/utils/jouluristikko.ts`: the snow,
   side button, promo and Seemobotti greeting turn on and off by its dates.

## Environment variables (Netlify, Functions scope)

| Name | |
| --- | --- |
| `PUZZLE_SOLUTION` | contents of `puzzle/<year>/private/solution.txt` |
| `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET`, `ZOHO_REFRESH_TOKEN` | needs `Desk.tickets.ALL` |
| `ZOHO_ORG_ID` | Desk org id (defaults to 22905616) |

## Local

```
npm install
npm test            # node --test
npx netlify-cli dev # http://localhost:8888, reads .env (PUZZLE_SOLUTION, fake Zoho values)
```

With fake Zoho values a correct entry ends in "tallennus epäonnistui" (502) and the
email is released again, which is the intended behaviour when Desk is down.
