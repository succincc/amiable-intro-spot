import { describe, expect, it } from "vitest";

import {
  composeReply,
  factSentence,
  KIND_COPY,
  neverAlone,
  ownWords,
  proposedTimes,
  readSwitches,
  REPLY_KINDS,
  replyIntent,
  statedWindow,
  windowSlots,
  type Intent,
} from "./replykind";

// Sunday, 29 November 2026, 10:00 in New York.
const NOW = new Date("2026-11-29T15:00:00Z");
const ZONE = "America/New_York";
const FROM = "jordan.lee@northwind-retail.test";

const read = (
  category: string,
  subject: string,
  body: string,
  extra: Record<string, string> = {},
): Intent => replyIntent({ category, subject, body, from_addr: FROM, ...extra }, ZONE, NOW);

// Realistic, made up. Each is what an employer might send; the kind is what
// an automatic reply may answer it as, or null: a draft for the person.
const FIXTURES: Array<{
  name: string;
  category: string;
  subject: string;
  body: string;
  want: string | null;
  mode?: string;
}> = [
  {
    name: "a recruiter asks when the person is free",
    category: "interview",
    subject: "Interview request: Store Associate",
    body: "Hi,\n\nThank you for your application to Northwind Retail. We would like to schedule an interview with you for the Store Associate role. Could you let us know your availability over the next few days?\n\nBest,\nJordan",
    want: "scheduling",
    mode: "propose",
  },
  {
    name: "a recruiter proposes two times",
    category: "interview",
    subject: "Phone screen for Operations Analyst",
    body: "Hi Sam,\n\nThanks for applying. Would Tuesday, December 1 at 10:00 AM or Wednesday, December 2 at 2:00 PM ET work for a 30-minute phone screen with our hiring manager? Let me know which works best.\n\nJordan",
    want: "scheduling",
    mode: "confirm",
  },
  {
    name: "an invitation that says nothing of how or with whom",
    category: "interview",
    subject: "Next steps",
    body: "Hello,\n\nWe would like to invite you to interview for the Barista role. Are you interested?\n\nThanks,\nJordan",
    want: "interview_details",
  },
  {
    name: "a settled time with no format",
    category: "interview",
    subject: "Your interview",
    body: "Hello,\n\nYour interview is scheduled for December 3 at 10:00 AM. See you then.\n\nJordan",
    want: "interview_details",
  },
  {
    name: "a settled video interview with a link and a named interviewer: nothing to ask",
    category: "interview",
    subject: "Interview confirmed",
    body: "Hello,\n\nYour interview with Priya Shah is confirmed for December 3 at 10:00 AM on Zoom: https://zoom.us/j/123456789. See you then.",
    want: null,
  },
  {
    name: "a booking link: the person picks",
    category: "interview",
    subject: "Schedule your interview",
    body: "Hi! We'd like to set up a call. Please pick a time that works for you here: https://calendly.com/northwind-talent/30min",
    want: null,
  },
  {
    name: "a time by weekday alone",
    category: "interview",
    subject: "Quick call",
    body: "Hi, we'd love to chat about the role. Can you do Tuesday at 3pm?",
    want: null,
  },
  {
    name: "a time in a zone this does not read",
    category: "interview",
    subject: "Interview",
    body: "Hi, would December 2 at 3:00 PM BST work for a video call?",
    want: null,
  },
  {
    name: "a weekday that is not the date's",
    category: "interview",
    subject: "Interview",
    body: "Hi, would Monday, December 2 at 3:00 PM work for a call?",
    want: null,
  },
  {
    name: "availability, and references too",
    category: "interview",
    subject: "Interview",
    body: "We would like to schedule an interview. Please send your availability and the contact details of two references.",
    want: null,
  },
  {
    name: "availability, and why they want the job",
    category: "interview",
    subject: "Interview",
    body: "We would like to schedule an interview. What times work for you this week? Also, why are you interested in this position?",
    want: null,
  },
  {
    name: "an offer announced, details to follow",
    category: "offer",
    subject: "Great news",
    body: "Hi Sam,\n\nWe are pleased to extend you an offer for the Analyst position. Our HR team will be in touch with the details.\n\nCongratulations,\nJordan",
    want: "offer_details",
  },
  {
    name: "an offer that asks to be accepted",
    category: "offer",
    subject: "Offer of employment",
    body: "We are pleased to offer you the position of Store Associate. The starting pay is $18.00 per hour and the start date is December 8. Please reply to accept this offer.",
    want: null,
  },
  {
    name: "an offer letter attached to sign",
    category: "offer",
    subject: "Your offer letter",
    body: "Congratulations! Your offer letter is attached. Please review and sign it via DocuSign by Friday.",
    want: null,
  },
  {
    name: "an offer and a question about the start",
    category: "offer",
    subject: "Offer",
    body: "We are pleased to offer you the role. When could you start?",
    want: null,
  },
  {
    name: "two facts asked",
    category: "action_needed",
    subject: "A couple of quick questions",
    body: "Thanks for applying. Before we move ahead: are you legally authorized to work in the United States? Will you now or in the future require sponsorship?",
    want: "verified_facts",
  },
  {
    name: "a fact and pay",
    category: "action_needed",
    subject: "Questions",
    body: "Are you authorized to work in the US? What are your salary expectations for this role?",
    want: null,
  },
  {
    name: "a short screening questionnaire by email, every question a fact on file",
    category: "action_needed",
    subject: "Screening questions for your application",
    body: "Hi, please answer the following screening questions so we can move your application forward:\n1. Are you legally authorized to work in the United States?\n2. Will you now or in the future require visa sponsorship?\n3. Are you at least 18 years of age?\nThank you.",
    want: "verified_facts",
  },
  {
    name: "a screening questionnaire by email with one question that is the person's (experience)",
    category: "action_needed",
    subject: "Screening questions for your application",
    body: "Please answer the following screening questions:\n1. Are you legally authorized to work in the United States?\n2. How many years of experience do you have with Salesforce?\n3. Are you able to pass a background check?",
    want: null,
  },
  {
    name: "a screening questionnaire by email that asks about a conviction",
    category: "action_needed",
    subject: "Pre-screen",
    body: "Two quick questions: Are you authorized to work in the US? Have you ever been convicted of a felony?",
    want: null,
  },
  {
    name: "pay alone",
    category: "other",
    subject: "Info",
    body: "Thanks for your interest. What is your desired pay rate?",
    want: null,
  },
  {
    name: "a check-in",
    category: "other",
    subject: "Checking in",
    body: "Hi, just checking in on your application for the Cashier role. Are you still interested in the position?",
    want: "follow_up",
  },
  {
    name: "asked only to confirm receipt",
    category: "action_needed",
    subject: "Interview materials",
    body: "Hi Sam, attached is our interview preparation guide. Please confirm receipt of this email.\n\nThanks!",
    want: "acknowledge",
  },
  {
    name: "a form to fill in",
    category: "action_needed",
    subject: "Action required",
    body: "Please complete the attached onboarding form and return it within 3 days.",
    want: null,
  },
  {
    name: "bank details (a scam's shape)",
    category: "action_needed",
    subject: "Next step",
    body: "Congratulations, you are hired! Please send your bank account and routing number for direct deposit so we can purchase your equipment.",
    want: null,
  },
  {
    name: "an assessment",
    category: "action_needed",
    subject: "Complete your assessment",
    body: "Please complete the HireVue assessment by December 3. Let us know if you have any questions.",
    want: null,
  },
  {
    name: "a rejection",
    category: "rejection",
    subject: "Your application",
    body: "Unfortunately we have decided to move forward with other candidates. Are you still interested in future roles?",
    want: null,
  },
  {
    name: "receipt and availability asked in one breath",
    category: "interview",
    subject: "Interview",
    body: "Thanks for applying. Please confirm you received this and let us know your availability for a phone screen.",
    want: null,
  },
  {
    name: "a follow-up that asks about something else",
    category: "other",
    subject: "Following up",
    body: "Hi Sam, following up on my last note: did you receive the link we sent?",
    want: null,
  },
  {
    name: "a fact and a second question in one sentence",
    category: "action_needed",
    subject: "Questions",
    body: "Are you authorized to work in the US, and what is your availability to start?",
    want: null,
  },
  {
    name: "a bring-your-ID note with the scheduling",
    category: "interview",
    subject: "Interview",
    body: "We would like to schedule an interview. What times work for you this week? Please also bring a copy of your ID.",
    want: null,
  },
  {
    name: "a no-reply sender",
    category: "interview",
    subject: "Interview request",
    body: "We would like to schedule an interview. Could you let us know your availability?",
    want: null,
  },
];

