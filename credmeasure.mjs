// gen/assess: how many queued and parked postings the license/credential gate
// (credgate.mjs) would newly set aside, by credential family and status, for
// each person against their own record. Reads only; counts only (never a
// title, an employer or a word of the record).
//
//   node forusers.mjs credmeasure.mjs        (CREDMEASURE_LIMIT postings per status, default 2000)
import "./quiet.mjs";
import { signedIn } from "./reporting.mjs";
import { confirmedLicences, credentialCounts, recordText } from "./credgate.mjs";

export const WORDS = { families: "rn lpn np cna pharmacist pharmacy_tech pt ot slp rt cma phleb emt dental_hyg rad_tech pa social_work cdl", statuses: "queued needs_help review new", sources: "title text" };

async function main() {
  const limit = Math.max(100, Math.min(10000, Number(process.env.CREDMEASURE_LIMIT || 2000) || 2000));
  const { all, rows } = await signedIn();
  const [profile] = (await rows("profile?select=resume_text,target_role&limit=1")) ?? [];
  const roles = (await rows("experience?select=title,details&limit=40")) ?? [];
  // The same record the round's gate reads (apply.mjs): resume, target role, roles entered, confirmed license answers.
  const confirmed = confirmedLicences((await rows("answers?select=q_key,question,answer&confirmed=eq.true&limit=1000")) ?? []);
  const record = recordText({ profile: profile ?? {}, roles, confirmed });
  const jobs = [];
  for (const status of ["queued", "needs_help", "review"]) {
    const got = (await all(`jobs?select=id,title,status,description:full_description&status=eq.${status}&order=id.desc`, limit)) ?? [];
    jobs.push(...got.slice(0, limit));
  }
  const c = credentialCounts(jobs, record);
  console.log(`credential gate (credgate.mjs), measured on this person's queued, parked and review postings: ${c.postings} read; newly set aside ${c.excluded}`);
  console.log(`  by credential ${JSON.stringify(c.by_family)}; by status ${JSON.stringify(c.by_status)}; required by the title ${c.by_source.title}, by the posting's words ${c.by_source.text}`);
  console.log(`  record read: resume ${profile?.resume_text ? "yes" : "no"}, roles ${roles.length}, confirmed licence answers ${confirmed.length}`);
}

if (process.argv[1]?.endsWith("credmeasure.mjs")) main().catch((e) => { console.error(`credmeasure: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
