// ============================================================================
// foundation.ts: which "Confirm these once" items are shown (foundation.server.ts has the list). Pure and light, so
// Home can tell whether its "Confirm these once" shortcut has anything behind it without loading the card.
// ============================================================================

import type { FoundationItem } from "@/lib/foundation.server";

// Asked on most applications whatever the posting: worth answering even when nothing waits on it today.
const UNIVERSAL = /^(standing|selfid|profile|availability):/;

/** An item is shown when answering it lets something go, or when it is asked everywhere. */
export function foundationShown(item: FoundationItem): boolean {
  return item.releases > 0 || item.universal === true || UNIVERSAL.test(item.ask);
}

/** Whether "Confirm these once" still has something to answer: a shown item not answered since the last pass. */
export function foundationWaiting(items: FoundationItem[]): boolean {
  return items.some((item) => foundationShown(item) && !item.answeredSincePass);
}

/**
 * Onboarding's "questions every application asks" (Linda's report, 5 Dec 2026): the screening questions and the
 * self-identification choices still open there. Continue waits until none is, so none comes up after onboarding.
 */
export function foundationRequiredOpen(items: FoundationItem[]): number {
  return items.filter((i) => /^(standing|selfid):/.test(i.ask) && !OPTIONAL_ASKS.has(i.ask) && foundationShown(i) && !i.answeredSincePass).length;
}

/** Asked once at setup, but never holding Continue (owner, 6 Dec 2026): school dates and the gender for a form with no
 *  way to decline say what a few forms need; a member may leave either. */
export const OPTIONAL_ASKS = new Set(["standing:school_dates", "standing:gender_if_required"]);
