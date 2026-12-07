import type { Config, Context } from "@netlify/functions";
import { getDatabase } from "@netlify/database";
import OpenAI from "openai";

const db = getDatabase();
const env = (k: string) => process.env[k] ?? (globalThis as any).Netlify?.env?.get?.(k);
const ai = () => new OpenAI({ apiKey: env("OPENAI_API_KEY"), baseURL: env("OPENAI_BASE_URL") });
const KINDS = ["shipped", "doing", "blocked", "kudos", "note"] as const;
type Kind = (typeof KINDS)[number];
const MODEL = process.env.PRESS_MODEL || "gpt-5.4-mini";
const PRESS_COOLDOWN_S = 90; // per paper
const DAILY_AI_CAP = Number(process.env.DAILY_AI_CAP || 120); // whole site, protects free credits

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
const fail = (msg: string, status = 400) => json({ error: msg }, status);

const clean = (v: unknown, max: number) =>
  String(v ?? "").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim().slice(0, max);

function slugify(name: string) {
  const base = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32) || "paper";
  const tail = Math.random().toString(36).slice(2, 6);
  return `${base}-${tail}`;
}

async function getPaper(slug: string) {
  const rows = await db.sql`SELECT slug, name, motto, created_at FROM papers WHERE slug = ${slug}`;
  return rows[0] as { slug: string; name: string; motto: string; created_at: string } | undefined;
}

async function deskFor(slug: string) {
  return db.sql`SELECT id, author, kind, body, created_at FROM dispatches
                WHERE paper_slug = ${slug} AND edition_id IS NULL ORDER BY created_at ASC LIMIT 200`;
}

async function archiveFor(slug: string) {
  return db.sql`SELECT e.number, e.created_at, e.set_by, e.content->>'headline' AS headline,
                       (SELECT count(*)::int FROM dispatches d WHERE d.edition_id = e.id) AS dispatches
                FROM editions e WHERE e.paper_slug = ${slug} ORDER BY e.number DESC LIMIT 60`;
}

async function edition(slug: string, number?: number) {
  const rows = number
    ? await db.sql`SELECT number, content, set_by, model, created_at FROM editions WHERE paper_slug = ${slug} AND number = ${number}`
    : await db.sql`SELECT number, content, set_by, model, created_at FROM editions WHERE paper_slug = ${slug} ORDER BY number DESC LIMIT 1`;
  return rows[0] ?? null;
}

/* ---------- the editor (Netlify AI Gateway) ---------- */

const EDITOR_BRIEF = `You are the night editor of a small, proud, slightly old-fashioned morning newspaper.
The "newsroom" is a real work team. Overnight, team members filed short dispatches about their work.
Turn them into the front page of today's edition.

Rules, strictly:
- Use ONLY facts in the dispatches. Never invent projects, numbers, names, customers or outcomes. You may add colour and wit, not facts.
- Every person named must be a dispatch author or someone named inside a dispatch.
- Lead story: the most consequential "shipped" item (or the most interesting item if nothing shipped).
- Headlines: newspaper style in sentence case (capitalise only the first word and names). Short, concrete, active verbs, present tense, 5 to 9 words. No clickbait, no colons, no emoji, no exclamation marks.
- Lead body: 2 or 3 paragraphs, 110 to 170 words in total, reported like a real news story (what happened, who did it, why it matters to the team).
- Voice: dry, warm, understated, like a good local paper. Plain English. Avoid buzzwords and these words entirely: delve, tapestry, testament, seamless, leverage, synergy, game-changer, journey, robust, elevate.
- "blocked" dispatches become Help Wanted classifieds: what is needed, who to call. Keep them practical.
- "kudos" dispatches become Letters to the Editor, written warmly in the voice of the person who filed them. Never repeat kudos as stories.
- weather: a forecast for the team's day inferred from the mood of the dispatches, max 8 words (e.g. "Clearing by noon once the migration lands"). high and low are 2 to 4 word phrases, not temperatures.
- quote: a real line taken verbatim from a dispatch, attributed to its author.
- correction: one gentle, funny "Correction" about an earlier, imaginary misprint, harmless and about the paper itself, not about a person.
- Bylines look like "By Ada Okafor" for people, or "From the Wire Desk".
Return JSON only, matching exactly:
{"headline":string,"deck":string,"lead":{"byline":string,"body":[string,string]},
 "stories":[{"kicker":string,"headline":string,"byline":string,"body":[string]}],
 "help_wanted":[{"title":string,"text":string,"contact":string}],
 "letters":[{"text":string,"signed":string}],
 "weather":{"summary":string,"high":string,"low":string},
 "quote":{"text":string,"who":string},
 "correction":string}
stories: 1 to 4 items covering the remaining shipped/doing/note items (group small ones; never the lead item again). Each body 1 or 2 short paragraphs. kicker is one or two words, e.g. "Shipped", "In the works", "Notes".`;

