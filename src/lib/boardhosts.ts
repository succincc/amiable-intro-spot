// ============================================================================
// boardhosts.ts — the job boards whose sign-ins are never stored.
//
// LinkedIn, Indeed, ZipRecruiter, Monster and Glassdoor each forbid a program
// from using a person's account (docs/BOARDS.md), so the panel refuses to
// save a sign-in for any of their domains, and never opens one that an
// older version saved. The database refuses the same hosts on its own
// (migration 20261130200000, public.is_board_host), and the engine holds the
// one list this is a copy of (boardroute.mjs BOARD_DOMAINS): unit.mjs fails
// the build where the three differ. Pure.
// ============================================================================

export const BOARD_DOMAINS: readonly string[] = [
  // linkedin
  "linkedin.com",
  // indeed
  "indeed.com",
  "indeed.ca",
  "indeed.co.uk",
  "indeed.com.au",
  "indeed.co.in",
  "indeed.de",
  "indeed.fr",
  "indeed.ie",
  "indeed.nl",
  "indeed.es",
  "indeed.it",
  "indeed.jp",
  "indeed.com.br",
  "indeed.com.mx",
  "indeed.ch",
  "indeed.at",
  "indeed.be",
  "indeed.com.sg",
  "indeed.co.nz",
  "indeed.co.za",
  // ziprecruiter
  "ziprecruiter.com",
  "ziprecruiter.ca",
  "ziprecruiter.co.uk",
  "ziprecruiter.ie",
  "ziprecruiter.de",
  "ziprecruiter.fr",
  "ziprecruiter.in",
  "ziprecruiter.com.au",
  "ziprecruiter.co.nz",
  // monster
  "monster.com",
  "monster.ca",
  "monster.co.uk",
  "monster.ie",
  "monster.de",
  "monster.fr",
  "monster.nl",
  "monster.be",
  "monster.at",
  "monster.ch",
  "monster.se",
  "monster.lu",
  "monster.it",
  "monster.es",
  // glassdoor
  "glassdoor.com",
  "glassdoor.ca",
  "glassdoor.co.uk",
  "glassdoor.com.au",
  "glassdoor.co.in",
  "glassdoor.de",
  "glassdoor.fr",
  "glassdoor.ie",
  "glassdoor.nl",
  "glassdoor.es",
  "glassdoor.it",
  "glassdoor.com.br",
  "glassdoor.com.mx",
  "glassdoor.ch",
  "glassdoor.at",
  "glassdoor.be",
  "glassdoor.sg",
  "glassdoor.co.nz",
  "glassdoor.com.ar",
  "glassdoor.com.hk",
];

/** The host of a stored sign-in as it is compared: lower case, no scheme, sign-in, path or port. */
export function hostOnly(raw: unknown): string {
  return String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, "")
    .replace(/^[^/@]*@/, "")
    .replace(/[/:?#].*$/, "")
    .replace(/\.+$/, "");
}

/** Whether a host (or a whole address) is on a job board's own domain. */
export function isBoardHost(raw: unknown): boolean {
  const host = hostOnly(raw);
  if (!host) return false;
  return BOARD_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
}

/** What the panel says when asked to save a board's sign-in. */
export const BOARD_SIGN_IN_REFUSED =
  "A job board's sign-in is never stored: ApplyNow does not sign in to LinkedIn, Indeed, ZipRecruiter, Monster or Glassdoor for you, because their terms forbid it. A posting found there goes to the employer's own application, or to your apply-yourself list.";
