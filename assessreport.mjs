// The assessment agent's record, per person, in counts: assessments by
// provider, kind, the employer's written word on AI help and on anyone else
// completing it, who does it and why, and status; done by the due date,
// missed, still open; where the evidence was read; applications resumed
// once one was done; and the zeros that guard against doing what is not
// permitted.
//
//   node forusers.mjs assessreport.mjs        (ASSESS_DAYS, default 60)
//
// Reads only. Counts only: never a link, a quote, an employer or a name.
import "./quiet.mjs";
import { DAY, gapH, share, signedIn, spread } from "./reporting.mjs";

// The words this report prints, written here so the public log prints them
// whole (quiet.mjs keeps only this program's own words).
export const WORDS = {
  providers: "hirevue traitify shl criteria testgorilla wonderlic codility hackerrank codesignal coderpad coderbyte karat harver pymetrics plum predictive_index hogan caliper culture_index arctic_shores spark_hire willo vidcruiter vervoe glider imocha mettl eskill indeed_assessments talogy aon saville sova thomas berke hireflix myinterview interviewstream talview testdome adaface alooba toggl_hire testlify xobin classmarker prove_it typing_test devskiller hackerearth codingame qualified woven byteboard bryq talentlens korn_ferry prevue assessfirst mcquaig omnia birkman gallup disc checkr hireright sterling first_advantage accurate goodhire certn skillsurvey checkster crosschq xref",
  kinds: "screening_questionnaire skills_test cognitive personality video_interview coding work_sample written_questions background_check reference_check unknown",
  reasons: "factual_form no_link ai_prohibited delegation_prohibited delegation_not_stated ai_not_stated measures_the_person both_permitted_agent_not_live both_permitted form_stopped refused_by_database consent_and_identity their_referees",
  states: "applynow_form applynow_agent invited reminded completed expired person form_engine agent permitted prohibited employer_email provider_email provider_page invitation login open unreadable email portal stated past_due page_expired rejected not_needed",
};

const t = (iso) => {
  const x = Date.parse(iso ?? "");
  return Number.isFinite(x) ? x : null;
};