describe("which kind of reply a message is", () => {
  for (const f of FIXTURES) {
    it(f.name, () => {
      const from = f.name === "a no-reply sender" ? "no-reply@northwind-retail.test" : FROM;
      const i = replyIntent(
        { category: f.category, subject: f.subject, body: f.body, from_addr: from },
        ZONE,
        NOW,
      );
      expect(i.kind, i.why).toBe(f.want);
      if (f.mode && i.kind === "scheduling") expect(i.mode).toBe(f.mode);
    });
  }

  it("reads the two proposed times in the zone the employer named, with the length it said", () => {
    const i = read("interview", "Phone screen", FIXTURES[1]!.body);
    expect(i.kind).toBe("scheduling");
    if (i.kind !== "scheduling" || i.mode !== "confirm") throw new Error("not a confirmation");
    expect(i.proposed.map((p) => p.at.toISOString())).toEqual([
      "2026-12-01T15:00:00.000Z",
      "2026-12-02T19:00:00.000Z",
    ]);
    expect(i.minutes).toBe(30);
    expect(i.format).toBe("phone");
  });

  it("is unsure, and so a draft, where the classifier was unsure", () => {
    expect(
      read("interview", "Interview", "Could you let us know your availability next week?", {
        confidence: "low",
      }).kind,
    ).toBeNull();
  });

  it("reads only the employer's own words, not the conversation quoted under them", () => {
    const body =
      "Thanks, sounds good.\n\nOn Mon, Nov 30, 2026 at 9:00 AM Sam <sam@example.test> wrote:\n> What are your salary expectations?";
    expect(ownWords(body)).toBe("Thanks, sounds good.");
  });

  it("never answers by itself what asks for money, papers, a signature or a decision", () => {
    for (const t of [
      "Please provide your social security number.",
      "Please sign the attached agreement.",
      "Please send us your references.",
      "Please confirm your acceptance of the offer by Friday.",
      "Buy a gift card and send us the code.",
      "What are your salary expectations?",
    ])
      expect(neverAlone(t), t).not.toBeNull();
    expect(neverAlone("Would Tuesday, December 1 at 10:00 AM work?")).toBeNull();
    // A credit union is an employer, not a red flag.
    expect(neverAlone("Thank you for applying to Example Valley Credit Union.")).toBeNull();
  });
});

