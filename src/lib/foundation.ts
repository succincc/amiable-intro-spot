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
