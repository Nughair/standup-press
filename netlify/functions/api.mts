import type { Config, Context } from "@netlify/functions";
import {
  db, clean, KINDS, Kind, Dispatch, SAMPLE, EDITOR_MODEL, CHECKER_MODEL, gatewayReady,
  editorDrafts, checkerReads, handSetPage, editorWritesLetter, moderate, limited, getPaper, getEdition,
} from "../lib/core.mts";

const PRESS_COOLDOWN_S = 45;
const DAILY_AI_CAP = Number(process.env.DAILY_AI_CAP || 14);   // free-plan credits must last the month
const MONTHLY_AI_CAP = Number(process.env.MONTHLY_AI_CAP || 110);

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const fail = (msg: string, status = 400) => json({ error: msg }, status);

function slugify(name: string) {
  const base = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32) || "paper";
  return `${base}-${Math.random().toString(36).slice(2, 6)}`;
}
const deskFor = (slug: string) => db.sql`SELECT id, author, kind, body, created_at FROM dispatches
  WHERE paper_slug = ${slug} AND edition_id IS NULL ORDER BY created_at ASC LIMIT 60` as Promise<Dispatch[]>;
const archiveFor = (slug: string) => db.sql`SELECT e.number, e.created_at, e.set_by, e.content->>'headline' AS headline,
  (e.factcheck->>'verdict') AS verdict FROM editions e WHERE e.paper_slug = ${slug} ORDER BY e.number DESC LIMIT 80`;

const SAMPLE_DAY: [string, Kind, string][] = [
  ["Sam Achebe", "shipped", "Shipped the new onboarding checklist. Three new hires used it this week without asking a single question."],
  ["Noor Haddad", "doing", "Halfway through moving our reports off the old cron box. Nightly totals now come straight from the database."],
  ["Lena Park", "blocked", "Can't publish the pricing page until legal signs off the refund wording. Does anyone know who to ask?"],
  ["Noor Haddad", "kudos", "Thank you Sam for pairing on the flaky test. It was a time zone, of course."],
  ["Sam Achebe", "note", "The coffee machine on floor two is fixed. Morale up an estimated forty percent."],
];

/* The press: editor drafts (OpenAI model) -> fact-checker reads (Anthropic model) -> editor revises -> printed in one transaction.
   Progress streams to the browser as NDJSON so the reader watches the newsroom work. */
