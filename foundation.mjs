/**
 * foundation.mjs: the foundational facts (Operation Assurance, agent QZERO, owner's directive of 3 Dec 2026).
 *
 * A one-time statement, fact, standing answer, preference or profile entry the person has not given generates the
 * same question on many postings. This lists, per person, every such item the Resolve All pass still waits on, with:
 *   postings     the parked postings it is on
 *   alone        those it alone holds (answering it releases them, nothing else asked)
 *   inOrder      answered in the greedy order (consolidate), the postings it frees at its turn
 *   hypothesis   where a likely answer can be tried without asking (a statement's usual word, a held fact's former
 *                default, a standing answer's "Yes"): the pass read again with it, counted only: items it would
 *                settle, postings then wholly settled, and those the release guards would let go. NEVER written,
 *                never an answer: the person's own word is what is used, whichever it is.
 * Universal: it is computed from each person's own pass, for every approved member. Pure.
 */
import { FACT_DEFAULTS, STATEMENTS } from "./factgate.mjs";
import { STANDING } from "./standing.mjs";
import { whatIf } from "./qzero.mjs";
import { historyWithExceptions } from "./history.mjs";

export const ONE_TIME = /^(statement|fact|standing|selfid|profile|availability):[a-z_0-9]+$/;

const STATEMENT_LABEL = {
  resume_complete: "My work history lists every employer I have worked for (as an employee, contractor, consultant, temporary or contingent worker, or intern)",
  relatives: "Relatives or household members at employers, as far as I know",
  other_citizenship: "Citizenship of other countries",
  licences_complete: "My licences and certifications are all on my profile",
};

/** The person's label for a one-time item (never a wording of any employer's). */
export function foundationLabel(ask) {
  const [kind, id] = String(ask ?? "").split(":");
  if (kind === "statement") return STATEMENTS[id]?.label ?? STATEMENT_LABEL[id] ?? id.replace(/_/g, " ");
  if (kind === "standing") return STANDING[id]?.label ?? id.replace(/_/g, " ");
  if (kind === "fact") return `Confirm: ${id.replace(/_/g, " ")}`;
  if (kind === "availability") return "When can you work? (days, times, hours a week, weekends, travel)";
  if (kind === "selfid") return `Voluntary self-identification: ${id.replace(/_/g, " ")}`;
  if (kind === "profile" && id === "date_of_birth") return "Your date of birth (optional; kept private; never typed into a form: used only to answer age questions yes or no, or by age range)";
  if (kind === "profile") return `Profile: ${id.replace(/_/g, " ")}`;
  return ask;
}

/**
 * The value tried for an item without asking, and how it is put into the pass's context; null where none is tried
 * (a text, a profile entry, citizenship, availability, self-identification). Counted only.
 */
export function hypothesisFor(ask) {
  const [kind, id] = String(ask ?? "").split(":");
  const now = new Date().toISOString();
  if (kind === "statement") {
    const value = id === "resume_complete" || id === "licences_complete" ? "Yes" : "No";
    return { value, patch: (ctx) => ({ ...ctx, profile: { ...(ctx.profile ?? {}), statements: { ...(ctx.profile?.statements ?? {}), [id]: value } }, at: { ...(ctx.at ?? {}), [id]: now } }) };
  }
  if (kind === "fact" && Object.hasOwn(FACT_DEFAULTS, id)) {
    const value = FACT_DEFAULTS[id];
    return { value, patch: (ctx) => ({ ...ctx, profile: { ...(ctx.profile ?? {}), [id]: value }, facts: { ...(ctx.facts ?? {}), [id]: value } }) };
  }
  if (kind === "standing" && STANDING[id]) {
    const k = STANDING[id].kind;
    // Question Zero 2.0: the lists of employers where people the person knows work (affiliations.mjs, contacts.mjs):
    // tried as "none" (none that they know of), counted only.
    const LISTS = new Set(["relative_employers", "relative_former_employers", "contact_employers", "unlisted_employers"]);
    const value = k === "yesno" || k === "ack" ? "Yes" : k === "number" ? "50" : LISTS.has(id) ? "none" : null;
    if (!value) return null;
    return { value, patch: (ctx) => ({ ...ctx, profile: { ...(ctx.profile ?? {}), standing_answers: { ...(ctx.profile?.standing_answers ?? {}), [id]: { value, at: now } } } }) };
  }
  return null;
}

/**
 * The foundational items of one pass. `remaining` and `order`: consolidate's. With `plans`, `ctx`, `resolvePosting`
 * and `mayRelease` (the pass's own), each hypothesis is tried on the postings that wait on that item, within
 * `budgetMs` in all. Sorted by the postings it would release (hypothesis, else alone), then by postings. Pure.
 */
