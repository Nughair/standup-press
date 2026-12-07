import { getDatabase } from "@netlify/database";
import OpenAI from "openai";
import Anthropic from "@anthropic-ai/sdk";

export const db = getDatabase();
export const env = (k: string): string | undefined => process.env[k] ?? (globalThis as any).Netlify?.env?.get?.(k);
export const EDITOR_MODEL = env("PRESS_MODEL") || "gpt-5.4-mini";
export const CHECKER_MODEL = env("CHECK_MODEL") || "claude-haiku-4-5";
export const KINDS = ["shipped", "doing", "blocked", "kudos", "note"] as const;
export type Kind = (typeof KINDS)[number];
export type Dispatch = { id: number; author: string; kind: Kind; body: string; created_at: string };
export const SAMPLE = "hollyhock-ledger";

export const clean = (v: unknown, max: number) =>
  String(v ?? "").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim().slice(0, max);

const openai = () => new OpenAI({ apiKey: env("OPENAI_API_KEY"), baseURL: env("OPENAI_BASE_URL") });
const anthropic = () => new Anthropic({ apiKey: env("ANTHROPIC_API_KEY"), baseURL: env("ANTHROPIC_BASE_URL") });
export const gatewayReady = () => Boolean(env("OPENAI_API_KEY") && env("OPENAI_BASE_URL") && env("ANTHROPIC_API_KEY"));

function parseJson(text: string) {
  const t = text.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "");
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  return JSON.parse(a >= 0 ? t.slice(a, b + 1) : t);
}

/* ---------------- the night editor (OpenAI model via AI Gateway) ---------------- */
const EDITOR_BRIEF = `You are the night editor of a small, proud, slightly old-fashioned morning newspaper.
The "newsroom" is a real work team. Team members filed short dispatches about their work.
Turn them into the front page of today's edition.

Rules, strictly:
- Use ONLY facts in the dispatches. Never invent projects, numbers, names, customers, places or outcomes. You may add colour and wit, never facts.
- Every person named must be a dispatch author or someone named inside a dispatch.
- Lead story: the most consequential "shipped" item (or the most interesting item if nothing shipped).
- Headlines: newspaper style in sentence case (capitalise only the first word and names). Short, concrete, active verbs, present tense, 5 to 9 words. No clickbait, no colons, no emoji, no exclamation marks.
- Lead body: 2 or 3 paragraphs, 110 to 170 words in total, reported like a real news story (what happened, who did it, why it matters to the team).
- Voice: dry, warm, understated, like a good local paper. Plain English. Never use: delve, tapestry, testament, seamless, leverage, synergy, game-changer, journey, robust, elevate.
- "blocked" dispatches become Help Wanted classifieds: what is needed, who to call. Keep them practical.
- "kudos" dispatches become Letters to the Editor, written warmly in the voice of the person who filed them. Never repeat kudos as stories.
- weather: a forecast for the team's day inferred from the mood of the dispatches, max 8 words. high and low are 2 to 4 word phrases, not temperatures.
- quote: a line taken verbatim from a dispatch, attributed to its author.
- correction: one gentle, funny correction about an imaginary earlier misprint by the paper itself (never about a person). Do not start it with the word "Correction".
- Bylines look like "By Ada Okafor" for people, or "From the Wire Desk". The byline of a story is ALWAYS the author of the dispatch it mainly reports (the lead byline is the author of the lead dispatch).
Return JSON only, matching exactly:
{"headline":string,"deck":string,"lead":{"byline":string,"body":[string]},
 "stories":[{"kicker":string,"headline":string,"byline":string,"body":[string]}],
 "help_wanted":[{"title":string,"text":string,"contact":string}],
 "letters":[{"text":string,"signed":string}],
 "weather":{"summary":string,"high":string,"low":string},
 "quote":{"text":string,"who":string},
 "correction":string}
stories: 1 to 4 items covering the remaining shipped/doing/note items (group small ones; never the lead item again). Each body 1 or 2 short paragraphs. kicker is one or two words, e.g. "Shipped", "In the works", "Notes".`;

const asParas = (v: unknown, max = 3) => (Array.isArray(v) ? v : [v]).map((p) => clean(p, 1200)).filter(Boolean).slice(0, max);

