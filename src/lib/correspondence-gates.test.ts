import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

// What goes to an employer unasked, beside replies, each behind two switches
// the person holds: a follow-up note needs their follow-up switch and their
// autopilot; a call needs calls switched on and their autopilot. Both are
// checked before anything leaves, in the code that sends it.
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

describe("follow-up notes and calls go only with autopilot and their own switch", () => {
  it("a follow-up note: both switches before the note is sent to the employer", () => {
    const src = read("../routes/api/public/email/outreach.ts");
    const followUp = src.indexOf("profile?.follow_up !== true");
    const autopilot = src.indexOf("profile?.autopilot !== true");
    // The first send is the preview to the person's own mailbox; the note to the employer comes after the claim.
    const toEmployer = src.indexOf('.from("outreach").insert(fields("sending"');
    expect(followUp).toBeGreaterThan(0);
    expect(autopilot).toBeGreaterThan(followUp);
    expect(toEmployer).toBeGreaterThan(autopilot);
    expect(src.lastIndexOf("sendWithAttachment(supabaseAdmin, {")).toBeGreaterThan(toEmployer);
  });

  it("a call: both switches before anyone is phoned", () => {
    const src = read("./dial.server.ts");
    const gate = src.indexOf(
      "if (profile.calls_enabled !== true || profile.autopilot !== true) return",
    );
    const call = src.indexOf('"/twilio/outbound-call"');
    expect(gate).toBeGreaterThan(0);
    expect(call).toBeGreaterThan(gate);
  });
});
