/**
 * "I don't have a resume — build one for me" (owner, 5 Dec 2026: an 18-year-old with two part-time jobs and no
 * resume could not get past onboarding's resume step). A plain one-page resume written from what the person
 * entered: their name and contact details, a short summary, each job with its lines (as they kept them in
 * "Expand this job"), school, and skills. Nothing is added that they did not enter or keep; the summary only names
 * their own titles, employers and the skills those jobs show. The person sees and can edit the text before it is
 * saved (resume-builder.tsx). Pure.
 */
import { familyOf, GENERAL } from "@/lib/rolelibrary";

export type BuildRole = { company: string; title: string; location?: string | null; start_date?: string | null; end_date?: string | null; details?: string | null };
export type BuildProfile = { full_name?: string | null; email?: string | null; phone?: string | null; city?: string | null; state?: string | null; linkedin_url?: string | null };

const clean = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim();
const listed = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const aOf = (t: string) => `${/^[aeiou]/i.test(t) ? "an" : "a"} ${t}`;

/** The skills the person's jobs show, the most common first, with any they typed themselves. */
export function skillsFor(roles: BuildRole[], typed = ""): string[] {
  const count = new Map<string, number>();
  for (const r of roles) {
    const { family } = familyOf({ title: r.title, company: r.company, details: r.details ?? "" });
    for (const s of family === GENERAL ? GENERAL.skills : family.skills) count.set(s, (count.get(s) ?? 0) + 1);
  }
  const own = typed.split(/[,;\n]/).map(clean).filter(Boolean);
  const ranked = [...count.entries()].sort((a, b) => b[1] - a[1]).map(([s]) => s);
  const seen = new Set<string>();
  return [...own, ...ranked].filter((s) => { const k = s.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 10);
}

/** Two sentences about the person from their own jobs: who they have worked as, and what they are good at. */
export function summaryFor(roles: BuildRole[], skills: string[]): string {
  const jobs = roles.filter((r) => clean(r.title) && clean(r.company)).slice(0, 2).map((r) => `${aOf(clean(r.title))} at ${clean(r.company)}`);
  const top = skills.slice(0, 3).map((s) => s.toLowerCase().replace(/\bpos\b/g, "POS"));
  const first = jobs.length ? `Dependable, hard-working team member with experience as ${listed(jobs)}.` : "Dependable, hard-working team member ready to learn and contribute.";
  const second = top.length ? ` Strong in ${listed(top)}, and ready to bring the same effort to a new role.` : "";
  return first + second;
}

const dates = (r: BuildRole) => {
  const s = clean(r.start_date);
  const e = clean(r.end_date) || (s ? "Present" : "");
  return s ? `${s} – ${e}` : e;
};

/**
 * The resume as text: the same plain layout an uploaded resume is read as (name, contact line, sections in capitals),
 * so everything downstream (tailoring, the one-page writer, answers) reads it as it reads any other. Roles most
 * recent first as entered. Returns "" where there is nothing to build from (no job and no school).
 */
export function composeResume({ profile, roles, school = "", skills: typedSkills = "" }: { profile: BuildProfile; roles: BuildRole[]; school?: string; skills?: string }): string {
  const jobs = roles.filter((r) => clean(r.title) || clean(r.company));
  if (!jobs.length && !clean(school)) return "";
  const name = clean(profile.full_name) || "Your Name";
  const place = [clean(profile.city), clean(profile.state)].filter(Boolean).join(", ");
  const contact = [place, clean(profile.phone), clean(profile.email), clean(profile.linkedin_url)].filter(Boolean).join(" | ");
  const skills = skillsFor(jobs, typedSkills);
  const out: string[] = [name];
  if (contact) out.push(contact);
  out.push("", "SUMMARY", summaryFor(jobs, skills));
  if (jobs.length) {
    out.push("", "EXPERIENCE");
    for (const r of jobs) {
      const head = [clean(r.title), [clean(r.company), clean(r.location)].filter(Boolean).join(", ")].filter(Boolean).join(" — ");
      out.push(head);
      const d = dates(r);
      if (d) out.push(d);
      const lines = String(r.details ?? "").split(/\n+/).map((l) => clean(l).replace(/^[-•*·]\s*/, "")).filter(Boolean);
      for (const l of lines) out.push(`- ${l.replace(/[.;]+$/, "")}`);
      out.push("");
    }
    if (out[out.length - 1] === "") out.pop();
  }
  if (clean(school)) out.push("", "EDUCATION", clean(school));
  if (skills.length) out.push("", "SKILLS", skills.join(", "));
  return out.join("\n").trim();
}
