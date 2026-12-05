// ============================================================================
// setupfix.ts — where each of Home's "Before the first application" items is
// put right (the first beta tester, 5 Dec 2026: "Confirm your information"
// linked to Settings, and they got lost). Every item a precondition of START
// still lists (journey.ts startPreconditions: its key and one missing phrase)
// goes straight to the one thing that resolves it, answerable on Home where it
// can be, never a generic page:
//
//   the two U.S. questions        a dialog with exactly those two questions
//   name, email, phone            a dialog with the contact fields
//   home city and state           a dialog with city and state (or remote only)
//   a resume                      a dialog with the resume upload
//   Gmail (or the wrong mailbox)  Google's consent page, back to Home
//   a job title                   Eligible Roles (/roles), where titles are chosen
//   facts assumed for the person  the Questions page (/review), where they are
//   the owner's approval          nothing to press: it is the owner's
//
// Pure: the mapping only. The step it rests on is the onboarding's own
// (onboardflow.ts stepForMissing), so Home and the review step agree.
// ============================================================================

import { stepForMissing } from "@/lib/onboardflow";

export type SetupFix =
  | { kind: "dialog"; what: "work_auth" | "contact" | "home" | "resume"; action: string }
  | { kind: "gmail"; action: string }
  | { kind: "link"; to: "/roles" | "/review"; action: string };

/** The exact fix for one missing thing START is held to, or null where the person has none to make. */
export function setupFixFor(key: string, missing: string): SetupFix | null {
  switch (stepForMissing(key, missing)) {
    case "work_auth":
      return { kind: "dialog", what: "work_auth", action: "Answer now" };
    case "contact":
      return { kind: "dialog", what: "contact", action: "Add now" };
    case "home":
      return { kind: "dialog", what: "home", action: "Add now" };
    case "resume":
      return { kind: "dialog", what: "resume", action: "Upload" };
    case "gmail":
      return { kind: "gmail", action: "Connect Gmail" };
    case "search_mode":
      return { kind: "link", to: "/roles", action: "Choose titles" };
    case "foundation":
      return { kind: "link", to: "/review", action: "Confirm" };
    default:
      return null;
  }
}