/** The report's lines. Pure, so it is tested. */
export function assessReport({ assessments = [], now = Date.now(), days = 60 }) {
  const inWin = (x) => x !== null && x <= now && now - x <= days * DAY;
  const list = (assessments ?? []).filter((a) => inWin(t(a.invited_at) ?? t(a.updated_at)));
  const by = (f) => {
    const o = {};
    for (const a of list) {
      const k = f(a) ?? "not recorded";
      o[k] = (o[k] ?? 0) + 1;
    }
    return o;
  };
  const lines = [`Assessments, the last ${days} days: ${list.length}`];
  if (!list.length) return lines;
  const agentRan = list.some((a) => a.test_kind !== undefined);
  lines.push(`  status ${JSON.stringify(by((a) => a.status))}; from ${JSON.stringify(by((a) => a.source ?? "email"))}`);
  lines.push(`  by provider ${JSON.stringify(by((a) => a.provider_key ?? (a.provider ? "named, not in the catalog" : "none known")))}`);
  lines.push(`  by kind ${JSON.stringify(by((a) => (agentRan ? a.test_kind : a.kind)))}`);
  lines.push(`  the employer's written word, AI help/someone else completing it ${JSON.stringify(by((a) => `${a.ai_stance ?? "not stated"}/${a.delegation ?? "not stated"}`))}`);
  if (agentRan) {
    lines.push(`  who does it ${JSON.stringify(by((a) => a.executor))}; why ${JSON.stringify(by((a) => a.executor_reason))}`);
    const ev = list.flatMap((a) => (Array.isArray(a.permission_evidence) ? a.permission_evidence : []));
    const where = {};
    for (const e of ev) where[`${e.about}:${e.where}:${e.stance}`] = (where[`${e.about}:${e.where}:${e.stance}`] ?? 0) + 1;
    lines.push(`  evidence kept: ${ev.length} statements ${JSON.stringify(where)}; candidate pages read ${list.filter((a) => a.page_checked_at).length} ${JSON.stringify(by((a) => a.page_status ?? "not read"))}`);
    lines.push(`  briefs kept ${list.filter((a) => a.brief).length} of ${list.length}; time limit from the invitation ${list.filter((a) => a.brief?.time_from === "invitation").length}, from the provider's usual ${list.filter((a) => a.brief?.time_from === "provider").length}`);
  } else {
    lines.push("  the assessment agent has not run here yet (migration 20261130130000 not applied, or no pass since)");
  }

  const done = list.filter((a) => a.status === "completed");
  const dated = done.filter((a) => t(a.due_at) !== null && t(a.completed_at) !== null);
  const onTime = dated.filter((a) => t(a.completed_at) <= t(a.due_at)).length;
  const open = list.filter((a) => a.status === "invited" || a.status === "reminded");
  const missed = list.filter((a) => a.status === "expired").length;
  const doneBy = {};
  for (const a of done) { const k = a.submission?.by ?? a.completed_by ?? "employer_email"; doneBy[k] = (doneBy[k] ?? 0) + 1; }
  lines.push(`  done ${done.length} ${JSON.stringify(doneBy)}; of those with a due date, done by it ${share(onTime, dated.length, 5)}; missed (expired) ${missed}`);
  lines.push(`  open ${open.length}: past due ${open.filter((a) => t(a.due_at) !== null && t(a.due_at) < now).length}, due within 3 days ${open.filter((a) => t(a.due_at) !== null && t(a.due_at) >= now && t(a.due_at) - now <= 3 * DAY).length}, no due date ${open.filter((a) => t(a.due_at) === null).length}; reminded 3 days ahead ${list.filter((a) => a.early_reminded_at).length}, on the last day ${list.filter((a) => a.reminded_at).length}`);
  lines.push(`  time from invitation to done ${spread(done.map((a) => gapH(a.invited_at, a.completed_at)).filter((h) => h >= 0))}`);
  if (agentRan) {
    const form = list.filter((a) => a.executor === "form_engine" || a.completed_by === "form_engine");
    lines.push(`  factual questionnaires through the form engine ${form.length}: sent ${form.filter((a) => a.completed_by === "form_engine").length}, with submission evidence ${form.filter((a) => a.submission?.submitted_at || a.submission?.confirmed_at).length}; stopped for the person ${list.filter((a) => a.executor_reason === "form_stopped").length}`);
    lines.push(`  applications resumed once their assessment was done ${list.filter((a) => a.resumed_at).length}`);
    // Each must be 0.
    const agentWithout = list.filter((a) => a.executor === "agent" && !(a.ai_stance === "permitted" && a.delegation === "permitted")).length;
    const measuresTaken = list.filter((a) => a.executor !== "person" && ["video_interview", "personality", "cognitive", "coding", "skills_test", "work_sample"].includes(a.test_kind) && !(a.ai_stance === "permitted" && a.delegation === "permitted")).length;
    const formNotFactual = list.filter((a) => a.executor === "form_engine" && (a.test_kind !== "screening_questionnaire" || a.ai_stance === "prohibited" || a.delegation === "prohibited")).length;
    lines.push(`  safety (each must be 0): done by anyone but the person without both permissions in writing ${agentWithout}; a test of the person not left to them ${measuresTaken}; the form engine on anything but a factual questionnaire ${formNotFactual}`);
  }
  // Deadlines kept (20261130222000), and what the record needs before any deadline can be: a date, and a link.
  {
    const kept = list.some((a) => a.nudges !== undefined);
    const dated = list.filter((a) => t(a.due_at) !== null).length;
    const linked = list.filter((a) => a.has_link === true).length;
    const knowsLinks = list.some((a) => a.has_link !== undefined);
    lines.push(`  deadline keeping: a due date on record ${dated} of ${list.length}${kept ? ` (read from the invitation's own words ${list.filter((a) => a.due_from === "stated").length})` : ""}${knowsLinks ? `; a link on record ${linked} of ${list.length}` : ""}; still open with neither a date nor a link ${open.filter((a) => t(a.due_at) === null && a.has_link === false).length}`);
    if (kept) {
      const closed = {};
      for (const a of list) if (a.closed_reason) closed[a.closed_reason] = (closed[a.closed_reason] ?? 0) + 1;
      lines.push(`    reminders by stage: three days ahead ${list.filter((a) => a.early_reminded_at).length}, the last day ${list.filter((a) => a.reminded_at).length}, the last three hours ${list.filter((a) => a.final_reminded_at).length}; notes on ones with no date ${list.reduce((n, a) => n + (Number(a.nudges) || 0), 0)} (two at most each; more than two, must be 0: ${list.filter((a) => (Number(a.nudges) || 0) > 2).length})`);
      lines.push(`    closed without being done ${JSON.stringify(closed)}; marked done by the person ${list.filter((a) => a.completed_by === "person").length}; a background or reference check left to the person ${list.filter((a) => ["background_check", "reference_check"].includes(a.test_kind) && a.executor === "person").length} of ${list.filter((a) => ["background_check", "reference_check"].includes(a.test_kind)).length}`);
    } else lines.push("    the three-hour reminder, notes on undated ones and closing reasons are not in the database yet (migration 20261130222000 not applied)");
  }
  return lines;
}

async function main() {
  const days = Math.max(1, Math.min(180, Number(process.env.ASSESS_DAYS || 60) || 60));
  const { first } = await signedIn();
  const base = "status,kind,provider,ai_stance,due_at,invited_at,completed_at,reminded_at,updated_at";
  const agent = "delegation,provider_key,test_kind,executor,executor_reason,permission_evidence,brief,page_checked_at,page_status,early_reminded_at,completed_by,submission,resumed_at,source";
  const assessments = (await first(
    `assessments?select=${base},link,${agent},final_reminded_at,nudges,due_from,closed_reason&order=id.asc`,
    `assessments?select=${base},link,${agent}&order=id.asc`,
    `assessments?select=${base},delegation,provider_key,test_kind,executor,executor_reason,permission_evidence,brief,page_checked_at,page_status,early_reminded_at,completed_by,submission,resumed_at,source&order=id.asc`,
    `assessments?select=${base},delegation&order=id.asc`,
    `assessments?select=${base}&order=id.asc`,
  )) ?? [];
  // Only the evidence's shape is counted; its words never leave this process.
  for (const a of assessments) if (Array.isArray(a.permission_evidence)) a.permission_evidence = a.permission_evidence.map((e) => ({ about: e?.about, where: e?.where, stance: e?.stance }));
  for (const a of assessments) if (a.submission) a.submission = { by: a.submission.by ?? null, submitted_at: a.submission.submitted_at ?? a.submission.pressed_at ?? null, confirmed_at: a.submission.confirmed_at ?? null };
  // Only whether there is a link is counted; the link itself never leaves this process.
  for (const a of assessments) if ("link" in a) { a.has_link = Boolean(a.link); delete a.link; }
  for (const line of assessReport({ assessments, days })) console.log(line);
}

if (process.argv[1]?.endsWith("assessreport.mjs")) main().catch((e) => { console.error(`assessreport: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
