import { describe, expect, it } from "vitest";
import { classifyEmail, emailKind, rejectionOf } from "./classify.server";
// @ts-expect-error plain JavaScript modules, no declarations
import { mailCorpus, heldOutCorpus, LABELS } from "../../loadtest/mail-corpus.mjs";
// @ts-expect-error plain JavaScript modules, no declarations
import { corpusScore, readClass } from "../../mailaudit.mjs";

// The labelled fictional corpus (loadtest/mail-corpus.mjs): 229 messages the
// rules were tuned on, and 43 written apart. Each class is held to its own
// bar, and the errors that matter most are held to none at all.
type Entry = { id: number; label: string; subject: string; body: string };
const lib = { classifyEmail, emailKind };
const all: Entry[] = [...mailCorpus(), ...heldOutCorpus()];

describe("the mail reader on the labelled corpus", () => {
  it("has 200 or more messages, every class among them", () => {
    expect(mailCorpus().length).toBeGreaterThanOrEqual(200);
    for (const l of LABELS as string[]) expect(all.some((e) => e.label === l)).toBe(true);
  });

  it("reads each class right at least 95 times in 100", () => {
    const s = corpusScore(lib, all);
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
