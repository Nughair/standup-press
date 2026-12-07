// Standup Press — tiny vanilla front end. Every string from the wire is inserted as text, never HTML.
const app = document.getElementById("app");
const nav = document.getElementById("nav");

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
const svg = (tag, attrs = {}, ...kids) => {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  kids.flat(Infinity).forEach((k) => k != null && el.append(k instanceof Node ? k : document.createTextNode(String(k))));
  return el;
};

async function api(path, opts = {}) {
  const res = await fetch(`/api/${path}`, { headers: { "content-type": "application/json" }, ...opts });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

const fmtDate = (iso, opts = { weekday: "long", year: "numeric", month: "long", day: "numeric" }) =>
  new Date(iso).toLocaleDateString("en-US", opts);
const roman = (n) => { const m = [[1000,"M"],[900,"CM"],[500,"D"],[400,"CD"],[100,"C"],[90,"XC"],[50,"L"],[40,"XL"],[10,"X"],[9,"IX"],[5,"V"],[4,"IV"],[1,"I"]]; let s = ""; for (const [v, r] of m) while (n >= v) { s += r; n -= v; } return s; };
const KIND_LABEL = { shipped: "Shipped", doing: "In progress", blocked: "Blocked", kudos: "Kudos", note: "Note" };

const remember = (paper) => {
  const list = JSON.parse(localStorage.getItem("papers") || "[]").filter((p) => p.slug !== paper.slug);
  list.unshift({ slug: paper.slug, name: paper.name });
  localStorage.setItem("papers", JSON.stringify(list.slice(0, 8)));
};

function setNav(links) {
  nav.replaceChildren(...links.map(([label, href, cur]) => h("a", { href, "aria-current": cur ? "page" : null }, label)));
}

/* ---------------- the press: streams the newsroom at work ---------------- */
async function goToPress(slug) {
  const log = h("ol", { class: "ticker", "aria-live": "polite" });
  const overlay = h("div", { class: "press", role: "dialog", "aria-modal": "true", "aria-label": "Going to press" }, h("div", { class: "press-in" },
    h("p", { class: "press-title" }, "Stop the presses"),
    h("div", { class: "roll", "aria-hidden": "true" }, Array.from({ length: 7 }, () => h("div", { class: "line" }))),
    log));
  document.body.append(overlay);
  const say = (text, cls) => { log.querySelectorAll("li.now").forEach((li) => li.classList.remove("now")); log.append(h("li", { class: `now ${cls || ""}` }, text)); };
  say("Copy goes down to the night desk");
  try {
    const res = await fetch(`/api/papers/${slug}/press`, { method: "POST", headers: { accept: "application/x-ndjson" } });
    if (!res.ok || !res.body) { const d = await res.json().catch(() => ({})); throw new Error(d.error || "The press jammed."); }
    const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = "", edition = null;
    for (;;) {
      const { value, done } = await reader.read(); if (done) break;
      buf += dec.decode(value, { stream: true });
      let i; while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1); if (!line.trim()) continue;
        const ev = JSON.parse(line);
        if (ev.stage === "error") throw new Error(ev.error);
        if (ev.stage === "done") edition = ev.edition; else say(ev.text, ev.stage);
      }
    }
    if (!edition) throw new Error("The press jammed. Please try again.");
    say("Folded. Here is your paper", "done");
    await new Promise((r) => setTimeout(r, 900));
    return edition;
  } finally { overlay.remove(); }
}

/* ---------------- masthead ---------------- */
function masthead({ name, motto, left, right, date, number, extra }) {
  return [
    h("div", { class: "mast" },
      h("div", { class: "ear" }, left),
      h("h1", { class: "title inked" }, name),
      h("div", { class: "ear right" }, right)),
    motto ? h("p", { class: "motto" }, `“${motto}”`) : null,
    h("div", { class: "dateline" },
      h("span", {}, number ? `Vol. I · No. ${number}` : "Vol. I"),
      h("span", {}, date),
      h("span", {}, extra || "Price: one standup")),
  ];
}

