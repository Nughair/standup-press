import type { Config } from "@netlify/functions";
import { db, SAMPLE } from "../lib/core.mts";

// Keeps the public sample paper tidy for the next visitor: once it has been quiet for 30 minutes,
// visitor editions and dispatches are cleared and a fresh morning's wire is laid out. Scratch demo papers expire after a day.
export const FRESH_WIRE: [string, string, string][] = [
  ["Ada Okafor", "shipped", "Sheffield text bookings are live: one reminder a day, about 4p each. Forty plot holders signed up before lunch."],
  ["Priya Raman", "doing", "Third proof of the woodcut hollyhock for the spring poster. The second one looked like a cabbage."],
  ["Jun Watanabe", "blocked", "Need someone in Bristol to test the gate QR codes in daylight before we print 300 of them."],
  ["Tomás Reyes", "kudos", "Thanks Priya for the cabbage. It made my week."],
  ["Mira Lindqvist", "note", "Office closes on the 23rd. Last paper of the year goes out on the 22nd."],
];
const BASELINE = 23; // editions 1..23 are the permanent sample morgue

export async function resetSample(force = false) {
  const act = await db.sql`SELECT greatest(
      (SELECT max(created_at) FROM dispatches WHERE paper_slug = ${SAMPLE}),
      (SELECT max(created_at) FROM editions WHERE paper_slug = ${SAMPLE})) AS last,
    (SELECT count(*)::int FROM editions WHERE paper_slug = ${SAMPLE} AND number > ${BASELINE}) AS extra,
    (SELECT count(*)::int FROM dispatches WHERE paper_slug = ${SAMPLE} AND edition_id IS NULL) AS pending`;
  const a: any = act[0];
  const quiet = !a.last || Date.now() - new Date(a.last).getTime() > 30 * 60 * 1000;
  const dirty = a.extra > 0 || a.pending !== FRESH_WIRE.length;
  let reset = false;
  if (dirty && (quiet || force)) {
    await db.sql`DELETE FROM editions WHERE paper_slug = ${SAMPLE} AND number > ${BASELINE}`;
    await db.sql`DELETE FROM dispatches WHERE paper_slug = ${SAMPLE} AND edition_id IS NULL`;
    for (const [au, k, b] of FRESH_WIRE) await db.sql`INSERT INTO dispatches (paper_slug, author, kind, body) VALUES (${SAMPLE}, ${au}, ${k}, ${b})`;
    reset = true;
  }
  await db.sql`DELETE FROM papers WHERE scratch AND created_at < now() - interval '1 day'`;
  return { reset, ...a };
}

export default async () => {
  const r = await resetSample();
  console.log("reset-sample", JSON.stringify(r));
};
export const config: Config = { schedule: "*/20 * * * *" };
