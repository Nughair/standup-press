# Standup Press

**Your team's standup, printed as a morning paper.**

Built for Netlify Unwrapped, week 2 (theme: *work tools*, with a year-in-review almanac built in).

Team members file one-line dispatches through the day: *shipped*, *in progress*, *blocked*, *kudos*, or a *note*.
When someone presses **Go to press**, a night editor running through **Netlify AI Gateway** reads the wire and sets a real front page:

- the biggest ship becomes the lead story, smaller items become stories
- anything blocked goes into the **Help Wanted** classifieds, with who to call
- thank-yous become **Letters to the Editor**
- a quote is lifted verbatim from a dispatch, the "office weather" is read from the mood of the wire
- the editor is told to use only what was filed: it may add wit, never facts

Every dispatch and every edition is kept in **Netlify Database** (Postgres). That morgue powers the archive and
**The Almanac**: a year in print with totals, a month-by-month chart, the masthead ledger, every front page of the year,
and a year-end *Letter from the Editor* written from the whole year's dispatches (cached in the database).

No accounts. Found a paper, share the link with your team, file, press, read. Print it if you like (there is a print stylesheet).

## How the Netlify primitives are used

| Primitive | What it does here |
| --- | --- |
| Netlify Database | Schema + sample data shipped as migrations in `netlify/database/migrations`. Papers, dispatches, editions and almanac letters. Going to press runs in a transaction so a dispatch is printed exactly once. The almanac is pure SQL aggregation over the year. |
| Netlify AI Gateway | `netlify/functions/api.mts` calls the OpenAI SDK with no keys; the gateway injects them. One call sets the front page as structured JSON; one writes the year-end letter. A daily cap and a per-paper cooldown protect free-plan credits, and if the gateway is unavailable the compositor sets the page by hand so the press never stops. |

## Run it

```bash
npm install
netlify dev            # local Postgres is started for you
netlify database migrations apply
```

Sample paper: `/p/hollyhock-ledger` (fictional team, demo data).

MIT licensed.