async function runPress(paper: any, desk: Dispatch[], send: (o: any) => void) {
  const t0 = Date.now();
  const usage = await db.sql`SELECT count(*) FILTER (WHERE created_at > now() - interval '1 day')::int AS day,
      count(*) FILTER (WHERE created_at > date_trunc('month', now()))::int AS month FROM editions WHERE set_by = 'ai'`;
  const u: any = usage[0];
  const today = [{ n: u.month >= MONTHLY_AI_CAP ? Infinity : u.day }];
  let content: any = null, setBy = "ai", model: string | null = EDITOR_MODEL, factcheck: any = { verdict: "unchecked" };
  if ((today[0] as any).n < DAILY_AI_CAP && gatewayReady()) {
    try {
      send({ stage: "editor", text: `The night editor (${EDITOR_MODEL}) is setting the page from ${desk.length} dispatches` });
      content = await editorDrafts(paper, desk);
      send({ stage: "draft", text: `First draft: “${content.headline}”` });
      try {
        send({ stage: "checker", text: `The fact-checker (${CHECKER_MODEL}) is reading every claim against the wire` });
        const check = await checkerReads(desk, content);
        if (check.problems.length) {
          send({ stage: "flagged", text: `${check.problems.length} of ${check.claims_checked} claims sent back: ${check.problems.map((p) => `“${p.text}”`).join(", ")}`.slice(0, 300) });
          const notes = check.problems.map((p, i) => `${i + 1}. "${p.text}": ${p.why}`).join("\n");
          send({ stage: "revise", text: "The editor is rewriting the flagged lines" });
          content = await editorDrafts(paper, desk, notes);
          factcheck = { verdict: "corrected", model: CHECKER_MODEL, claims_checked: check.claims_checked, problems: check.problems };
        } else {
          factcheck = { verdict: "clean", model: CHECKER_MODEL, claims_checked: check.claims_checked, problems: [] };
          send({ stage: "clean", text: `All ${check.claims_checked} claims check out against the wire` });
        }
      } catch (e) { console.error("checker failed", e); factcheck = { verdict: "unchecked" }; }
    } catch (e) { console.error("editor failed", e); content = null; }
  }
  if (!content) { content = handSetPage(desk); setBy = "hand"; model = null; send({ stage: "hand", text: "The editor is out. The compositor sets the page by hand" }); }

  const stats: Record<string, number> = { shipped: 0, doing: 0, blocked: 0, kudos: 0, note: 0 };
  desk.forEach((d) => (stats[d.kind] = (stats[d.kind] || 0) + 1));
  content.stats = { ...stats, reporters: [...new Set(desk.map((d) => d.author))] };
  const took = Date.now() - t0;
  send({ stage: "plates", text: "Inking the plates" });

  const client = await db.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [paper.slug]);
    const n = await client.query("SELECT coalesce(max(number),0)+1 AS n FROM editions WHERE paper_slug = $1", [paper.slug]);
    const ins = await client.query(
      "INSERT INTO editions (paper_slug, number, content, set_by, model, factcheck, took_ms) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, number, created_at",
      [paper.slug, n.rows[0].n, JSON.stringify(content), setBy, model, JSON.stringify(factcheck), took]);
    const upd = await client.query("UPDATE dispatches SET edition_id = $1 WHERE paper_slug = $2 AND id = ANY($3::int[]) AND edition_id IS NULL",
      [ins.rows[0].id, paper.slug, desk.map((d) => d.id)]);
    if (upd.rowCount === 0) { await client.query("ROLLBACK"); throw new Error("someone else just went to press"); }
    await client.query("COMMIT");
    return { number: ins.rows[0].number, content, set_by: setBy, model, factcheck, took_ms: took, created_at: ins.rows[0].created_at };
  } catch (e) { await client.query("ROLLBACK").catch(() => {}); throw e; }
  finally { client.release(); }
}