/* ---------------- by-the-numbers engraving ---------------- */
function numbers(stats) {
  const keys = ["shipped", "doing", "blocked", "kudos", "note"];
  const max = Math.max(1, ...keys.map((k) => stats[k] || 0));
  const W = 240, rowH = 24;
  const g = svg("svg", { viewBox: `0 0 ${W} ${keys.length * rowH + 6}`, role: "img", "aria-label": keys.map((k) => `${stats[k] || 0} ${KIND_LABEL[k]}`).join(", ") },
    svg("defs", {}, svg("pattern", { id: "hatch", width: "4", height: "4", patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" },
      svg("line", { x1: "0", y1: "0", x2: "0", y2: "4", stroke: "#171512", "stroke-width": "1.6" }))),
    keys.map((k, i) => {
      const w = Math.round(((stats[k] || 0) / max) * 120);
      const y = i * rowH + 4;
      return [
        svg("text", { x: "0", y: y + 14, "font-family": "Courier Prime, monospace", "font-size": "11" }, KIND_LABEL[k]),
        svg("rect", { x: "86", y: y + 3, width: Math.max(w, 1), height: "13", fill: k === "blocked" ? "#a8231b" : "url(#hatch)", stroke: "#171512", "stroke-width": ".8" }),
        svg("text", { x: 92 + Math.max(w, 1), y: y + 14, "font-family": "Libre Caslon Text, serif", "font-size": "12" }, stats[k] || 0),
      ];
    }));
  return h("div", { class: "box numbers" }, h("h4", {}, "By the Numbers"), g,
    stats.reporters?.length ? h("p", { class: "byline", style: "text-align:center;margin-top:.4rem" }, `Reporting: ${stats.reporters.join(", ")}`) : null);
}

/* ---------------- a front page ---------------- */
function frontPage(paper, ed) {
  const c = ed.content;
  const side = h("aside", { class: "side" },
    c.weather?.summary ? h("div", { class: "box weather" }, h("h4", {}, "Office Weather"), c.weather.summary,
      h("div", { class: "hl" }, h("span", {}, `High: ${c.weather.high}`), h("span", {}, `Low: ${c.weather.low}`))) : null,
    c.help_wanted?.length ? h("div", { class: "box" }, h("h4", {}, "Help Wanted"),
      c.help_wanted.map((x) => h("div", { class: "classified" }, h("b", {}, x.title || "Wanted"), x.text, x.contact ? h("i", {}, x.contact) : null))) : null,
    c.stats ? numbers(c.stats) : null,
    c.letters?.length ? h("div", { class: "box" }, h("h4", {}, "Letters to the Editor"),
      c.letters.map((l) => h("div", { class: "letter" }, l.text, h("cite", {}, `— ${l.signed}`)))) : null,
    c.quote?.text ? h("div", { class: "box" }, h("h4", {}, "Overheard"),
      h("blockquote", { class: "pull" }, `“${c.quote.text}”`, h("footer", {}, c.quote.who))) : null,
    c.correction ? h("p", { class: "correction" }, h("b", {}, "Correction. "), c.correction) : null,
  );
  return h("article", { class: "sheet fresh" },
    masthead({
      name: paper.name, motto: paper.motto, number: ed.number,
      date: fmtDate(ed.created_at),
      left: [h("b", {}, "Morning Edition"), `${(c.stats?.reporters || []).length || "No"} reporters filing`],
      right: [h("b", {}, "Today"), c.weather?.summary || "Fair"],
    }),
    h("div", { class: "front" },
      h("div", {},
        h("section", { class: "lead" },
          h("div", { class: "kicker" }, "Top Story"),
          h("h2", {}, c.headline),
          c.deck ? h("p", { class: "deck" }, c.deck) : null,
          h("p", { class: "byline" }, c.lead.byline || "From the Wire Desk"),
          h("div", { class: "cols", style: c.lead.body.join(" ").length < 420 ? "columns:1;max-width:38rem" : null }, c.lead.body.map((p) => h("p", {}, p)))),
        c.stories?.length ? h("section", { class: "stories" }, c.stories.map((s) => h("div", { class: "story" },
          s.kicker ? h("div", { class: "kicker" }, s.kicker) : null,
          h("h3", {}, s.headline),
          h("p", { class: "byline" }, s.byline),
          s.body.map((p) => h("p", {}, p))))) : null),
      side),
    factBadge(ed),
    shareRow(paper, ed),
    h("p", { class: "setby" }, ed.set_by === "ai"
      ? `Set by the night editor (${ed.model}) via Netlify AI Gateway from ${countDispatches(c)} dispatches, using only what was filed.`
      : ed.set_by === "archive" ? `From the morgue: ${countDispatches(c)} dispatches, sample data.` : "Set by hand by the compositor; the night editor was out."),
  );
}
function factBadge(ed) {
  const f = ed.factcheck;
  if (!f || !f.claims_checked) return null;
  const corrected = f.verdict === "corrected";
  return h("details", { class: "factcheck" },
    h("summary", {}, h("span", { class: "stamp" }, corrected ? "Fact-checked · corrected" : "Fact-checked"),
      corrected ? ` ${f.claims_checked} claims checked against the wire by ${f.model}; ${f.problems.length} sent back and rewritten before print.`
                : ` All ${f.claims_checked} claims checked against the wire by ${f.model}. Nothing invented.`),
    corrected ? h("ul", {}, f.problems.map((p) => h("li", {}, h("s", {}, p.text), " — ", p.why))) :
      h("p", {}, "A second model, from a different lab, reads the finished page and checks every name, number and outcome against the dispatches before the plates are inked."));
}

function shareRow(paper, ed) {
  const link = `${location.origin}/p/${paper.slug}/${ed.number}`;
  return h("div", { class: "share noprint" },
    h("button", { class: "linkish", type: "button", onclick: async (e) => {
      try { if (navigator.share && matchMedia("(pointer:coarse)").matches) await navigator.share({ title: ed.content.headline, url: link });
            else { await navigator.clipboard.writeText(link); e.target.textContent = "Link copied"; } } catch {}
    } }, "Share this edition"),
    h("a", { class: "linkish", href: `/og/${paper.slug}/${ed.number}.png`, download: `${paper.slug}-no-${ed.number}.png` }, "Download front page (PNG)"),
    h("button", { class: "linkish", type: "button", onclick: () => print() }, "Print / save PDF"));
}

const countDispatches = (c) => ["shipped", "doing", "blocked", "kudos", "note"].reduce((a, k) => a + (c.stats?.[k] || 0), 0);

function emptyFront(paper) {
  return h("article", { class: "sheet" },
    masthead({ name: paper.name, motto: paper.motto, date: fmtDate(new Date().toISOString()),
      left: [h("b", {}, "First Edition"), "Not yet printed"], right: [h("b", {}, "Today"), "Ink drying"] }),
    h("div", { class: "front" },
      h("section", { class: "lead" },
        h("div", { class: "kicker" }, "Notice to Readers"),
        h("h2", {}, "Presses idle as newsroom awaits its first dispatch"),
        h("p", { class: "deck" }, "Below this page sits the wire desk. File what you shipped, what you are on, what is stuck, and who deserves a thank-you."),
        h("div", { class: "cols" },
          h("p", {}, "Share this page's link with your team. Anyone holding it can file. When the wire has enough copy, press the button and the night editor will set the front page: the biggest ship as the lead, blockers in the classifieds, thank-yous as letters."),
          h("p", {}, "Every edition is filed in the morgue, so by December you have a year in print."),
          h("p", {}, "In a hurry? Use “Fill the wire with a sample day” below, then go to press. Or ", h("a", { href: "/p/hollyhock-ledger", "data-link": "" }, "read the sample paper"), " to see a full year."))),
      h("aside", { class: "side" }, h("div", { class: "box" }, h("h4", {}, "Help Wanted"),
        h("div", { class: "classified" }, h("b", {}, "Reporters"), "Small team seeks people who did things yesterday. No experience needed.", h("i", {}, "Apply at the wire desk below"))))));
}

/* ---------------- the wire desk ---------------- */
function deskView(paper, desk, archive, onPrinted) {
  const msg = h("div", { class: "msg", role: "status" });
  const wire = h("ul", { class: "wire" });
  const pressBtn = h("button", { class: "btn red", type: "button" }, "Go to press");
  let items = [...desk];
  const mine = new Set(JSON.parse(sessionStorage.getItem("mine") || "[]"));

  const renderWire = () => {
    wire.replaceChildren(...(items.length ? items.map((d) => h("li", {},
      h("span", { class: `tag ${d.kind}` }, KIND_LABEL[d.kind]),
      h("span", {}, h("b", {}, d.author), " — ", d.body),
      mine.has(d.id) ? h("button", { class: "spike", type: "button", title: "Spike this dispatch", onclick: () => spike(d) }, "spike") : h("span"))) :
      [h("li", { class: "empty" }, "The wire is quiet.")]));
    pressBtn.disabled = !items.length;
    pressBtn.textContent = items.length ? `Go to press · ${items.length} on the wire` : "Go to press";
    sampleBtn.hidden = items.length > 0;
  };
  const spike = async (d) => {
    try { await api(`papers/${paper.slug}/dispatches/${d.id}`, { method: "DELETE" }); items = items.filter((x) => x.id !== d.id); renderWire(); }
    catch (e) { msg.className = "msg err"; msg.textContent = e.message; }
  };

  const form = h("form", { onsubmit: async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const body = { author: fd.get("author"), kind: fd.get("kind"), body: fd.get("body") };
      localStorage.setItem("byline", body.author || "");
      const btn = form.querySelector("button"); btn.disabled = true;
      try {
        const { dispatch } = await api(`papers/${paper.slug}/dispatches`, { method: "POST", body: JSON.stringify(body) });
        items.push(dispatch); mine.add(dispatch.id); sessionStorage.setItem("mine", JSON.stringify([...mine]));
        form.elements.body.value = ""; msg.className = "msg"; msg.textContent = "Filed. It will run in the next edition.";
        renderWire();
      } catch (err) { msg.className = "msg err"; msg.textContent = err.message; }
      btn.disabled = false;
    } },
    h("label", { for: "author" }, "Byline"),
    h("input", { id: "author", name: "author", required: true, maxlength: "40", placeholder: "Your name", value: localStorage.getItem("byline") || "" }),
    h("label", {}, "Kind of dispatch"),
    h("div", { class: "kinds", role: "radiogroup" }, Object.entries(KIND_LABEL).map(([k, label], i) =>
      h("label", {}, h("input", { type: "radio", name: "kind", value: k, checked: i === 0 }), h("span", {}, label)))),
    h("label", { for: "body" }, "The copy"),
    h("textarea", { id: "body", name: "body", required: true, maxlength: "400", placeholder: "Shipped the new invoice export. Finance can finally stop copy-pasting." }),
    h("div", { class: "row" }, h("button", { class: "btn", type: "submit" }, "File dispatch")));

  pressBtn.addEventListener("click", async () => {
    pressBtn.disabled = true;
    try {
      const edition = await goToPress(paper.slug);
      items = []; renderWire(); onPrinted(edition);
    } catch (e) { msg.className = "msg err"; msg.textContent = e.message; pressBtn.disabled = false; }
  });

  const sampleDay = async () => {
    const names = [localStorage.getItem("byline") || "Lena Park", "Sam Achebe", "Noor Haddad"];
    const day = [
      [names[1], "shipped", "Shipped the new onboarding checklist. Three new hires used it this week without asking a single question."],
      [names[0], "doing", "Halfway through moving our reports off the old cron box. Nightly totals now come from the database."],
      [names[2], "blocked", "Can't publish the pricing page until legal signs off the refund wording. Who knows who to ask?"],
      [names[2], "kudos", "Thank you Sam for pairing on the flaky test. It was a timezone, of course."],
      [names[1], "note", "Coffee machine on floor two is fixed. Morale up an estimated 40 percent."],
    ];
    for (const [author, kind, body] of day) {
      try { const { dispatch } = await api(`papers/${paper.slug}/dispatches`, { method: "POST", body: JSON.stringify({ author, kind, body }) }); items.push(dispatch); }
      catch (e) { msg.className = "msg err"; msg.textContent = e.message; break; }
    }
    renderWire();
  };
  const sampleBtn = h("button", { class: "btn ghost", type: "button", onclick: sampleDay }, "Fill the wire with a sample day");
    renderWire();
  const share = location.origin + `/p/${paper.slug}`;
  return h("section", { class: "desk noprint", "aria-label": "Wire desk" },
    h("div", { class: "card" }, h("h3", {}, "The Wire Desk"),
      h("p", { class: "hint" }, "Keep it to a sentence or two. Shipped, in progress, blocked, kudos, or a note for the paper."),
      form, msg),
    h("div", {},
      h("div", { class: "card" }, h("h3", {}, "On the Wire"), wire, h("div", { class: "row" }, pressBtn, sampleBtn)),
      h("div", { class: "card", style: "margin-top:1.2rem" }, h("h3", {}, "The Morgue"), searchBox(paper),
        archive.length ? h("ul", { class: "morgue" }, archive.map((a) => h("li", {},
          h("span", { class: "no" }, `No. ${a.number}`),
          h("a", { href: `/p/${paper.slug}/${a.number}`, "data-link": "" }, a.headline || "Untitled"),
          h("span", { style: "margin-left:auto;white-space:nowrap" }, fmtDate(a.created_at, { month: "short", day: "numeric" }))))) : h("p", { class: "empty" }, "No editions printed yet."),
        h("div", { class: "row" },
          h("a", { class: "btn ghost", href: `/p/${paper.slug}/almanac`, "data-link": "" }, "The Almanac: year in print"),
          h("button", { class: "btn ghost", type: "button", onclick: async (e) => {
            try { await navigator.clipboard.writeText(share); e.target.textContent = "Link copied"; } catch { prompt("Share this link with your team", share); }
          } }, "Copy team link"),
          h("button", { class: "btn ghost", type: "button", onclick: () => print() }, "Print")))));
}