type Dispatch = { id: number; author: string; kind: Kind; body: string; created_at: string };

function asParas(v: unknown, max = 3): string[] {
  const arr = Array.isArray(v) ? v : [v];
  return arr.map((p) => clean(p, 1200)).filter(Boolean).slice(0, max);
}

function tidy(raw: any) {
  const out = {
    headline: clean(raw?.headline, 140),
    deck: clean(raw?.deck, 260),
    lead: { byline: clean(raw?.lead?.byline, 80), body: asParas(raw?.lead?.body, 4) },
    stories: (Array.isArray(raw?.stories) ? raw.stories : []).slice(0, 4).map((s: any) => ({
      kicker: clean(s?.kicker, 40), headline: clean(s?.headline, 140), byline: clean(s?.byline, 80), body: asParas(s?.body, 3),
    })).filter((s: any) => s.headline && s.body.length),
    help_wanted: (Array.isArray(raw?.help_wanted) ? raw.help_wanted : []).slice(0, 6).map((h: any) => ({
      title: clean(h?.title, 60), text: clean(h?.text, 300), contact: clean(h?.contact, 80),
    })).filter((h: any) => h.text),
    letters: (Array.isArray(raw?.letters) ? raw.letters : []).slice(0, 6).map((l: any) => ({
      text: clean(l?.text, 500), signed: clean(l?.signed, 80),
    })).filter((l: any) => l.text),
    weather: { summary: clean(raw?.weather?.summary, 140), high: clean(raw?.weather?.high, 60), low: clean(raw?.weather?.low, 60) },
    quote: { text: clean(raw?.quote?.text, 280), who: clean(raw?.quote?.who, 80) },
    correction: clean(raw?.correction, 300).replace(/^correction[:.\s-]*/i, ""),
  };
  if (!out.headline || !out.lead.body.length) throw new Error("editor returned an empty front page");
  return out;
}

async function editorSetsPage(paper: { name: string; motto: string }, desk: Dispatch[]) {
  const openai = ai(); // OPENAI_API_KEY + OPENAI_BASE_URL are injected by Netlify AI Gateway
  const wire = desk.map((d) => `- [${d.kind}] ${d.author}: ${d.body}`).join("\n");
  const res = await openai.chat.completions.create({
    model: MODEL,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: EDITOR_BRIEF },
      { role: "user", content: `Paper: ${paper.name}${paper.motto ? ` (motto: "${paper.motto}")` : ""}\nDispatches on the wire:\n${wire}` },
    ],
  });
  const text = res.choices[0]?.message?.content || "{}";
  return tidy(JSON.parse(text));
}

const LETTER_BRIEF = `You are the editor of a small team's in-house morning paper, writing the end-of-year "Letter from the Editor" for the annual almanac.
You get every dispatch the team filed this year, oldest first, plus totals.
Write a warm, specific, dry-witted letter looking back at the year. Use ONLY facts in the dispatches; never invent numbers, names or events.
Mention concrete moments by month. Thank people by name for specific things. Note what got stuck and how it got unstuck.
Plain English, no buzzwords, no emoji, no exclamation marks. Avoid: delve, tapestry, testament, seamless, leverage, journey, robust, elevate.
Return JSON only: {"title":string (max 8 words, newspaper style),"body":[3 or 4 paragraphs, each under 90 words],"signoff":string (e.g. "The Editor")}`;