export function foundation(remaining = [], order = [], o = {}) {
  const at = new Map((order ?? []).map((x, i) => [x.ask, { i, frees: x.frees }]));
  const t0 = Date.now();
  const budget = o.budgetMs ?? 120_000;
  const out = [];
  const one = (remaining ?? []).filter((e) => ONE_TIME.test(String(e.ask ?? "")));
  // Question Zero 2.0 (history.mjs): the prior-employment questions (asked as statement:resume_complete) are settled by
  // the complete history WITH its exceptions too: offered, and tried as "none", where that statement is not a Yes and
  // the history is not yet confirmed that way.
  {
    const rc = one.find((e) => e.ask === "statement:resume_complete");
    const own = o.ctx?.profile?.standing_answers?.unlisted_employers;
    // Owner's decision of 5 Dec 2026: "none" is assumed until the person says otherwise (history.mjs), so it is offered
    // only where neither their answer nor the default confirms the history.
    if (rc && o.ctx?.profile?.statements?.resume_complete !== "Yes" && !String(own?.value ?? "").trim() && !historyWithExceptions(o.ctx?.profile ?? {}) && !one.some((e) => e.ask === "standing:unlisted_employers"))
      one.unshift({ ...rc, ask: "standing:unlisted_employers" });
  }
  let tryLeft = one.filter((e) => hypothesisFor(e.ask) && !answeredAlready(e.ask, o.ctx)).length;
  for (const e of one) {
    const said = answeredAlready(e.ask, o.ctx);
    // A statement the person has answered and still asked: their answer does not settle it for each employer (a "Yes"
    // to a restrictive agreement says nothing of this employer's): theirs per employer, never on the confirm list.
    const f = { ask: e.ask, label: foundationLabel(e.ask), postings: e.postings ?? 0, alone: e.freesAlone ?? 0, inOrder: at.get(e.ask)?.frees ?? 0, hypothesis: null, answered: said, tried: "none" };
    const h = said ? null : hypothesisFor(e.ask);
    if (h && o.plans && o.resolvePosting && o.mayRelease) {
      // A fair share of what is left of the budget for each item still to try (the first never takes it all).
      const share = Math.max(0, (budget - (Date.now() - t0)) / Math.max(1, tryLeft));
      tryLeft--;
      if (share > 0) {
        const on = new Set(e.jobIds ?? []);
        const mine = o.plans.filter(({ job, plan }) => on.has(job.id) || (plan?.items ?? []).some((i) => i.source === "person" && i.ask === e.ask));
        const w = whatIf(mine, o.ctx ?? {}, h.patch, o.resolvePosting, o.mayRelease, share);
        f.hypothesis = { value: h.value, items: w.items, settled: w.settled, releasable: w.releasable, partial: w.read < w.postings, read: w.read, of: w.postings };
        f.tried = "yes";
      } else f.tried = "budget";
    }
    out.push(f);
  }
  const rank = (f) => (f.answered ? -1 : f.hypothesis?.releasable ?? f.alone);
  // The complete history with its exceptions first (the owner's request): it settles the largest family of questions.
  const first = (f) => (f.ask === "standing:unlisted_employers" && !f.answered ? 1 : 0);
  return out.sort((a, b) => first(b) - first(a) || rank(b) - rank(a) || b.postings - a.postings);
}

/** The log's lines for one person (counts and the engine's own labels of one-time items only). */
/** Whether the person has already answered this one-time item (a statement, a held fact confirmed). */
export function answeredAlready(ask, ctx = {}) {
  const [kind, id] = String(ask ?? "").split(":");
  if (kind === "statement") return Boolean(ctx?.profile?.statements?.[id]);
  return false;
}

export function foundationLines(list = [], cap = 25) {
  const out = [`question zero foundation: one-time items the pass waits on ${list.length}; tried without asking (counted only, never written) ${list.filter((f) => f.hypothesis).length}`];
  list.slice(0, cap).forEach((f, n) => {
    const h = f.hypothesis;
    out.push(`question zero foundation ${n + 1}: ${f.ask} on ${f.postings} posting(s); releases alone ${f.alone}, in order ${f.inOrder}${f.answered ? "; ANSWERED already: the answer given does not settle it per employer (the person's, per employer)" : h ? `; if answered "${h.value}": ${h.partial ? `AT LEAST (read ${h.read} of ${h.of} postings within the time budget) ` : ""}items settled ${h.items}, postings wholly settled ${h.settled}, releasable ${h.releasable}` : f.tried === "budget" ? "; not tried (time budget)" : "; no answer tried (the person's word only)"}`);
  });
  return out;
}

/** The pass's stored copy (resolve_passes.detail.foundation): short, the panel's list. */
// (resolve_passes.detail is held to 16 kB: twenty items, labels cut at 160 characters.)
export const foundationKept = (list = []) => list.filter((f) => !f.answered).slice(0, 20).map((f) => ({ ask: f.ask, label: String(f.label).slice(0, 160), postings: f.postings, alone: f.alone, in_order: f.inOrder, value: f.hypothesis?.value ?? null, releasable: f.hypothesis?.releasable ?? null, settled: f.hypothesis?.settled ?? null, partial: Boolean(f.hypothesis?.partial) }));