function letterBox(slug, d) {
  const box = h("div", { class: "box letterbox" });
  const total = d.totals.reduce((a, t) => a + t.n, 0);
  const show = (l) => box.replaceChildren(h("h4", {}, "A Letter from the Editor"),
    h("h2", { class: "letter-title" }, l.letter.title),
    h("div", { class: "cols" }, l.letter.body.map((p) => h("p", {}, p)), h("p", { class: "signoff" }, `— ${l.letter.signoff}`)),
    h("p", { class: "setby" }, `Written by the night editor (${l.model}) via Netlify AI Gateway from ${l.dispatch_count} dispatches.`,
      l.dispatch_count !== total ? h("button", { class: "spike", type: "button", onclick: write }, " Ask for a fresh draft") : null));
  const msg = h("p", { class: "msg", role: "status" });
  async function write() {
    box.replaceChildren(h("h4", {}, "A Letter from the Editor"), h("p", { class: "weather" }, "The editor is reading the whole year back. A minute, please."));
    try { const { letter } = await api(`papers/${slug}/almanac/letter?year=${d.year}`, { method: "POST" }); show(letter); }
    catch (e) { box.replaceChildren(h("h4", {}, "A Letter from the Editor"), h("p", { class: "msg err" }, e.message)); }
  }
  if (d.letter) show(d.letter);
  else box.replaceChildren(h("h4", {}, "A Letter from the Editor"),
    h("p", { class: "weather" }, "The editor has not written this year's letter yet."),
    h("div", { class: "row", style: "justify-content:center" }, h("button", { class: "btn", type: "button", onclick: write, disabled: total < 5 }, "Ask the editor to look back on the year")), msg);
  return box;
}

