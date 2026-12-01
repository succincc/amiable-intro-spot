// "These are all correct — confirm all" (review.functions.ts
// confirmShownFacts) confirms what is on file for several facts at once.
// A sensitive fact (veteran status, disability, gender, race or ethnicity:
// review.ts FACTS `sensitive`) is only ever the person's own answer, given
// one at a time: what is on file for it may be nothing but the column's
// default ("I am not a protected veteran" on a new account, seen on the mock
// stack's setup screen), so a bulk confirmation never includes it. Those
// items stay on the list for the person to answer or skip.
import { FACTS } from "@/lib/review";

/** The items a bulk confirmation may confirm, and the keys it leaves for the person. Pure. */
export function bulkConfirmable<T extends { key: string }>(items: T[]): { confirm: T[]; leftForPerson: string[] } {
  const confirm: T[] = [];
  const leftForPerson: string[] = [];
  for (const i of items) {
    const m = /^fact:([a-z_0-9]+)$/.exec(i.key);
    if (m && FACTS[m[1]!]?.sensitive === true) leftForPerson.push(i.key);
    else confirm.push(i);
  }
  return { confirm, leftForPerson };
}
