import type { Config } from "@netlify/functions";
import satori from "satori";
import { Resvg, initWasm } from "@resvg/resvg-wasm";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { getPaper, getEdition, clean } from "../lib/core.mts";

function find(rel: string) {
  for (const base of [process.cwd(), "/var/task", join(process.cwd(), ".."), process.env.LAMBDA_TASK_ROOT || ""]) {
    const p = join(base, rel);
    if (base && existsSync(p)) return readFileSync(p);
  }
  throw new Error(`missing ${rel}`);
}
let ready: Promise<any> | null = null;
const boot = () => (ready ??= (async () => {
  await initWasm(find("node_modules/@resvg/resvg-wasm/index_bg.wasm"));
  return [
    { name: "Black", data: find("netlify/assets/fonts/UnifrakturMaguntia-Book.ttf"), weight: 400, style: "normal" },
    { name: "Caslon", data: find("netlify/assets/fonts/LibreCaslonDisplay-Regular.ttf"), weight: 400, style: "normal" },
    { name: "Mono", data: find("netlify/assets/fonts/CourierPrime-Regular.ttf"), weight: 400, style: "normal" },
  ];
})());

const el = (type: string, style: any, ...children: any[]) => ({ type, props: { style, children: children.length === 1 ? children[0] : children } });

export default async (req: Request) => {
  const m = new URL(req.url).pathname.match(/^\/og\/([^/]+)\/(\d+|latest)\.png$/);
  if (!m) return new Response("Not found", { status: 404 });
  const paper = await getPaper(clean(m[1], 64));
  const ed = paper && (m[2] === "latest" ? await getEdition(paper.slug) : await getEdition(paper.slug, Number(m[2])));
  const fonts = await boot();
  const ink = "#171512", red = "#a8231b";
  const name = paper?.name || "Standup Press";
  const headline = ed?.content?.headline || "Your team's standup, printed as a morning paper";
  const deck = ed?.content?.deck || "File one-line dispatches. The night editor sets the front page.";
  const date = new Date(ed?.created_at || Date.now()).toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" }).toUpperCase();
  const fc = ed?.factcheck?.claims_checked ? `FACT-CHECKED · ${ed.factcheck.claims_checked} CLAIMS AGAINST THE WIRE` : "SET FROM THE TEAM'S OWN DISPATCHES";
  const body = String(ed?.content?.lead?.body?.join(" ") || "").slice(0, 420);
  const half = body.lastIndexOf(" ", Math.floor(body.length / 2));
  const inner = el("div", { width: 1088, height: 560, display: "flex", flexDirection: "column", color: ink, fontFamily: "Caslon" },
    el("div", { display: "flex", justifyContent: "center", fontFamily: "Black", fontSize: name.length > 22 ? 78 : 96, lineHeight: 1 }, name),
    el("div", { display: "flex", justifyContent: "space-between", fontFamily: "Mono", fontSize: 18, letterSpacing: 2, borderTop: `2px solid ${ink}`, borderBottom: `5px double ${ink}`, padding: "8px 0", marginTop: 16 },
      el("span", {}, ed ? `VOL. I · NO. ${ed.number}` : "VOL. I"), el("span", {}, date), el("span", {}, "PRICE: ONE STANDUP")),
    el("div", { display: "flex", fontFamily: "Mono", fontSize: 18, color: red, letterSpacing: 3, marginTop: 30 }, "TOP STORY"),
    el("div", { display: "flex", fontSize: headline.length > 48 ? 64 : 76, lineHeight: 1.04, marginTop: 8, letterSpacing: -1 }, headline),
    el("div", { display: "flex", fontSize: 28, lineHeight: 1.25, marginTop: 14, color: "#3a342b" }, deck.slice(0, 150)),
    body.length > 160 ? el("div", { display: "flex", marginTop: 18, fontSize: 19, lineHeight: 1.35, color: "#2b2720", overflow: "hidden", maxHeight: 104 },
      el("div", { display: "flex", width: "50%", paddingRight: 18 }, body.slice(0, half)),
      el("div", { display: "flex", width: "50%", paddingLeft: 18, borderLeft: "1px solid #2b272088" }, body.slice(half + 1) + "…")) : el("div", { display: "flex" }, ""),
    el("div", { display: "flex", marginTop: "auto", justifyContent: "space-between", fontFamily: "Mono", fontSize: 18, borderTop: `1px solid ${ink}`, paddingTop: 12 },
      el("span", { color: red }, fc), el("span", {}, "standup-press.netlify.app")));
  const tree = el("div", { width: 1200, height: 630, display: "flex", alignItems: "center", justifyContent: "center", background: "#f2ecdc" }, inner);
  const svg = await satori(tree as any, { width: 1200, height: 630, fonts });
  const png = new Resvg(svg, { fitTo: { mode: "width", value: 1200 } }).render().asPng();
  return new Response(png, { headers: { "content-type": "image/png", "cache-control": m[2] === "latest" ? "public, max-age=300" : "public, max-age=31536000, immutable" } });
};

export const config: Config = { path: "/og/*" };