function searchBox(paper) {
  const out = h("ul", { class: "morgue results", "aria-live": "polite" });
  let timer;
  const input = h("input", { type: "search", placeholder: "Search every front page (e.g. Dublin, waitlist)", "aria-label": "Search the morgue",
    oninput: () => { clearTimeout(timer); timer = setTimeout(run, 250); } });
  async function run() {
    const q = input.value.trim();
    if (q.length < 2) return out.replaceChildren();
    try {
      const { results } = await api(`papers/${paper.slug}/search?q=${encodeURIComponent(q)}`);
      out.replaceChildren(...(results.length ? results.map((r) => h("li", { class: "hit" },
        h("span", { class: "no" }, `No. ${r.number}`),
        h("span", {}, h("a", { href: `/p/${paper.slug}/${r.number}`, "data-link": "" }, r.headline),
          h("small", {}, ...String(r.snippet || "").split(/(<<.*?>>)/).map((t) => t.startsWith("<<") ? h("mark", {}, t.slice(2, -2)) : t))))) :
        [h("li", { class: "empty" }, "Nothing in the morgue matches.")]));
    } catch (e) { out.replaceChildren(h("li", { class: "empty" }, e.message)); }
  }
  return h("div", { class: "search" }, input, out);
}

/* ---------------- views ---------------- */
async function paperView(slug, number) {
  app.replaceChildren(h("p", { class: "colophon" }, "Fetching the morning paper…"));
  let data;
  try { data = await api(`papers/${slug}`); } catch (e) { return notFound(e.message); }
  const { paper, desk, archive } = data;
  remember(paper);
  let ed = data.edition;
  if (number) { try { ed = (await api(`papers/${slug}/editions/${number}`)).edition; } catch (e) { return notFound(e.message); } }
  document.title = `${paper.name} · Standup Press`;
  setNav([["Today", `/p/${slug}`, !number], ["Almanac", `/p/${slug}/almanac`], ["Start your own paper", "/"]]);
  const holder = h("div", {}, ed ? frontPage(paper, ed) : emptyFront(paper));
  const note = data.sample ? h("p", { class: "colophon noprint", style: "margin:.4rem auto .2rem" },
    "This is a public sample paper for a fictional team. File a dispatch and go to press; it tidies itself after 30 quiet minutes.") : null;
  const deskEl = deskView(paper, desk, archive, (edition) => {
    holder.replaceChildren(frontPage(paper, edition));
    archive.unshift({ number: edition.number, created_at: edition.created_at, headline: edition.content.headline });
    paperView(slug); // refresh the morgue
  });
  const back = number && data.edition && Number(number) !== data.edition.number
    ? h("p", { class: "colophon noprint", style: "margin:.6rem auto 0" }, `From the morgue: edition No. ${number}. `, h("a", { href: `/p/${slug}`, "data-link": "" }, "Back to today’s paper")) : null;
  app.replaceChildren(...[note, back, holder, deskEl].filter(Boolean));
}

