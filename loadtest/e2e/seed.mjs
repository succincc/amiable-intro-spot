// Synthetic people for the end-to-end test: N people (the first is the
// owner), each with a complete profile, search settings and a queue of
// postings on the mock portal (some behind a human check, some broken), and
// a password the gateway checks. Writes the gateway's user list and prints
// the SQL to load. Made-up people only; example.test addresses.
import fs from "node:fs";

const N = Number(process.argv[2] || 2);
const PER = Number(process.argv[3] || 4);
const PORTAL = process.env.PORTAL_URL || "http://127.0.0.1:4010";
const out = process.argv[4] || "/tmp/e2e-users.json";
const id = (i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`;
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
/** The synthetic engine login (E2E_ENGINE=1). */
export const ENGINE = { id: "00000000-0000-4000-8000-0000000e9e1e", email: "engine@example.test", password: "synthetic-engine" };

const users = [];
const sql = ["begin;"];
for (let i = 0; i < N; i++) {
  const uid = id(i);
  const email = `person${i + 1}@example.test`;
  users.push({ id: uid, email, password: `synthetic-${i + 1}` });
  sql.push(`insert into auth.users (id, email) values (${q(uid)}, ${q(email)});`);
  if (i === 0) sql.push(`insert into public.app_owner (user_id) values (${q(uid)});`);
  else sql.push(`insert into public.members (user_id, email, full_name, status) values (${q(uid)}, ${q(email)}, ${q(`Person ${i + 1}`)}, 'approved');`);
  const resume = `Person ${i + 1} Synthetic\\n${email} | (555) 010-${String(1000 + i).slice(-4)} | Remote\\n\\nEXPERIENCE\\nStore Associate, Example Retail, 2021 - present\\n- Served customers and kept the floor stocked.\\n\\nEDUCATION\\nHigh School Diploma, Example High School, 2019`;
  sql.push(`insert into public.profile (id, user_id, full_name, email, phone, city, state, country, postal_code, work_authorized, needs_sponsorship, over_18, citizenship, resume_text, autopilot, home_state, tailor_resumes, create_accounts, years_experience, education_level)
    values (1, ${q(uid)}, ${q(`Person ${i + 1} Synthetic`)}, ${q(email)}, ${q(`555-010-${String(1000 + i).slice(-4)}`)}, 'Edison', 'NJ', 'United States', '08817', true, false, true, 'United States', E${q(resume)}, true, 'NJ', false, false, 3, 'High School');`);
  sql.push(`insert into public.search_config (id, user_id, titles, daily_cap, radius_miles, remote_ok, include_remote) values (1, ${q(uid)}, array['Store Associate'], 300, 25, true, true);`);
  for (let k = 0; k < PER; k++) {
    const n = i * 1000 + k;
    const kind = k === PER - 1 && PER > 2 ? "?captcha" : k === PER - 2 && PER > 3 ? "?broken" : "";
    sql.push(`insert into public.jobs (user_id, url, apply_url, title, company, location, remote, description, source, ats, score, status, posted_at, found_at)
      values (${q(uid)}, ${q(`${PORTAL}/apply/${n}${kind}`)}, ${q(`${PORTAL}/apply/${n}${kind}`)}, 'Store Associate', ${q(`Synthetic Employer ${n}`)}, 'Remote', true,
      'Synthetic Employer is hiring a Store Associate. Serve customers, keep the floor stocked. Retail experience preferred.', 'synthetic', 'none', 9, 'queued', now() - interval '1 day', now());`);
  }
}
// E2E_ENGINE=1 (scoped engine credentials, docs/ENGINE-CREDENTIALS.md): one non-person engine login,
// listed in public.engine_identity where the database has it (migration 20261208110000), as the owner provisions it.
if (process.env.E2E_ENGINE === "1") {
  users.push({ id: ENGINE.id, email: ENGINE.email, password: ENGINE.password });
  sql.push(`insert into auth.users (id, email) values (${q(ENGINE.id)}, ${q(ENGINE.email)});`);
  sql.push(`do $$ begin if to_regclass('public.engine_identity') is not null then insert into public.engine_identity (login_id, note) values (${q(ENGINE.id)}, 'e2e engine') on conflict do nothing; end if; end $$;`);
}
sql.push("commit;");
fs.writeFileSync(out, JSON.stringify(users));
process.stdout.write(`${sql.join("\n")}\n`);
