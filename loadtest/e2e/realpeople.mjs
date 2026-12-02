// The three people the realistic ordinary form (realform.mjs) is certified with, as SQL over the seeded rows
// (seed.mjs), for a database with the review's record (supabase/migrations 20261129110000 on):
//
//   confirmed  every fact the form asks is on file and confirmed in the review, with the two statements the
//              prior-employment and relatives questions are answered under; a street address, one job of work
//              history. Everything on the form is the record's: sent once.
//   fresh      as a person stands straight after sign-up: no review mark, the sensitive facts not on file
//              (20261203120500), no statement. Nothing on the form's second page is theirs yet: parked, each
//              question named whole, nothing guessed, Submit never pressed.
//   partly     as the owner stood on 2 Dec 2026: work authorization and sponsorship confirmed; age and relocation
//              at the columns' former defaults, never confirmed; no statement.
//
// Written with the triggers off (session_replication_role = replica), as what each person said earlier: nothing
// is for the database to release on its own. Made-up people only.
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
export const uidOf = (i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`;
export const KINDS = ["confirmed", "fresh", "partly"];
/** What the confirmed person's record holds, as the form must be sent with it (person i, 0-based). */
export const recordOf = (i) => ({
  first_name: "Person", last_name: "Synthetic", email: `person${i + 1}@example.test`, phone: `555010${String(1000 + i).slice(-4)}`,
  street: `${i + 1} Example Avenue`, city: "Edison", state: "New Jersey", postal_code: "08817", country: "United States",
  employer: "Example Retail", job_title: "Store Associate", start_year: "2021", school: "Example High School", degree: "High School Diploma or GED", graduation_year: "2019",
  authorized: "Yes", sponsor: "No", prior: "No", age: "Yes", relatives: "No", relocate: "No", both: "Yes",
});
const mark = (i, item, value) => `insert into public.review_marks (user_id, item, state, value, at) values (${q(uidOf(i))}, ${q(item)}, 'confirmed', ${q(value)}, now()) on conflict (user_id, item) do update set state = 'confirmed', value = excluded.value, at = excluded.at;`;

/** SQL making person i one of KINDS. */
export function personSql(i, kind) {
  const who = `user_id = ${q(uidOf(i))}`;
  const out = [`delete from public.review_marks where ${who};`];
  const history = `insert into public.experience (user_id, company, title, location, start_date, end_date, details) values (${q(uidOf(i))}, 'Example Retail', 'Store Associate', 'Edison, NJ', '2021', 'Present', 'Served customers and kept the floor stocked.');`;
  if (kind === "confirmed") {
    out.push(`update public.profile set address = ${q(recordOf(i).street)}, work_authorized = 'Yes', needs_sponsorship = 'No', over_18 = 'Yes', can_background_check = 'Yes', willing_to_relocate = 'No', citizenship = 'United States' where ${who};`, history);
    for (const [f, v] of [["work_authorized", "Yes"], ["needs_sponsorship", "No"], ["over_18", "Yes"], ["can_background_check", "Yes"], ["willing_to_relocate", "No"], ["country", "United States"]]) out.push(mark(i, `fact:${f}`, v));
    out.push(mark(i, "statement:resume_complete", "Yes"), mark(i, "statement:relatives", "No"));
  } else if (kind === "fresh") {
    out.push(`update public.profile set address = ${q(recordOf(i).street)}, work_authorized = null, needs_sponsorship = null, over_18 = null, can_background_check = null, willing_to_relocate = null, citizenship = null where ${who};`, history);
  } else {
    out.push(`update public.profile set address = ${q(recordOf(i).street)}, work_authorized = 'Yes', needs_sponsorship = 'No', over_18 = 'Yes', can_background_check = 'Yes', willing_to_relocate = 'No', citizenship = null where ${who};`, history);
    out.push(mark(i, "fact:work_authorized", "Yes"), mark(i, "fact:needs_sponsorship", "No"));
  }
  return out.join("\n");
}

/** SQL for people 0..n-1, each the kind `kindOf(i)` names. */
export function peopleSql(n, kindOf = () => "confirmed") {
  // The ordinary postings' employer as the realistic form names it (realform.mjs realCompany): the posting's record and its page agree.
  const employers = "update public.jobs set company = 'Northfield Supply ' || substring(url from 'apply/([0-9]+)$') where url ~ 'apply/[0-9]+$';";
  return ["set session_replication_role = replica;", ...Array.from({ length: n }, (_, i) => personSql(i, kindOf(i))), employers, "set session_replication_role = origin;"].join("\n");
}
