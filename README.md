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

One click on the landing page prints a demo front page in about ten seconds. No accounts. Found a paper, share the link with your team, file, press, read. Print it if you like (there is a print stylesheet).

## How the Netlify primitives are used

**Netlify AI Gateway: two labs, one press, no keys.**
1. The night editor (OpenAI `gpt-5.4-mini`) turns the wire into a structured JSON front page.
2. The fact-checker (Anthropic `claude-haiku-4-5`) reads the finished page against the numbered dispatches and sends back any invented fact, wrong attribution or wrong byline.
3. If anything is flagged, the editor rewrites those lines. The page prints with a "Fact-checked" stamp and the checker's notes.
4. Every stage streams to the browser as NDJSON, so the press room shows the newsroom working in real time.
5. The Almanac's year-end Letter from the Editor is written from the whole year's dispatches and cached.
Daily/monthly caps protect free-plan credits; if the gateway is unavailable the compositor hand-sets the page so the press never stops.

**Netlify Database: the morgue.**
- Schema, sample data and data fixes ship as migrations in `netlify/database/migrations`, applied on deploy.
- Going to press is one transaction with an advisory lock, so a dispatch is printed exactly once.
- A generated `tsvector` column + GIN index gives full-text search over every front page, with highlighted snippets.
- The Almanac is SQL aggregation over the year (by kind, by person, by month, fact-check totals).
- Per-visitor rate limits live in the database; a scheduled function tidies the public sample paper and expires scratch demo papers.

**Also:** per-edition share cards rendered on the fly (`/og/:paper/:n.png`, satori + resvg), per-edition titles for link previews, a print stylesheet, link and abuse filtering on the public wire.

## Run it

```bash
npm install
netlify dev            # local Postgres is started for you
netlify database migrations apply
```

Sample paper: `/p/hollyhock-ledger` (fictional team, demo data).

MIT licensed.
