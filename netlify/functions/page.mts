import type { Config } from "@netlify/functions";
import { getPaper, getEdition, clean } from "../lib/core.mts";

// Serves the app shell for /p/* with per-paper / per-edition titles and share cards.
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
export default async (req: Request) => {
  const url = new URL(req.url);
  const shell = await fetch(new URL("/index.html", url.origin)).then((r) => r.text());
  const [, , slug, sub] = url.pathname.split("/");
  let title = "", desc = "", img = "";
  try {
    const paper = await getPaper(clean(slug, 64));
    if (paper) {
      const n = sub && /^\d+$/.test(sub) ? Number(sub) : undefined;
      const ed = sub === "almanac" ? null : await getEdition(paper.slug, n);
      if (sub === "almanac") { title = `The ${new Date().getUTCFullYear()} Almanac · ${paper.name}`; desc = `A year in print from ${paper.name}.`; img = `/og/${paper.slug}/latest.png`; }
      else if (ed) { title = `${ed.content.headline} · ${paper.name}`; desc = ed.content.deck || ""; img = `/og/${paper.slug}/${ed.number}.png`; }
      else { title = `${paper.name} · Standup Press`; desc = "A team paper waiting for its first dispatch."; img = `/og/${paper.slug}/latest.png`; }
    }
  } catch (e) { console.error(e); }
  let html = shell;
  if (title) {
    const abs = `${url.origin}${img}`;
    html = html
      .replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`)
      .replace(/(<meta property="og:title" content=")[^"]*/, `$1${esc(title)}`)
      .replace(/(<meta name="twitter:title" content=")[^"]*/, `$1${esc(title)}`)
      .replace(/(<meta property="og:description" content=")[^"]*/, `$1${esc(desc)}`)
      .replace(/(<meta name="twitter:description" content=")[^"]*/, `$1${esc(desc)}`)
      .replace(/(<meta name="description" content=")[^"]*/, `$1${esc(desc)}`)
      .replace(/(<meta property="og:image" content=")[^"]*/, `$1${abs}`)
      .replace(/(<meta name="twitter:image" content=")[^"]*/, `$1${abs}`)
      .replace(/(<meta property="og:url" content=")[^"]*/, `$1${url.origin}${url.pathname}`);
  }
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=0, must-revalidate" } });
};
export const config: Config = { path: "/p/*" };
