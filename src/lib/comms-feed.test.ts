import { describe, expect, it, vi } from "vitest";

import { buildFeed, type EmailRow, type JobRow, type NoticeRow } from "./journey";
import { LINKS_MARK } from "./maillinks";

// gmail.server.ts reads Google's token store on import; only its pure reader is wanted here.
vi.mock("@/lib/google.server", () => ({ getAccessToken: async () => null }));
const { extractCode, extractText } = await import("./gmail.server");

const job = (id: string, over: Partial<JobRow> = {}): JobRow => ({ id, title: "Store Associate", company: "Northwind Retail", status: "applied", help_reason: null, applied_at: null, confirm_state: null, confirmed_at: null, updated_at: "2026-11-30T10:00:00Z", url: null, apply_url: null, ...over });
const mail = (id: string, over: Partial<EmailRow> = {}): EmailRow => ({ id, message_id: id, subject: "Interview", category: "interview", reply_state: "none", received_at: "2026-12-01T14:00:00Z", job_id: "j1", ...over });
const notice = (id: string, over: Partial<NoticeRow> = {}): NoticeRow => ({ id, message_id: id, kind: "scheduling_link", asked: "asks you to pick an interview time on their scheduling page", action: "Open the link and pick a time", link: "https://calendly.com/northwind/interview", due_text: null, due_at: null, received_at: "2026-12-01T14:00:00Z", job_id: "j1", ...over });
const base = { questions: { waiting: 2, postings: 3 }, since: "2026-11-20T00:00:00Z", assessments: [] };

describe("the feed with what cannot wait", () => {
  it("puts it first, as one item in place of the message's ordinary one, with the one thing to do and where", () => {
    const feed = buildFeed({ ...base, jobs: [job("j1"), job("j2", { status: "needs_help", help_reason: "captcha", url: "https://jobs.example.test/2" })], emails: [mail("m1"), mail("m2", { subject: "A question", category: "action_needed", job_id: null })], notices: [notice("m1")] });
    expect(feed.items[0]).toMatchObject({ kind: "interview", urgent: true, needsYou: true, title: "Northwind Retail asks you to pick an interview time on their scheduling page", action: "Open the link and pick a time", link: "https://calendly.com/northwind/interview", noticeId: "m1", employer: "Northwind Retail", jobId: "j1" });
    // Once, not also as an ordinary message; everything else as it was.
    expect(feed.items.filter((i) => i.title.includes("pick an interview time") || i.title === "Interview")).toHaveLength(1);
    expect(feed.items.filter((i) => i.urgent)).toHaveLength(1);
    expect(feed.items.map((i) => i.kind).sort()).toEqual(["handoff", "interview", "message", "question"]);
    expect(feed.counts.interview).toBe(1);
  });
  it("among several, the soonest wanted first; a deadline is a message, an offer an offer; a notice whose mail the feed did not read is still shown", () => {
    const feed = buildFeed({
      ...base,
      jobs: [job("j1")],
      emails: [mail("m1"), mail("m2", { category: "action_needed", subject: "Form" })],
      notices: [notice("m1"), notice("m2", { kind: "deadline", asked: "asks for something by a stated time", action: "Read their email and answer it before the time it gives", link: null, due_text: "Friday", due_at: "2026-12-05T04:59:00Z" }), notice("m9", { kind: "offer", asked: "has made you an offer", action: "Read the offer and answer the employer yourself", link: null, job_id: null })],
    });
    const urgent = feed.items.filter((i) => i.urgent);
    expect(urgent.map((i) => [i.kind, i.noticeId])).toEqual([["message", "m2"], ["interview", "m1"], ["offer", "m9"]]);
    expect(urgent[0]).toMatchObject({ action: "Read their email and answer it before the time it gives (by Friday)", link: "/inbox", due: "2026-12-05T04:59:00Z", dueText: "Friday" });
    expect(urgent[2]).toMatchObject({ title: "An employer has made you an offer", employer: null });
    expect(feed.items.slice(0, 3).every((i) => i.urgent)).toBe(true);
  });
  it("with no notices the feed is exactly what it was", () => {
    const input = { ...base, jobs: [job("j1")], emails: [mail("m1"), mail("m2", { category: "action_needed" })] };
    expect(buildFeed({ ...input, notices: [] })).toEqual(buildFeed(input));
    expect(buildFeed(input).items.some((i) => i.urgent)).toBe(false);
    // An assessment's notice is not a second item: the assessment's own record shows it.
    expect(buildFeed({ ...input, notices: [notice("m2", { kind: "assessment" })] }).items.some((i) => i.urgent)).toBe(false);
  });
});