export function tidy(raw: any) {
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
    letters: (Array.isArray(raw?.letters) ? raw.letters : []).slice(0, 6).map((l: any) => ({ text: clean(l?.text, 500), signed: clean(l?.signed, 80) })).filter((l: any) => l.text),
    weather: { summary: clean(raw?.weather?.summary, 140), high: clean(raw?.weather?.high, 60), low: clean(raw?.weather?.low, 60) },
    quote: { text: clean(raw?.quote?.text, 280), who: clean(raw?.quote?.who, 80) },
    correction: clean(raw?.correction, 300).replace(/^correction[:.\s-]*/i, ""),
  };
  if (!out.headline || !out.lead.body.length) throw new Error("editor returned an empty front page");
  return out;
}

const wireText = (desk: Dispatch[]) => desk.map((d, i) => `#${i + 1} [${d.kind}] ${d.author}: ${d.body}`).join("\n");

export async function editorDrafts(paper: { name: string; motto: string }, desk: Dispatch[], notes?: string) {
  const messages: any[] = [
    { role: "system", content: EDITOR_BRIEF },
    { role: "user", content: `Paper: ${paper.name}${paper.motto ? ` (motto: "${paper.motto}")` : ""}\nDispatches on the wire:\n${wireText(desk)}` },
  ];
  if (notes) messages.push({ role: "user", content: `Your first draft was returned by the fact-checker. Fix every problem below, keep everything else, and return the full corrected JSON page.\n${notes}` });
  const res = await openai().chat.completions.create({ model: EDITOR_MODEL, response_format: { type: "json_object" }, messages });
  return tidy(parseJson(res.choices[0]?.message?.content || "{}"));
}

/* ---------------- the fact-checker (Anthropic model via AI Gateway) ---------------- */
const CHECKER_BRIEF = `You are the fact-checker at a newspaper. A front page was written from a list of numbered dispatches.
Check every factual claim on the page (names, who did what, numbers, places, dates, outcomes) against the dispatches.
Wit, tone, metaphor and opinion are fine and are not claims. Only flag MATERIAL errors: a fact the dispatches do not support
(an invented number, name, place, date, customer or outcome), work attributed to the wrong person, or a byline that does not match the author of the dispatch the story reports.
Do NOT flag: a person's full name when the dispatch used a first name and the full name appears among authors; light paraphrase;
quotation marks around words from a dispatch; reasonable inferences of mood; the correction joke (it is fiction by design).
Be strict about real inventions, relaxed about style.
Return JSON only: {"claims_checked": integer, "problems": [{"text": exact short excerpt from the page, "why": one short sentence, "dispatch": number or null}]}`;

export async function checkerReads(desk: Dispatch[], page: any) {
  const { stats, ...printable } = page;
  const res = await anthropic().messages.create({
    model: CHECKER_MODEL,
    max_tokens: 900,
    system: CHECKER_BRIEF,
    messages: [{ role: "user", content: `Dispatches:\n${wireText(desk)}\n\nFront page JSON:\n${JSON.stringify(printable)}` }],
  });
  const text = res.content.map((c: any) => (c.type === "text" ? c.text : "")).join("");
  const raw = parseJson(text);
  return {
    claims_checked: Math.max(0, Math.min(200, Number(raw.claims_checked) || 0)),
    problems: (Array.isArray(raw.problems) ? raw.problems : []).slice(0, 8).map((p: any) => ({
      text: clean(p?.text, 200), why: clean(p?.why, 200), dispatch: Number(p?.dispatch) || null,
    })).filter((p: any) => p.text),
  };
}

/* When the editor is out (gateway down, cap reached) the compositor sets the page by hand. */
export function handSetPage(desk: Dispatch[]) {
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
    stories: rest.map((d) => ({ kicker: d.kind === "shipped" ? "Shipped" : d.kind === "doing" ? "In the works" : "Notes", headline: cap(firstSentence(d.body)).slice(0, 80), byline: `By ${d.author}`, body: [d.body] })),
    help_wanted: by("blocked").map((d) => ({ title: "Wanted", text: d.body, contact: `Apply to ${d.author}` })),
    letters: by("kudos").map((d) => ({ text: d.body, signed: d.author })),
    weather: { summary: by("blocked").length ? "Patchy blockers, clearing with help" : "Fair skies over the backlog", high: `${shipped.length} shipped`, low: `${by("blocked").length} blocked` },
    quote: { text: leadD.body.slice(0, 200), who: leadD.author },
    correction: "The compositor set this edition by hand while the editor stepped out. Typos are his alone.",
  };
}