export default async (req: Request, context: Context) => {
  const url = new URL(req.url);
  const parts = url.pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean);
  const method = req.method;

  try {
    if (parts[0] === "health") return json({ gateway: gatewayReady(), editor: EDITOR_MODEL, checker: CHECKER_MODEL });

    // POST /api/papers -> found a new paper
    if (parts[0] === "papers" && parts.length === 1 && method === "POST") {
      if (await limited(req, context, "paper", 10, 60)) return fail("You have founded a lot of papers this hour. Try again later.", 429);
      const body = await req.json().catch(() => ({}));
      const name = clean(body.name, 48), motto = clean(body.motto, 90);
      if (name.length < 3) return fail("Every paper needs a name of at least three letters.");
      const bad = moderate(`${name} ${motto}`); if (bad) return fail(bad);
      const slug = slugify(name);
      await db.sql`INSERT INTO papers (slug, name, motto) VALUES (${slug}, ${name}, ${motto})`;
      return json({ slug }, 201);
    }

    // POST /api/demo -> a scratch paper with a sample day on the wire, ready to press
    if (parts[0] === "demo" && method === "POST") {
      if (await limited(req, context, "demo", 6, 60)) return fail("That's a lot of demos. Try the sample paper instead.", 429);
      const slug = slugify("the-morning-demo");
      await db.sql`INSERT INTO papers (slug, name, motto, scratch) VALUES (${slug}, ${"The Morning Demo"}, ${"Printed for you, just now"}, true)`;
      for (const [a, k, b] of SAMPLE_DAY) await db.sql`INSERT INTO dispatches (paper_slug, author, kind, body) VALUES (${slug}, ${a}, ${k}, ${b})`;
      return json({ slug }, 201);
    }

    if (parts[0] !== "papers" || !parts[1]) return fail("Not found", 404);
    const slug = clean(parts[1], 64);
    const paper = await getPaper(slug);
    if (!paper) return fail("No paper by that name is printed here.", 404);

    if (parts.length === 2 && method === "GET") {
      const [desk, archive, latest] = await Promise.all([deskFor(slug), archiveFor(slug), getEdition(slug)]);
      return json({ paper, desk, archive, edition: latest, sample: slug === SAMPLE });
    }

    if (parts[2] === "editions" && parts[3] && method === "GET") {
      const ed = await getEdition(slug, Number(parts[3]) || 0);
      return ed ? json({ edition: ed }) : fail("That edition is not in the morgue.", 404);
    }

    // GET /api/papers/:slug/search?q= -> full-text search of the morgue
    if (parts[2] === "search" && method === "GET") {
      const q = clean(url.searchParams.get("q"), 80);
      if (q.length < 2) return json({ results: [] });
      const results = await db.sql`SELECT number, created_at, content->>'headline' AS headline,
          ts_headline('english', coalesce(content->'lead'->'body'->>0,'') || ' ' || coalesce(content->>'deck',''),
                      websearch_to_tsquery('english', ${q}), 'MaxWords=22, MinWords=8, StartSel=<<, StopSel=>>') AS snippet,
          ts_rank(search, websearch_to_tsquery('english', ${q})) AS rank
        FROM editions WHERE paper_slug = ${slug} AND search @@ websearch_to_tsquery('english', ${q})
        ORDER BY rank DESC, number DESC LIMIT 12`;
      return json({ results });
    }

    if (parts[2] === "dispatches" && method === "POST") {
      if (await limited(req, context, "dispatch", 30, 10)) return fail("Slow down, reporter. Try again in a few minutes.", 429);
      const body = await req.json().catch(() => ({}));
      const author = clean(body.author, 40), kind = clean(body.kind, 10) as Kind, text = clean(body.body, 400);
      if (!author) return fail("Sign your dispatch.");
      if (!KINDS.includes(kind)) return fail("Unknown dispatch kind.");
      if (text.length < 4) return fail("A dispatch needs a few more words.");
      const bad = moderate(`${author} ${text}`); if (bad) return fail(bad);
      const pending = await db.sql`SELECT count(*)::int AS n FROM dispatches WHERE paper_slug = ${slug} AND edition_id IS NULL`;
      if ((pending[0] as any).n >= 40) return fail("The wire is full. Go to press first.", 429);
      const rows = await db.sql`INSERT INTO dispatches (paper_slug, author, kind, body) VALUES (${slug}, ${author}, ${kind}, ${text})
                                RETURNING id, author, kind, body, created_at`;
      return json({ dispatch: rows[0] }, 201);
    }

    if (parts[2] === "dispatches" && parts[3] && method === "DELETE") {
      const rows = await db.sql`DELETE FROM dispatches WHERE id = ${Number(parts[3]) || 0} AND paper_slug = ${slug} AND edition_id IS NULL
                                AND created_at > now() - interval '15 minutes' RETURNING id`;
      return rows.length ? json({ spiked: Number(parts[3]) }) : fail("Too late to spike that one.", 409);
    }

    // POST /api/papers/:slug/press -> streams the newsroom at work, ends with the printed edition
    if (parts[2] === "press" && method === "POST") {
      const desk = await deskFor(slug);
      if (!desk.length) return fail("Nothing on the wire. File a dispatch first.");
      const last = await db.sql`SELECT extract(epoch FROM now() - created_at)::int AS age FROM editions WHERE paper_slug = ${slug} ORDER BY number DESC LIMIT 1`;
      const age = (last[0] as any)?.age;
      if (age !== undefined && age < PRESS_COOLDOWN_S) return fail(`The press is still warm. Try again in ${PRESS_COOLDOWN_S - age} seconds.`, 429);
      if (await limited(req, context, "press", 8, 10)) return fail("The press needs a rest. Try again in a few minutes.", 429);

      const streaming = (req.headers.get("accept") || "").includes("application/x-ndjson");
      if (!streaming) return json({ edition: await runPress(paper, desk, () => {}) }, 201);
      const enc = new TextEncoder();
      const stream = new ReadableStream({
        async start(ctrl) {
          const send = (o: any) => ctrl.enqueue(enc.encode(JSON.stringify(o) + "\n"));
          try { send({ stage: "done", edition: await runPress(paper, desk, send) }); }
          catch (e: any) { console.error(e); send({ stage: "error", error: "The press jammed. Please try again." }); }
          ctrl.close();
        },
      });
      return new Response(stream, { status: 200, headers: { "content-type": "application/x-ndjson", "cache-control": "no-store", "x-accel-buffering": "no" } });
    }

    if (parts[2] === "almanac" && !parts[3] && method === "GET") {
      const year = Number(url.searchParams.get("year")) || new Date().getUTCFullYear();
      const from = `${year}-01-01`, to = `${year + 1}-01-01`;
      const [totals, people, months, heads, letterRows, checks] = await Promise.all([
        db.sql`SELECT kind, count(*)::int AS n FROM dispatches WHERE paper_slug = ${slug} AND created_at >= ${from} AND created_at < ${to} GROUP BY kind`,
        db.sql`SELECT author, count(*)::int AS filed, count(*) FILTER (WHERE kind = 'shipped')::int AS shipped,
                      count(*) FILTER (WHERE kind = 'kudos')::int AS kudos_given, count(*) FILTER (WHERE kind = 'blocked')::int AS blocked
               FROM dispatches WHERE paper_slug = ${slug} AND created_at >= ${from} AND created_at < ${to} GROUP BY author ORDER BY filed DESC LIMIT 12`,
        db.sql`SELECT to_char(date_trunc('month', created_at), 'YYYY-MM') AS month, count(*)::int AS n, count(*) FILTER (WHERE kind = 'shipped')::int AS shipped
               FROM dispatches WHERE paper_slug = ${slug} AND created_at >= ${from} AND created_at < ${to} GROUP BY 1 ORDER BY 1`,
        db.sql`SELECT number, created_at, content->>'headline' AS headline FROM editions WHERE paper_slug = ${slug} AND created_at >= ${from} AND created_at < ${to} ORDER BY number ASC`,
        db.sql`SELECT letter, dispatch_count, model, created_at FROM almanac_letters WHERE paper_slug = ${slug} AND year = ${year}`,
        db.sql`SELECT coalesce(sum((factcheck->>'claims_checked')::int),0)::int AS claims, count(*) FILTER (WHERE factcheck->>'verdict' = 'corrected')::int AS corrected
               FROM editions WHERE paper_slug = ${slug} AND created_at >= ${from} AND created_at < ${to} AND factcheck ? 'claims_checked'`,
      ]);
      return json({ paper, year, totals, people, months, headlines: heads, letter: letterRows[0] ?? null, checks: checks[0] });
    }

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
      if (await limited(req, context, "letter", 4, 60)) return fail("The editor has written enough letters this hour.", 429);
      let letter;
      try { letter = await editorWritesLetter(paper, year, rows as any[]); }
      catch (e) { console.error("letter failed", e); return fail("The editor is out of the office. Please try again in a minute.", 503); }
      const saved = await db.sql`INSERT INTO almanac_letters (paper_slug, year, letter, dispatch_count, model)
        VALUES (${slug}, ${year}, ${JSON.stringify(letter)}::jsonb, ${rows.length}, ${EDITOR_MODEL})
        ON CONFLICT (paper_slug, year) DO UPDATE SET letter = EXCLUDED.letter, dispatch_count = EXCLUDED.dispatch_count, model = EXCLUDED.model, created_at = now()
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