describe("reading a message's body from Gmail", () => {
  const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");
  const html = `<html><body><p>Hello Sam,</p><p>Please complete a short questionnaire.</p><a href="https://careers.northwind-retail.test/q/9f2">Start the questionnaire</a><p><a href="https://northwind-retail.test/unsubscribe">Unsubscribe</a></p></body></html>`;
  it("an HTML-only message keeps the address behind its button, beneath its words", () => {
    const body = extractText({ mimeType: "text/html", body: { data: b64(html) } });
    expect(body.endsWith(`${LINKS_MARK}Start the questionnaire: https://careers.northwind-retail.test/q/9f2`)).toBe(true);
    expect(body.replace(/\s+/g, " ")).toContain("Hello Sam, Please complete a short questionnaire. Start the questionnaire");
    // Its words are there once, as words; the way to leave the list is not kept as a link.
    expect(body.split("https://").length).toBe(2);
  });
  it("a message with a plain part that leaves the address out gets it from the HTML part; one that has it is unchanged", () => {
    const parts = (plain: string) => ({ mimeType: "multipart/alternative", parts: [{ mimeType: "text/plain", body: { data: b64(plain) } }, { mimeType: "text/html", body: { data: b64(html) } }] });
    expect(extractText(parts("Hello Sam,\nPlease complete a short questionnaire."))).toBe(`Hello Sam,\nPlease complete a short questionnaire.${LINKS_MARK}Start the questionnaire: https://careers.northwind-retail.test/q/9f2`);
    const has = "Hello Sam,\nStart here: https://careers.northwind-retail.test/q/9f2";
    expect(extractText(parts(has))).toBe(has);
    expect(extractText({ mimeType: "text/plain", body: { data: b64("Just words.") } })).toBe("Just words.");
  });
  it("a long message is cut in its words, never in its links; a code is read from the words, never from an address", () => {
    const long = extractText({ mimeType: "multipart/alternative", parts: [{ mimeType: "text/plain", body: { data: b64("word ".repeat(6000)) } }, { mimeType: "text/html", body: { data: b64(html) } }] });
    expect(long.length).toBeLessThanOrEqual(20000);
    expect(long.endsWith("Start the questionnaire: https://careers.northwind-retail.test/q/9f2")).toBe(true);
    expect(extractCode(`Your verification code is 482913.${LINKS_MARK}Verify: https://portal.example.test/verify/code/111222`)).toBe("482913");
    expect(extractCode(`Open the link to continue.${LINKS_MARK}Enter code: https://portal.example.test/verify?code=111222`)).toBeNull();
  });
});

describe("the daily summary with what cannot wait", () => {
  it("lists it first, with what is asked, by when and the one thing to do; and is unchanged where there is none", async () => {
    const { composeSummary } = await import("./summary");
    const base = { sent: [], replies: [], stuck: [], ready: 0, review: 0, followUps: 0 };
    const withOne = composeSummary({ ...base, waiting: [{ who: "Northwind Retail", asked: "asks you to pick an interview time on their scheduling page", action: "Open the link and pick a time", due: "Friday", link: "https://calendly.com/northwind/interview" }] });
    expect(withOne.body.startsWith("WAITING ON YOU NOW: 1\n  Northwind Retail asks you to pick an interview time on their scheduling page - by Friday\n    Open the link and pick a time: https://calendly.com/northwind/interview\n")).toBe(true);
    expect(composeSummary({ ...base, waiting: [] }).body).toBe(composeSummary(base).body);
  });
});
