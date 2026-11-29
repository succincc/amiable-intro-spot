// Whether a page says, in its own words, that the posting is no longer open.
//
// Asked only where no application was found: a page with a form on it is
// taken at its form, whatever else it says. Kept apart from the applier so
// it can be checked without a browser.

export const GONE_RE =
  /\b(this |the )?(job|position|posting|opportunity|requisition|role|opening|vacancy)\b[^.\n]{0,40}\b(is no longer|no longer|is not|isn'?t) (available|accepting|open|active|posted)|\b(has been|was|is) (filled|closed|removed|taken down|expired)\b[^.\n]{0,30}$|\bno longer accepting applications\b|\b(job|position|posting|opportunity) (has )?(expired|closed)\b|\bthis (job|position|posting|opportunity) (is )?(closed|filled|expired|unavailable)\b|\bthe (page|job|posting) you are looking for (doesn['’]?t|does not|no longer) exists?\b/im;

// A portal's own page saying it is down for the moment: maintenance, an
// outage. Read from its title and first heading only, never from a posting's
// text, where "currently unavailable" may describe anything. Seen on 28 Nov:
// five postings on Workday opened "Workday is currently unavailable." (its
// maintenance page) fourteen times, and were each filed as a page with no
// form and then not offered again.
export const DOWN_RE =
  /\b(is|are) (currently|temporarily) (unavailable|down|offline)\b|\b(down|offline|closed) for (scheduled |planned )?maintenance\b|\bscheduled maintenance\b|\bunder maintenance\b|^\s*(503 )?service (temporarily )?unavailable\b|\bwe'?ll be back (soon|shortly)\b/i;

/** Whether a page's own title or first heading says the portal is down for now. */
export function portalDown({ title = "", heading = "" } = {}) {
  return [title, heading].some((t) => DOWN_RE.test(String(t ?? "").slice(0, 120)));
}

/** What a posting put back for a later run, over an outage, says. */
export const PORTAL_DOWN_NOTE = "The portal said it is unavailable for the moment (its own maintenance or outage page); put back in the queue for a later run.";
