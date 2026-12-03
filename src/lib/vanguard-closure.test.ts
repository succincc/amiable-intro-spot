import { describe, expect, it } from "vitest";
import { localScore } from "./score.server";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const engine = (name: string): Promise<any> => import(/* @vite-ignore */ `../../${name}.mjs`);
const roles = [{ company: "Example Retail", title: "Shift Coordinator", start_date: "2020-01", end_date: "2024-01", details: "Supervised employees. Trained employees. Managed client acquisition. Built Power BI dashboards." }];
const context = { roles, profile: { resume_text: "PROFESSIONAL EXPERIENCE\nShift Coordinator | Example Retail\nJan 2020 - Jan 2024\nSupervised employees. Trained employees. Managed client acquisition. Built Power BI dashboards." } };

describe("Vanguard final closure: production-equivalent facts", () => {
  for (const competency of ["leadership", "coaching", "business development", "data analysis"]) {
    it(`derives ${competency} from roles[].details`, async () => {
      const k = await engine("knowledge");
      expect(k.knowledgeAnswer(`Do you have ${competency} experience?`, ["Yes", "No"], context).answer).toBe("Yes");
    });
  }
  it("also uses the original resume without an experience bank", async () => {
    const k = await engine("knowledge");
    expect(k.knowledgeAnswer("Do you have coaching experience?", ["Yes", "No"], { profile: context.profile }).answer).toBe("Yes");
  });
  for (const question of ["Do you have Power BI and SQL experience?", "Do you have Power BI and Tableau experience?", "Do you have leadership and nursing experience?", "Do you have data analysis experience in aerospace?", "Do you have at least 5 years of data analysis experience?", "Do you have no leadership experience?"]) {
    it(`does not overclaim: ${question}`, async () => {
      const k = await engine("knowledge");
      expect(k.knowledgeAnswer(question, ["Yes", "No"], context).answer).toBeNull();
    });
  }
  it("counts dated supervision duties even without a management title", async () => {
    const r = await engine("resolveall");
    const interval = r.roleYears({ kind: "management" }, roles, {}, new Date("2026-12-03"));
    expect(interval.lo).toBe(4);
    expect(r.yearsAnswer("Do you have at least 4 years of management experience?", ["Yes", "No"], interval)).toBe("Yes");
    expect(r.yearsAnswer("Do you have at least 5 years of management experience?", ["Yes", "No"], interval)).toBeNull();
  });
  it("does not turn provider scheduling or payroll into employee supervision", async () => {
    const r = await engine("resolveall");
    expect(r.roleYears({ kind: "management" }, [{ ...roles[0], title: "Medical Office Administrator", details: "Managed scheduling for six providers and processed payroll." }], {}, new Date("2026-12-03"))).toBeNull();
  });
  it("does not conflate substring employers or parents with subsidiaries", async () => {
    const a = await engine("affiliations");
    const p = await engine("answerpath");
    const standing = a.affiliationsOf("unsure other: Example Technologies Inc.");
    expect(a.relativeAt("Example Technologies Corporation", standing, p.sameFirm)?.answer).toBe("Yes");
    expect(a.relativeAt("Example Technologies Research", standing, p.sameFirm)).toBeNull();
    expect(a.relativeAt("Example Services", standing, p.sameFirm)).toBeNull();
  });
  it("recognizes former-employee and family-member wording without changing the standing fact", async () => {
    const p = await engine("answerpath");
    expect(p.priorEmploymentStrict("Are you a former employee of Example Retail?", "Example Retail")).not.toBeNull();
    expect(p.asksRelatives("Is any member of your family employed at Example Retail?", "Example Retail")).toBe(true);
    expect(p.asksRelatives("Has any family member ever been employed at Example Retail?", "Example Retail")).toBe(false);
  });
  it("requires actual resolution, and never resumes a Gmail-confirmed application", async () => {
    const a = await engine("activation");
    const job = { status: "needs_help", help_reason: "incomplete", submitted_at: null };
    expect(a.classifyApplicationRecovery(job).recoverable).toBe(false);
    expect(a.classifyApplicationRecovery(job, { answerable: true }).recoverable).toBe(true);
    expect(a.classifyApplicationRecovery({ ...job, confirm_state: "confirmed" }, { answerable: true }).recoverable).toBe(false);
  });
  it("unions Gmail receipts, existing confirmation, and application evidence without double counting", async () => {
    const a = await engine("activation");
    const funnel = a.computeConversionFunnel([{ id: "a", status: "applied" }, { id: "b", status: "applied", confirm_state: "confirmed" }, { id: "c", status: "applied" }, { id: "d", status: "applied" }], { evidenceJobIds: ["a"], emails: [{ job_id: "a", kind: "acknowledgement" }, { job_id: "c", kind: "acknowledgement" }] });
    expect(funnel.status_applied).toBe(4);
    expect(funnel.evidence_verified).toBe(3);
  });
  it("preserves an ingested job through the existing free scorer, resume generator and resolver", async () => {
    const a = await engine("activation");
    const tailor = await engine("tailor");
    const resolver = await engine("resolveall");
    const row = a.toJobQueueRow({ title: "Shift Coordinator", company: "Example Retail", url: "https://example.com/jobs/1", apply_url: "https://example.com/jobs/1", ats: "greenhouse", description: roles[0]?.details });
    expect(row.status).toBe("new");
    expect(localScore(context.profile.resume_text, row, ["Shift Coordinator"]).score).toBe(10);
    const resume = tailor.standardResume(context.profile.resume_text, { full_name: "Example Applicant", email: "fixture@example.com" });
    expect(resume).toBeTruthy();
    expect(resolver.resolveQuestion("Do you have leadership experience?", ["Yes", "No"], context).answer).toBe("Yes");
  });
});