describe("times an employer proposes", () => {
  it("several times on one day, and a range that says its length", () => {
    const r = proposedTimes(
      "Are you free on December 2 at 10:00 AM or 2:30 PM Pacific Time?",
      ZONE,
      NOW,
    );
    expect(r.ok).toBe(true);
    expect(r.times.map((t) => t.at.toISOString())).toEqual([
      "2026-12-02T18:00:00.000Z",
      "2026-12-02T22:30:00.000Z",
    ]);
    expect(r.times.every((t) => t.zone === "America/Los_Angeles")).toBe(true);
    const n = proposedTimes("Could you do 12/2/2026 at 9:30 am?", ZONE, NOW);
    expect(n.times.map((t) => t.at.toISOString())).toEqual(["2026-12-02T14:30:00.000Z"]);
  });

  it("refuses two zones, a time gone by, and a date that does not exist", () => {
    expect(proposedTimes("December 2 at 10 AM EST or December 3 at 1 PM PST", ZONE, NOW).ok).toBe(
      false,
    );
    // A day gone by with no year is next year's, and that is too far ahead to be sure of.
    expect(
      proposedTimes("Would November 20 at 10 AM work?", ZONE, new Date("2026-11-21T15:00:00Z")).ok,
    ).toBe(false);
    expect(proposedTimes("Would 11/28/2026 at 10 AM work?", ZONE, NOW).ok).toBe(false);
    expect(proposedTimes("Would February 30 at 10 AM work?", ZONE, NOW).ok).toBe(false);
  });

  it("does not take a state's initials for a time zone", () => {
    const r = proposedTimes(
      "Our office is in CT. Would December 2 at 10:00 AM work?",
      ZONE,
      NOW,
    );
    expect(r.ok).toBe(true);
    expect(r.times[0]!.zone).toBe(ZONE);
  });
});

