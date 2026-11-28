// ============================================================================
// allowance.ts — whose work the shared free model allowance is spent on.
//
// The shared key's free allowance is one pool for everybody, and on a busy
// day it is gone by noon. It is spent only on people the system is applying
// for: a person whose autopilot is on. Somebody whose autopilot is off still
// has postings found, placed and scored, by the free local scorer, and an
// interview request is still answered with the plain reply written without
// a model; their own key, where they have saved one, is theirs to spend.
// (Owner's decision, 28 Nov.)
// ============================================================================

/** May this person's work be done on the shared key? Only while their autopilot is on. */
export function mayUseShared(profile: { autopilot?: unknown } | null | undefined): boolean {
  return profile?.autopilot === true;
}

/** The key to write with: theirs if they saved one, the shared one only while autopilot is on, else none. */
export function keyFor(
  profile: { autopilot?: unknown } | null | undefined,
  own: string | null | undefined,
  shared: string | null | undefined,
): string {
  const mine = String(own ?? "").trim();
  if (mine) return mine;
  return mayUseShared(profile) ? String(shared ?? "").trim() : "";
}
