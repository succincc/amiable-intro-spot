import { describe, expect, it } from "vitest";
import { classifyEmail, emailKind, rejectionOf } from "./classify.server";
// @ts-expect-error plain JavaScript modules, no declarations
import { mailCorpus, heldOutCorpus, heldOut2Corpus, LABELS } from "../../loadtest/mail-corpus.mjs";
// @ts-expect-error plain JavaScript modules, no declarations
import { corpusScore, readClass } from "../../mailaudit.mjs";
// @ts-expect-error plain JavaScript modules, no declarations
import { heldOut3Corpus, review4Corpus } from "../../loadtest/mail-corpus3.mjs";
// @ts-expect-error plain JavaScript modules, no declarations
import { heldOut4Corpus } from "../../loadtest/mail-corpus4.mjs";
// @ts-expect-error plain JavaScript modules, no declarations
import { heldOut5Corpus, review5Corpus } from "../../loadtest/mail-corpus5.mjs";
// @ts-expect-error plain JavaScript modules, no declarations
import { heldOut6Corpus } from "../../loadtest/mail-corpus6.mjs";

// The labelled fictional corpus (loadtest/mail-corpus.mjs): 248 messages the
// rules were tuned on, 43 written apart, and a second set of 125 written
// apart after that (both held-out sets have since been used to fix rules, so
// they are regression sets now). Each class is held to its own bar, and the
// errors that matter most are held to none at all.
type Entry = { id: number; label: string; subject: string; body: string };
const lib = { classifyEmail, emailKind };
const all: Entry[] = [
  ...mailCorpus(),
  ...heldOutCorpus(),
  ...heldOut2Corpus(),
  ...heldOut3Corpus(),
  ...review4Corpus(),
  ...heldOut4Corpus(),
  ...heldOut5Corpus(),
  ...review5Corpus(),
  ...heldOut6Corpus(),
];

describe("the mail reader on the labelled corpus", () => {
  it("has 200 or more messages, every class among them, and a second held-out set of 100 or more", () => {
    expect(mailCorpus().length).toBeGreaterThanOrEqual(200);
    expect(heldOut2Corpus().length).toBeGreaterThanOrEqual(100);
    expect(heldOut3Corpus().length).toBeGreaterThanOrEqual(200);
    expect(heldOut4Corpus().length).toBeGreaterThanOrEqual(220);
    expect(heldOut5Corpus().length).toBeGreaterThanOrEqual(120);
    expect(heldOut6Corpus().length).toBeGreaterThanOrEqual(75);
    for (const l of LABELS as string[]) expect(all.some((e) => e.label === l)).toBe(true);
  });

  // Read wrongly on purpose, each for a stated reason; any other misreading fails.
  const KNOWN: Record<number, string> = {
    2083: "a reply in a thread with no hiring word of its own ('could you do Wednesday at 4 instead?')",
    2094: "an assessment reminder naming no hiring word: a bare 'assessment' is also a tax or a property's",
    2099: "a one-time passcode with nothing to say it is a candidate account's: a bank's code is not stored",
    3110: "a thread reply naming only the role ('would 10am on Monday work for a call with our operations manager?'): no hiring word; its conversation files it",
    3113: "a call moved in a thread reply ('could we move our call for QA Tester to Friday?'): no hiring word, as 2083",
    3147: "an assessment reminder naming only the role and the employer, no hiring word: as 2094",
    // Fourth held-out set (H4; first reading 77.9%, fc-mail2.md): what stays misread after its fixes.
    4111: "a drug screen under review naming only the role, no hiring word: as 2094",
    4125: "subject 'Video interview invitation' for a LIVE video interview: the subject reads as a one-way video (an assessment) before the body is asked",
    4148: "a recruiter's first word naming only the role ('I'm looking for a ...'), no hiring word: not stored as hiring mail",
    4169: "a typing test as the next step, naming only the role, no hiring word: as 2094",
    4181: "a candidate account's password reset is filed as an account notice (action needed), not a verification code: no status either way",
    // Fifth held-out set (H5; first reading 85.1%) and fifth review set.
    5063: "a background check started, naming only the role, no hiring word: as 2094",
    5505: "a person hiring a contractor for a kitchen ('would you be interested'): read as a recruiter's first word at low confidence, so filed with no application and never moving a status",
    // Sixth held-out set (H6, apx-rec; first reading 68/75, after its fixes 71/75): quiet classes only, none moves a status.
    6035: "reference checks completed, a decision to follow: no review or timeline phrase the update rules know ('finalize our decision')",
    6036: "'the status of your application ... has changed to In Review': read as a receipt (it acknowledges the application and asks for nothing); no status either way",
    6057: "a work sample task attached with no deadline and no assessment word the rules know ('work sample task')",
    6058: "'your online test ... has not been completed': read as an update with no decision; the assessment's deadline is still read (deadline.ts)",
  };

  it("misreads only the known messages, each for its stated reason", () => {
    const wrong = all
      .filter((e) => readClass(lib, e.subject, e.body).cls !== e.label)
      .map((e) => e.id);
    expect(wrong).toEqual(Object.keys(KNOWN).map(Number));
  });

  it("reads each class right at least 95 times in 100", () => {
    const s = corpusScore(
      lib,
      all.filter((e) => !(e.id in KNOWN)),
    );
    for (const l of LABELS as string[]) {
      const p = s.per[l];
      expect(p.right / p.n, `${l}: ${JSON.stringify(p.as)}`).toBeGreaterThanOrEqual(0.95);
    }
  });

  it("never reads a receipt, an update or an interview as a rejection", () => {
    const wrong = all.filter(
      (e) =>
        ["receipt", "status_update", "interview", "offer", "assessment"].includes(e.label) &&
        ["rejection", "position_closed"].includes(readClass(lib, e.subject, e.body).cls),
    );
    expect(wrong.map((e) => e.id)).toEqual([]);
  });

  it("never misses a definitive rejection", () => {
    const missed = all.filter(
      (e) => e.label === "rejection" && readClass(lib, e.subject, e.body).cls !== "rejection",
    );
    expect(missed.map((e) => e.id)).toEqual([]);
  });
});