/* ---------------- the year-end letter ---------------- */
const LETTER_BRIEF = `You are the editor of a small team's in-house morning paper, writing the end-of-year "Letter from the Editor" for the annual almanac.
You get every dispatch the team filed this year, oldest first.
Write a warm, specific, dry-witted letter looking back at the year. Use ONLY facts in the dispatches; never invent numbers, names or events.
Mention concrete moments by month. Thank people by name for specific things. Note what got stuck and how it got unstuck.
Plain English, no buzzwords, no emoji, no exclamation marks. Never use: delve, tapestry, testament, seamless, leverage, journey, robust, elevate.
Return JSON only: {"title":string (max 8 words, sentence case),"body":[3 or 4 paragraphs, each under 90 words],"signoff":string (e.g. "The Editor")}`;

export async function editorWritesLetter(paper: { name: string }, year: number, rows: any[]) {
  const wire = rows.map((d) => `${new Date(d.created_at).toISOString().slice(0, 10)} [${d.kind}] ${d.author}: ${d.body}`).join("\n");
  const res = await openai().chat.completions.create({
    model: EDITOR_MODEL, response_format: { type: "json_object" },
    messages: [{ role: "system", content: LETTER_BRIEF }, { role: "user", content: `Paper: ${paper.name}. Year: ${year}. ${rows.length} dispatches:\n${wire}` }],
  });
  const raw = parseJson(res.choices[0]?.message?.content || "{}");
  const letter = { title: clean(raw.title, 90), body: asParas(raw.body, 5), signoff: clean(raw.signoff, 60) || "The Editor" };
  if (!letter.title || !letter.body.length) throw new Error("empty letter");
  return letter;
}

/* ---------------- moderation + rate limits ---------------- */
const BLOCKLIST = /\b(fuck|shit|cunt|nigg|fag|retard|porn|nude|kill yourself|kys|viagra|casino|airdrop|crypto giveaway)\w*/i;
export function moderate(text: string): string | null {
  if (/https?:\/\/|www\.|\.(com|io|xyz|ru|ly)\b/i.test(text)) return "Links can't go on the wire. Describe the work instead.";
  if (BLOCKLIST.test(text)) return "The editor won't print that.";
  if (/(.)\1{9,}/.test(text)) return "That looks like a stuck key.";
  return null;
}

export async function limited(req: Request, context: any, bucket: string, max: number, windowMin: number) {
  const ip = String(context?.ip || req.headers.get("x-nf-client-connection-ip") || "unknown").slice(0, 64);
  const rows = await db.sql`SELECT count(*)::int AS n FROM hits WHERE bucket = ${bucket} AND ip = ${ip}
                            AND at > now() - make_interval(mins => ${windowMin})`;
  if ((rows[0] as any).n >= max) return true;
  await db.sql`INSERT INTO hits (bucket, ip) VALUES (${bucket}, ${ip})`;
  if (Math.random() < 0.02) await db.sql`DELETE FROM hits WHERE at < now() - interval '1 day'`;
  return false;
}

/* ---------------- shared reads ---------------- */
export async function getPaper(slug: string) {
  const rows = await db.sql`SELECT slug, name, motto, created_at, scratch FROM papers WHERE slug = ${slug}`;
  return rows[0] as { slug: string; name: string; motto: string; created_at: string; scratch: boolean } | undefined;
}
export async function getEdition(slug: string, number?: number) {
  const rows = number
    ? await db.sql`SELECT number, content, set_by, model, factcheck, took_ms, created_at FROM editions WHERE paper_slug = ${slug} AND number = ${number}`
    : await db.sql`SELECT number, content, set_by, model, factcheck, took_ms, created_at FROM editions WHERE paper_slug = ${slug} ORDER BY number DESC LIMIT 1`;
  return (rows[0] as any) ?? null;
}
