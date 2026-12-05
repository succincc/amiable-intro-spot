import { describe, expect, it } from "vitest";

import { BETA_TEXT, HERITAGE, INTRO_CARDS, INTRO_WELCOME, SIGNATURE, TECHNOLOGIES } from "./brand";

describe("ApplyNow's words about itself (Genesis brief sections 4 to 7)", () => {
  it("keeps the signature and the Beta text exactly", () => {
    expect(SIGNATURE).toBe("Powered by Powerhouse-grade technology.");
    expect(BETA_TEXT).toBe(
      "This app is currently in beta testing. Some bugs may occur. If you experience an issue, please let us know.",
    );
  });
  it("lists the eleven technologies with only the measured facts", () => {
    expect(TECHNOLOGIES.map((t) => t.title)).toEqual([
      "Autonomous Application Engine",
      "Eligible Roles Intelligence",
      "Question Zero",
      "Resume Intelligence",
      "Universal Form Intelligence",
      "NEXUS Connected Intelligence",
      "Shared Employer Intelligence",
      "Continuous Discovery",
      "Assessment Intelligence",
      "Communications Intelligence",
      "ChatGPT plan connection",
    ]);
    const facts = TECHNOLOGIES.filter((t) => t.fact).map((t) => t.key);
    expect(facts).toEqual(["qzero", "resume", "discovery"]);
    expect(TECHNOLOGIES.find((t) => t.key === "qzero")?.fact).toContain(
      "166 tested question cases, 0 wrong answers",
    );
    expect(TECHNOLOGIES.find((t) => t.key === "discovery")?.fact).toContain("8,690");
    expect(TECHNOLOGIES.find((t) => t.key === "chatgpt")?.status).toBe("Waiting on a partner");
  });
  it("shows no multiplier against Advanced DM Bot", () => {
    const all = JSON.stringify({ TECHNOLOGIES, HERITAGE, INTRO_CARDS });
    expect(all).not.toMatch(/\d+\s*(x|×|times)\b/i);
    expect(HERITAGE).toBe(
      "ApplyNow builds on Powerhouse and Advanced DM Bot, our earlier automation work. Where those systems automated conversations, ApplyNow automates the whole path to a job: discovery, applications, employer replies and interviews.",
    );
  });
  it("has six to eight introduction cards ending on START", () => {
    expect(INTRO_CARDS.length).toBeGreaterThanOrEqual(6);
    expect(INTRO_CARDS.length).toBeLessThanOrEqual(8);
    expect(INTRO_CARDS.at(-1)?.title).toContain("START");
  });
  it("opens the introduction with the owner's welcome, word for word (5 Dec 2026)", () => {
    expect(INTRO_WELCOME.title).toBe("Welcome to ApplyNow");
    expect(INTRO_WELCOME.body).toBe(
      "ApplyNow is an advanced bot that is designed to beat the job market, tailor your resume and submit applications for you",
    );
    expect(INTRO_WELCOME.credit).toBe(
      "Designed and engineered entirely by Thomas DeLuca, Powered by Powerhouse-Grade technology",
    );
    expect(INTRO_CARDS.some((c) => c.key === INTRO_WELCOME.key)).toBe(false);
  });
});
