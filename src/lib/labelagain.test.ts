import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { onceAsked } from "./labelagain";
// The engine's own (the panel's copy is held to it word for word).
// @ts-expect-error -- the engine's own JavaScript, read as it is
const engine = await import("../../labelagain.mjs");
const engineOnceAsked = engine.onceAsked as (label: unknown) => string;

describe("the panel reads a label said twice once, as the engine does", () => {
  it("every production wording, and the shapes the engine's unit checks name", () => {
    const qs = readFileSync("loadtest/heldout/production/wordings-2026-12-02.txt", "utf8")
      .split("\n")
      .filter((l) => l.startsWith("backlog wording ["))
      .map((l) => l.replace(/^backlog wording \[[^\]]*\] on \d+: /, ""));
    const more = [
      "Will you require sponsorship? The field Will you require sponsorship? is required",
      "Will you now or in the future require sponsorship for employment visa status? Will you now or in the future require for visa status?",
      "Do you have a CDL? question_35522267003",
      "Are you 18? Are you not 18?",
      "Have you worked for Acme Parts? If so, when?",
      // asr/rec9: production's doubled labels of the sponsorship pair (masked shapes), with and without the examples.
      "will you now or in the future require the company to file, transfer, and/or sponsor an immigration case for employment visa status (e.g., h-1b visa status)? will you now or in the future require the company to file, transfer, and/or for visa status (e.g., h-1b visa status)?",
      "will you now or in the future require the company to file, transfer, and/or sponsor an immigration case for employment visa status? will you now or in the future require the company to file, transfer, and/or for visa status (e.g., h-1b visa status)?",
      "will you now or in the future require the company to file, transfer, and/or sponsor an immigration case for employment visa status (e.g., h-1b visa status)? select... will you now or in the future require the company to file, transfer, and/or for visa status (e.g., h-1b visa status)?",
      "will you now or in the future require the company to file, transfer, and/or sponsor an immigration case for employment visa status (e.g., h-1b visa status)? will you now or in the future require the company to file, transfer, and/or for visa status (e.g., h-1b visa status)? the field will you now or in the future require th",
      "will you now or in the future require sponsorship for employment visa status (e.g., h-1b visa status)? will you now or in the future require for visa status (e.g., h-1b visa status)?",
      "will you now or in the future require sponsorship for employment visa status? will you now or in the future require for visa status (e.g., h-1b visa status)?",
    ];
    for (const q of [...qs, ...more]) expect([q, onceAsked(q)]).toEqual([q, engineOnceAsked(q)]);
  });
  it("the sponsorship question said again without its emphasised words is one question", () => {
    expect(
      onceAsked(
        "will you now or in the future require sponsorship for employment visa status? will you now or in the future require for visa status?",
      ),
    ).toBe("will you now or in the future require sponsorship for employment visa status?");
  });
});