async function editorWritesLetter(paper: { name: string }, year: number, rows: any[]) {
  const openai = ai();
  const wire = rows.map((d) => `${String(d.created_at).slice(0, 10)} [${d.kind}] ${d.author}: ${d.body}`).join("\n");
  const res = await openai.chat.completions.create({
    model: MODEL,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: LETTER_BRIEF },
      { role: "user", content: `Paper: ${paper.name}. Year: ${year}. ${rows.length} dispatches:\n${wire}` },
    ],
  });
  const raw = JSON.parse(res.choices[0]?.message?.content || "{}");
  const letter = { title: clean(raw.title, 90), body: asParas(raw.body, 5), signoff: clean(raw.signoff, 60) || "The Editor" };
  if (!letter.title || !letter.body.length) throw new Error("empty letter");
  return letter;
}

/* When the editor is out (gateway down, cap reached) the compositor sets the page by hand. */
function handSetPage(desk: Dispatch[]) {
  const by = (k: Kind) => desk.filter((d) => d.kind === k);
  const shipped = by("shipped"), doing = by("doing"), notes = by("note");
  const leadD = shipped[0] || doing[0] || notes[0] || desk[0];
  const firstSentence = (s: string) => (s.split(/(?<=[.!?])\s/)[0] || s).replace(/[.!?]+$/, "");
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const rest = [...shipped, ...doing, ...notes].filter((d) => d !== leadD).slice(0, 4);
  return {
    headline: cap(firstSentence(leadD.body)).slice(0, 90),
    deck: `${leadD.author} files from the ${leadD.kind === "shipped" ? "shipping dock" : "workbench"}; ${desk.length} dispatches on the wire this morning.`,
    lead: { byline: `By ${leadD.author}`, body: [leadD.body] },
    stories: rest.map((d) => ({ kicker: d.kind === "shipped" ? "Shipped" : d.kind === "doing" ? "In Progress" : "Notes", headline: cap(firstSentence(d.body)).slice(0, 80), byline: `By ${d.author}`, body: [d.body] })),
    help_wanted: by("blocked").map((d) => ({ title: "Wanted", text: d.body, contact: `Apply to ${d.author}` })),
    letters: by("kudos").map((d) => ({ text: d.body, signed: d.author })),
    weather: { summary: by("blocked").length ? "Patchy blockers, clearing with help" : "Fair skies over the backlog", high: `${shipped.length} shipped`, low: `${by("blocked").length} blocked` },
    quote: { text: leadD.body.slice(0, 200), who: leadD.author },
    correction: "The compositor set this edition by hand while the editor stepped out. Typos are his alone.",
  };
}

/* ---------- routes ---------- */