describe("the person's stated availability", () => {
  it("is read only where both ends of the day are written", () => {
    expect(statedWindow("Weekdays between 9am and 5pm")).toEqual({
      from: 540,
      to: 1020,
      days: ["mon", "tue", "wed", "thu", "fri"],
    });
    expect(statedWindow("Mondays and Wednesdays, 10 AM to 3 PM")).toEqual({
      from: 600,
      to: 900,
      days: ["mon", "wed"],
    });
    expect(statedWindow("flexible")).toBeNull();
    expect(statedWindow("after 1pm")).toBeNull();
    expect(statedWindow("")).toBeNull();
  });

  it("is laid over the coming days on the days it names", () => {
    const days = windowSlots({ from: 540, to: 1020, days: ["tue"] }, ZONE, NOW, 14);
    expect(days.map((d) => d.day)).toEqual(["2026-12-01", "2026-12-08"]);
  });
});

describe("verified facts, as answered", () => {
  it("answers only what does not count against the person", () => {
    expect(factSentence("work_authorized", "Yes", "Are you authorized to work in the US?")).toBe(
      "I am authorized to work in the United States.",
    );
    expect(
      factSentence("work_authorized", "No", "Are you authorized to work in the US?"),
    ).toBeNull();
    expect(
      factSentence("work_authorized", "Yes", "Are you authorized to work in Canada?"),
    ).toBeNull();
    expect(factSentence("needs_sponsorship", "No", "sponsorship?")).toBe(
      "I do not require visa sponsorship.",
    );
    expect(factSentence("needs_sponsorship", "Yes", "sponsorship?")).toBeNull();
    expect(factSentence("willing_to_relocate", "No", "relocate?")).toBeNull();
    expect(
      factSentence("earliest_start", "Two weeks after an offer", "when could you start?"),
    ).toBe("I could start two weeks after an offer.");
    expect(factSentence("earliest_start", "Immediately", "when could you start?")).toBe(
      "I could start immediately.",
    );
  });
});

describe("the replies", () => {
  const job = { company: "Northwind Retail", title: "Store Associate" };
  const person = { full_name: "Sam Rivera", phone: "555-0100" };
  const all = [
    composeReply({ kind: "acknowledge" }, job, person),
    composeReply(
      {
        kind: "scheduling",
        mode: "propose",
        offers: [new Date("2026-12-01T15:00:00Z"), new Date("2026-12-01T19:00:00Z")],
        zone: ZONE,
      },
      job,
      person,
    ),
    composeReply(
      {
        kind: "scheduling",
        mode: "confirm",
        at: new Date("2026-12-01T15:00:00Z"),
        zone: ZONE,
        askFormat: true,
      },
      job,
      person,
    ),
    composeReply(
      { kind: "verified_facts", answers: ["I am authorized to work in the United States."] },
      job,
      person,
    ),
    composeReply({ kind: "interview_details", missing: ["format", "who"] }, job, person),
    composeReply({ kind: "follow_up" }, job, person),
    composeReply({ kind: "offer_details" }, job, person),
  ];

  it("are written, signed, and say only fixed things", () => {
    for (const r of all) {
      expect(r).toBeTruthy();
      expect(r).toContain("Sam Rivera");
      expect(r).not.toMatch(/\[|\]|\{|\}/);
      // Never a commitment or a decision on an offer, never a sum.
      expect(r).not.toMatch(/\b(accept|decline|I will be there|guarantee|\$)/i);
    }
    expect(all[1]).toContain("Tuesday, December 1 at 10:00 AM or 2:00 PM (Eastern Time)");
    expect(all[2]).toContain("Tuesday, December 1 at 10:00 AM Eastern Time works for me");
    expect(all[4]).toContain(
      "whether it will be by phone, by video or in person, and how long it will take and who I will be speaking with",
    );
    expect(all[6]).toContain("full offer in writing");
  });

  it("are not written without a name to sign with, or with too few times to choose from", () => {
    expect(composeReply({ kind: "acknowledge" }, job, { full_name: "" })).toBeNull();
    expect(
      composeReply(
        {
          kind: "scheduling",
          mode: "propose",
          offers: [new Date("2026-12-01T15:00:00Z")],
          zone: ZONE,
        },
        job,
        person,
      ),
    ).toBeNull();
  });
});

describe("the switches", () => {
  it("are all off unless plainly on, and each is described", () => {
    expect(Object.values(readSwitches(null)).some(Boolean)).toBe(false);
    expect(readSwitches({ scheduling: true, acknowledge: "true" })).toMatchObject({
      scheduling: true,
      acknowledge: false,
    });
    for (const k of REPLY_KINDS) {
      expect(KIND_COPY[k].title.length).toBeGreaterThan(5);
      expect(KIND_COPY[k].never.length).toBeGreaterThan(0);
    }
  });
});