describe("rejectionOf", () => {
  it("reads the conditional sentences of a receipt as no decision", () => {
    expect(
      rejectionOf(
        "Application received",
        "Thank you for applying. If we decide not to move forward with your application, we will let you know.",
      ),
    ).toBeNull();
    expect(
      rejectionOf(
        "Thanks",
        "If you are not selected, we will keep your resume on file for future openings.",
      ),
    ).toBeNull();
    expect(
      rejectionOf(
        "Thanks",
        "Only candidates selected for an interview will be contacted. Unsuccessful applicants will not be notified.",
      ),
    ).toBeNull();
  });
  it("finds the decision beside a conditional sentence", () => {
    expect(
      rejectionOf(
        "Update",
        "We regret to inform you that we have decided to pursue other candidates. If your qualifications match a future opening, we will contact you.",
      )?.kind,
    ).toBe("rejection");
  });
  it("tells a withdrawn job from a no to the person", () => {
    expect(
      rejectionOf(
        "Update",
        "Thank you for applying. The position has been cancelled and will not be filled.",
      )?.kind,
    ).toBe("position_closed");
    expect(
      rejectionOf("Update", "Thank you for applying. The position has been filled.")?.kind,
    ).toBe("rejection");
  });
  it("marks a rejection that speaks of an interview held", () => {
    expect(
      rejectionOf(
        "Re: interview",
        "Thank you for interviewing with our team. We have decided to move forward with another candidate.",
      )?.afterInterview,
    ).toBe(true);
  });
  it("does not take a newsletter quoting a rejection, or news of a hire, for one", () => {
    expect(
      rejectionOf(
        "Career tips",
        'How to respond when a company says "we have decided to move forward with other candidates". Read more.',
      ),
    ).toBeNull();
    expect(
      rejectionOf(
        "Meet our VP",
        "We're excited to announce the VP of Sales position has been filled by Jordan Lee.",
      ),
    ).toBeNull();
  });
  it("never reads an offer or an interview invitation worded 'will be extending' as a no", () => {
    expect(
      rejectionOf("Good news", "Hi Sam, we will be extending you an offer for the Analyst role."),
    ).toBeNull();
    expect(
      rejectionOf(
        "Next steps",
        "We will be offering you an interview for the Analyst position next week.",
      ),
    ).toBeNull();
    expect(
      rejectionOf(
        "Update",
        "We will not be extending an invitation to the next stage for the Analyst role.",
      )?.kind,
    ).toBe("rejection");
  });
  it("reads an interview called off with no new time as an update, and one moved to a time as an interview", () => {
    const off = classifyEmail(
      "Tomorrow's phone screen",
      "Hi Sam, unfortunately, we need to cancel tomorrow's phone screen due to an emergency. I'll send new times soon.",
    );
    expect(off.category).toBe("confirmation");
    expect(
      emailKind(
        off.category,
        "Tomorrow's phone screen",
        "Hi Sam, unfortunately, we need to cancel tomorrow's phone screen due to an emergency. I'll send new times soon.",
      ),
    ).toBe("status_update");
    expect(
      classifyEmail(
        "Interview moved",
        "Your interview has been cancelled and rescheduled to Friday at 10 AM. The link is unchanged.",
      ).category,
    ).toBe("interview");
  });
  it("is told by its kind once filed", () => {
    expect(
      emailKind(
        "rejection",
        "Update",
        "The requisition has been cancelled due to a hiring freeze.",
      ),
    ).toBe("position_closed");
    expect(emailKind("confirmation", "Update", "Your application is still under review.")).toBe(
      "status_update",
    );
  });
});