export default async (req: Request, context: Context) => {
  const url = new URL(req.url);
  const parts = url.pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean);
  const method = req.method;

  try {
    // POST /api/papers  -> found a new paper
    if (parts[0] === "papers" && parts.length === 1 && method === "POST") {
      const body = await req.json().catch(() => ({}));
      const name = clean(body.name, 48);
      const motto = clean(body.motto, 90);
      if (name.length < 3) return fail("Every paper needs a name of at least three letters.");
      const slug = slugify(name);
      await db.sql`INSERT INTO papers (slug, name, motto) VALUES (${slug}, ${name}, ${motto})`;
      return json({ slug }, 201);
    }

    if (parts[0] === "health") return json({ gateway: Boolean(env("OPENAI_API_KEY") && env("OPENAI_BASE_URL")), model: MODEL });
    if (parts[0] !== "papers" || !parts[1]) return fail("Not found", 404);
    const slug = clean(parts[1], 64);
    const paper = await getPaper(slug);
    if (!paper) return fail("No paper by that name is printed here.", 404);

    // GET /api/papers/:slug  -> front page, desk, archive
    if (parts.length === 2 && method === "GET") {
      const [desk, archive, latest] = await Promise.all([deskFor(slug), archiveFor(slug), edition(slug)]);
      return json({ paper, desk, archive, edition: latest });
    }

    // GET /api/papers/:slug/editions/:n
    if (parts[2] === "editions" && parts[3] && method === "GET") {
      const ed = await edition(slug, Number(parts[3]) || 0);
      return ed ? json({ edition: ed }) : fail("That edition is not in the morgue.", 404);
    }

    // POST /api/papers/:slug/dispatches  -> file a dispatch
    if (parts[2] === "dispatches" && method === "POST") {
      const body = await req.json().catch(() => ({}));
      const author = clean(body.author, 40);
      const kind = clean(body.kind, 10) as Kind;
      const text = clean(body.body, 400);
      if (!author) return fail("Sign your dispatch.");
      if (!KINDS.includes(kind)) return fail("Unknown dispatch kind.");
      if (text.length < 4) return fail("A dispatch needs a few more words.");
      const pending = await db.sql`SELECT count(*)::int AS n FROM dispatches WHERE paper_slug = ${slug} AND edition_id IS NULL`;
      if ((pending[0] as any).n >= 60) return fail("The wire is full. Go to press first.", 429);
      const rows = await db.sql`INSERT INTO dispatches (paper_slug, author, kind, body) VALUES (${slug}, ${author}, ${kind}, ${text})
                                RETURNING id, author, kind, body, created_at`;
      return json({ dispatch: rows[0] }, 201);
    }

    // DELETE /api/papers/:slug/dispatches/:id  -> spike an unprinted dispatch (within 15 minutes)
    if (parts[2] === "dispatches" && parts[3] && method === "DELETE") {
      const id = Number(parts[3]) || 0;
      const rows = await db.sql`DELETE FROM dispatches WHERE id = ${id} AND paper_slug = ${slug} AND edition_id IS NULL
                                AND created_at > now() - interval '15 minutes' RETURNING id`;
      return rows.length ? json({ spiked: id }) : fail("Too late to spike that one.", 409);
    }

    // POST /api/papers/:slug/press  -> the editor sets the page, the press runs
    if (parts[2] === "press" && method === "POST") {
      const desk = (await deskFor(slug)) as Dispatch[];
      if (!desk.length) return fail("Nothing on the wire. File a dispatch first.");
      const last = await db.sql`SELECT extract(epoch FROM now() - created_at)::int AS age FROM editions
                                WHERE paper_slug = ${slug} ORDER BY number DESC LIMIT 1`;
      const age = (last[0] as any)?.age;
      if (age !== undefined && age < PRESS_COOLDOWN_S)
        return fail(`The press is still warm. Try again in ${PRESS_COOLDOWN_S - age} seconds.`, 429);

      const today = await db.sql`SELECT count(*)::int AS n FROM editions WHERE set_by = 'ai' AND created_at > now() - interval '1 day'`;
      let content: any, setBy = "ai", model: string | null = MODEL;
      if ((today[0] as any).n < DAILY_AI_CAP) {
        try { content = await editorSetsPage(paper, desk); }
        catch (e) { console.error("editor failed", e); }
      }
      if (!content) { content = handSetPage(desk); setBy = "hand"; model = null; }

      const stats: Record<string, number> = { shipped: 0, doing: 0, blocked: 0, kudos: 0, note: 0 };
      desk.forEach((d) => (stats[d.kind] = (stats[d.kind] || 0) + 1));
      content.stats = { ...stats, reporters: [...new Set(desk.map((d) => d.author))] };

      const ids = desk.map((d) => d.id);
      const client = await db.pool.connect();
      try {
        await client.query("BEGIN");
        const n = await client.query("SELECT coalesce(max(number),0)+1 AS n FROM editions WHERE paper_slug = $1", [slug]);
        const ins = await client.query(
          "INSERT INTO editions (paper_slug, number, content, set_by, model) VALUES ($1,$2,$3,$4,$5) RETURNING id, number, created_at",
          [slug, n.rows[0].n, JSON.stringify(content), setBy, model]);
        await client.query("UPDATE dispatches SET edition_id = $1 WHERE paper_slug = $2 AND id = ANY($3::int[]) AND edition_id IS NULL",
          [ins.rows[0].id, slug, ids]);
        await client.query("COMMIT");
        return json({ edition: { number: ins.rows[0].number, content, set_by: setBy, model, created_at: ins.rows[0].created_at } }, 201);
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      } finally { client.release(); }
    }

    // GET /api/papers/:slug/almanac -> the year in print, straight from the morgue
    if (parts[2] === "almanac" && method === "GET") {
      const year = Number(url.searchParams.get("year")) || new Date().getUTCFullYear();
      const from = `${year}-01-01`, to = `${year + 1}-01-01`;
      const [totals, people, months, heads] = await Promise.all([
        db.sql`SELECT kind, count(*)::int AS n FROM dispatches WHERE paper_slug = ${slug} AND created_at >= ${from} AND created_at < ${to} GROUP BY kind`,
        db.sql`SELECT author, count(*)::int AS filed,
                      count(*) FILTER (WHERE kind = 'shipped')::int AS shipped,
                      count(*) FILTER (WHERE kind = 'kudos')::int AS kudos_given,
                      count(*) FILTER (WHERE kind = 'blocked')::int AS blocked
               FROM dispatches WHERE paper_slug = ${slug} AND created_at >= ${from} AND created_at < ${to}
               GROUP BY author ORDER BY filed DESC LIMIT 12`,
        db.sql`SELECT to_char(date_trunc('month', created_at), 'YYYY-MM') AS month, count(*)::int AS n,
                      count(*) FILTER (WHERE kind = 'shipped')::int AS shipped
               FROM dispatches WHERE paper_slug = ${slug} AND created_at >= ${from} AND created_at < ${to}
               GROUP BY 1 ORDER BY 1`,
        db.sql`SELECT number, created_at, content->>'headline' AS headline FROM editions
               WHERE paper_slug = ${slug} AND created_at >= ${from} AND created_at < ${to} ORDER BY number ASC`,
      ]);
      const letterRows = await db.sql`SELECT letter, dispatch_count, model, created_at FROM almanac_letters WHERE paper_slug = ${slug} AND year = ${year}`;
      return json({ paper, year, totals, people, months, headlines: heads, letter: letterRows[0] ?? null });
    }

    // POST /api/papers/:slug/almanac/letter -> the editor writes the year-end letter (cached in the database)
    if (parts[2] === "almanac" && parts[3] === "letter" && method === "POST") {
      const year = Number(url.searchParams.get("year")) || new Date().getUTCFullYear();
      const from = `${year}-01-01`, to = `${year + 1}-01-01`;
      const rows = await db.sql`SELECT author, kind, body, created_at FROM dispatches WHERE paper_slug = ${slug}
                                AND created_at >= ${from} AND created_at < ${to} ORDER BY created_at ASC LIMIT 600`;
      if (rows.length < 5) return fail("The year is too thin for a letter yet. File a few more dispatches.");
      const cached = await db.sql`SELECT letter, dispatch_count, model, created_at, extract(epoch FROM now() - created_at)::int AS age
                                  FROM almanac_letters WHERE paper_slug = ${slug} AND year = ${year}`;
      const c: any = cached[0];
      if (c && (c.dispatch_count === rows.length || c.age < 600)) return json({ letter: c });
      const today = await db.sql`SELECT count(*)::int AS n FROM editions WHERE set_by = 'ai' AND created_at > now() - interval '1 day'`;
      if ((today[0] as any).n >= DAILY_AI_CAP) return fail("The editor has gone home for the day. Try tomorrow.", 429);
      let letter;
      try { letter = await editorWritesLetter(paper, year, rows as any[]); }
      catch (e) { console.error("letter failed", e); return fail("The editor is out of the office. Please try again in a minute.", 503); }
      const saved = await db.sql`INSERT INTO almanac_letters (paper_slug, year, letter, dispatch_count, model)
        VALUES (${slug}, ${year}, ${JSON.stringify(letter)}::jsonb, ${rows.length}, ${MODEL})
        ON CONFLICT (paper_slug, year) DO UPDATE SET letter = EXCLUDED.letter, dispatch_count = EXCLUDED.dispatch_count,
          model = EXCLUDED.model, created_at = now()
        RETURNING letter, dispatch_count, model, created_at`;
      return json({ letter: saved[0] }, 201);
    }

    return fail("Not found", 404);
  } catch (e) {
    console.error(e);
    return fail("The press jammed. Please try again.", 500);
  }
};

export const config: Config = { path: "/api/*" };