async function almanacView(slug) {
  app.replaceChildren(h("p", { class: "colophon" }, "Pulling the year from the morgue…"));
  let d;
  try { d = await api(`papers/${slug}/almanac`); } catch (e) { return notFound(e.message); }
  setNav([["Today", `/p/${slug}`], ["Almanac", `/p/${slug}/almanac`, true], ["Start your own paper", "/"]]);
  document.title = `The ${d.year} Almanac · ${d.paper.name}`;
  const tot = Object.fromEntries(d.totals.map((t) => [t.kind, t.n]));
  const all = d.totals.reduce((a, t) => a + t.n, 0);
  const maxM = Math.max(1, ...d.months.map((m) => m.n));
  const monthsSvg = svg("svg", { viewBox: "0 0 360 120", role: "img", "aria-label": "Dispatches filed per month" },
    svg("defs", {}, svg("pattern", { id: "hatch2", width: "4", height: "4", patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" },
      svg("line", { x1: "0", y1: "0", x2: "0", y2: "4", stroke: "#171512", "stroke-width": "1.6" }))),
    Array.from({ length: 12 }, (_, i) => {
      const key = `${d.year}-${String(i + 1).padStart(2, "0")}`;
      const m = d.months.find((x) => x.month === key) || { n: 0, shipped: 0 };
      const bh = Math.round((m.n / maxM) * 86), sh = Math.round((m.shipped / maxM) * 86);
      return [
        svg("rect", { x: i * 30 + 4, y: 100 - bh, width: "22", height: Math.max(bh, .5), fill: "none", stroke: "#171512" }),
        svg("rect", { x: i * 30 + 4, y: 100 - sh, width: "22", height: Math.max(sh, 0), fill: "url(#hatch2)" }),
        svg("text", { x: i * 30 + 15, y: "114", "text-anchor": "middle", "font-family": "Courier Prime, monospace", "font-size": "9" }, "JFMAMJJASOND"[i]),
      ];
    }));
  const top = d.people[0];
  const kudosKing = [...d.people].sort((a, b) => b.kudos_given - a.kudos_given)[0];
  app.replaceChildren(h("article", { class: "sheet fresh" },
    masthead({ name: d.paper.name, motto: d.paper.motto, date: `The Almanac for ${d.year}`, extra: `${d.headlines.length} editions bound`,
      left: [h("b", {}, "Year in Print"), `${all} dispatches filed`], right: [h("b", {}, "Shipped"), `${tot.shipped || 0} things, all year`] }),
    letterBox(slug, d),
    h("div", { class: "alm-grid" },
      h("div", { class: "box" }, h("h4", {}, "Shipped"), h("div", { class: "big", style: "text-align:center" }, tot.shipped || 0),
        h("p", { style: "text-align:center;margin:.3rem 0 0" }, `against ${tot.blocked || 0} blockers and ${tot.kudos || 0} thank-yous`)),
      h("div", { class: "box" }, h("h4", {}, "The Year by Month"), monthsSvg, h("p", { class: "byline", style: "text-align:center" }, "Outline: all dispatches · hatched: shipped")),
      h("div", { class: "box" }, h("h4", {}, "Honours"),
        top ? h("p", {}, h("b", {}, "Most prolific correspondent: "), `${top.author}, ${top.filed} dispatches.`) : h("p", { class: "empty" }, "No correspondents yet."),
        kudosKing && kudosKing.kudos_given ? h("p", {}, h("b", {}, "Most generous letter-writer: "), `${kudosKing.author}, ${kudosKing.kudos_given} thank-yous.`) : null,
        d.checks && d.checks.claims ? h("p", {}, h("b", {}, "Fact-checking desk: "), `${d.checks.claims} claims checked against the wire${d.checks.corrected ? `, ${d.checks.corrected} edition${d.checks.corrected > 1 ? "s" : ""} corrected before print` : ""}.`) : null)),
    h("div", { class: "box" }, h("h4", {}, "The Masthead"),
      h("table", { class: "ledger" }, h("thead", {}, h("tr", {}, ["Correspondent", "Filed", "Shipped", "Blocked", "Kudos"].map((t) => h("th", {}, t)))),
        h("tbody", {}, d.people.map((p) => h("tr", {}, h("td", {}, p.author), h("td", {}, p.filed), h("td", {}, p.shipped), h("td", {}, p.blocked), h("td", {}, p.kudos_given)))))),
    h("div", { class: "box" }, h("h4", {}, "Every Front Page This Year"),
      d.headlines.length ? h("ol", { class: "headlines" }, d.headlines.map((x) => h("li", {},
        h("a", { href: `/p/${slug}/${x.number}`, "data-link": "" }, x.headline), " ", h("span", { class: "byline" }, fmtDate(x.created_at, { month: "short", day: "numeric" }))))) : h("p", { class: "empty" }, "Nothing printed yet this year.")),
  ));
}

async function printDemo(e) {
  const btn = e.currentTarget; btn.disabled = true;
  try {
    const { slug } = await api("demo", { method: "POST" });
    await goToPress(slug);
    go(`/p/${slug}`);
  } catch (err) { btn.disabled = false; alert(err.message); }
}

function home() {
  document.title = "Standup Press · your team's standup, printed as a morning paper";
  setNav([["Sample paper", "/p/hollyhock-ledger"], ["Start a paper", "#found"]]);
  const msg = h("div", { class: "msg", role: "status" });
  const form = h("form", { id: "found", onsubmit: async (e) => {
      e.preventDefault();
      const fd = new FormData(form); const btn = form.querySelector("button"); btn.disabled = true;
      try { const { slug } = await api("papers", { method: "POST", body: JSON.stringify({ name: fd.get("name"), motto: fd.get("motto") }) }); go(`/p/${slug}`); }
      catch (err) { msg.className = "msg err"; msg.textContent = err.message; btn.disabled = false; }
    } },
    h("label", { for: "name" }, "Name of the paper"),
    h("input", { id: "name", name: "name", required: true, minlength: "3", maxlength: "48", placeholder: "The Platform Team Gazette" }),
    h("label", { for: "motto" }, "Motto (optional)"),
    h("input", { id: "motto", name: "motto", maxlength: "90", placeholder: "All the merges fit to print" }),
    h("div", { class: "row" }, h("button", { class: "btn", type: "submit" }, "Found the paper")), msg);
  const mine = JSON.parse(localStorage.getItem("papers") || "[]");
  app.replaceChildren(h("article", { class: "sheet hero" },
    masthead({ name: "Standup Press", motto: "All the work that’s fit to print", date: fmtDate(new Date().toISOString()),
      left: [h("b", {}, "Special Edition"), "Est. December 2026"], right: [h("b", {}, "Forecast"), "Fewer meetings, scattered ships"] }),
    h("div", { class: "front" },
      h("section", { class: "lead" },
        h("div", { class: "kicker" }, "Work Tools"),
        h("h2", {}, "Team swaps daily standup for a morning paper, reads it with coffee"),
        h("p", { class: "deck" }, "Dispatches filed through the day are set overnight into a proper front page. Blockers land in the classifieds. Thank-yous become letters to the editor."),
        h("div", { class: "row cta" },
          h("button", { class: "btn red big-cta", type: "button", onclick: printDemo }, "Print a front page now →"),
          h("a", { class: "btn ghost", href: "/p/hollyhock-ledger", "data-link": "" }, "Read the sample paper")),
        h("p", { class: "cta-note" }, "One click: a sample team's day goes to the night editor, a second AI fact-checks it, and the page is printed. About ten seconds."),
        h("p", { class: "byline" }, "From the Wire Desk"),
        h("div", { class: "cols" },
          h("p", {}, "The standup meeting asks fifteen people to listen to fourteen updates that do not concern them. The paper asks nothing. You file a sentence when something happens: shipped, in progress, blocked, or a thank-you to a colleague. Nobody has to be in the same room or the same time zone."),
          h("p", {}, "When the wire has enough copy, anyone presses the button. A night editor working through Netlify AI Gateway reads every dispatch and sets the page: the biggest ship takes the lead, smaller items become stories, anything stuck goes into Help Wanted with the name of who to call. The editor is told to use only what was filed. It may add wit; it may not add facts."),
          h("p", {}, "Every edition is kept in the morgue, which lives in Netlify Database. By December the paper has become something nobody planned to write: a year in print, with an almanac that counts what shipped, what stalled and who said thank you most."))),
      h("aside", { class: "side" },
        h("div", { class: "box exhibit" }, h("h4", {}, "From the Wire to the Page"),
          h("ul", { class: "wire mini" },
            h("li", {}, h("span", { class: "tag" }, "Shipped"), h("span", {}, h("b", {}, "Ada"), " — Invoice export is live.")),
            h("li", {}, h("span", { class: "tag blocked" }, "Blocked"), h("span", {}, h("b", {}, "Jun"), " — Need a yes on the SMS budget.")),
            h("li", {}, h("span", { class: "tag" }, "Kudos"), h("span", {}, h("b", {}, "Mira"), " — Thanks Ada for staying late."))),
          h("div", { class: "arrow" }, "set overnight by the editor ↓"),
          h("div", { class: "mini-page" }, h("b", {}, "Invoice export ships; finance stops pasting"),
            h("span", {}, "Help Wanted: a yes on the SMS budget · Letters: “Thanks, Ada”"))),
        h("div", { class: "box" }, h("h4", {}, "Found a Paper"), h("p", { style: "font-size:.9rem;margin:.1rem 0 .4rem" }, "Free. No account. Share the link with your team."), form),
        h("div", { class: "box" }, h("h4", {}, "Under the Hood"),
          h("p", { class: "hood" }, h("b", {}, "Netlify AI Gateway. "), "Two models from two labs, no API keys: an OpenAI model drafts the page as structured JSON, an Anthropic model fact-checks every claim against the wire, and flagged lines go back for a rewrite. Progress streams live to the press room."),
          h("p", { class: "hood" }, h("b", {}, "Netlify Database. "), "Postgres with migrations: every dispatch, edition and fact-check. Printing is one transaction. The morgue has full-text search; the Almanac is SQL over the year; rate limits live there too.")),
        h("div", { class: "box" }, h("h4", {}, "How It Works"),
          h("ol", { class: "how" }, h("li", {}, "File short dispatches through the day."), h("li", {}, "Go to press. The night editor sets the page."), h("li", {}, "Read it in the morning. Print it if you like."), h("li", {}, "At year end, open the Almanac."))),
        h("div", { class: "box" }, h("h4", {}, "On the Newsstand"),
          h("p", {}, h("a", { href: "/p/hollyhock-ledger", "data-link": "" }, "The Hollyhock Ledger"), ", a sample paper with a full year in the morgue."),
          mine.filter((p) => p.slug !== "hollyhock-ledger").map((p) => h("p", {}, h("a", { href: `/p/${p.slug}`, "data-link": "" }, p.name), " (yours)")))))));
}

function notFound(text) {
  setNav([["Start a paper", "/"]]);
  app.replaceChildren(h("article", { class: "sheet" }, h("div", { class: "lead" }, h("div", { class: "kicker" }, "Erratum"),
    h("h2", {}, "No such paper on the newsstand"), h("p", { class: "deck" }, text || "Check the link, or start your own."),
    h("p", {}, h("a", { href: "/", "data-link": "" }, "Back to the front desk")))));
}

/* ---------------- router ---------------- */
function route() {
  const [, p, slug, sub] = location.pathname.split("/");
  if (p === "p" && slug) {
    if (sub === "almanac") return almanacView(slug);
    return paperView(slug, sub && /^\d+$/.test(sub) ? Number(sub) : undefined);
  }
  return home();
}
function go(path) { history.pushState({}, "", path); route(); scrollTo(0, 0); }
document.addEventListener("click", (e) => {
  const a = e.target.closest("a[data-link], nav a");
  if (!a || a.origin !== location.origin || a.hash && a.pathname === location.pathname) return;
  e.preventDefault(); go(a.pathname);
});
addEventListener("popstate", route);
route();
