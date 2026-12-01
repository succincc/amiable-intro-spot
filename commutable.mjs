/**
 * "Do you currently reside within a commutable distance to one of the
 * locations?" — asked on three stopped applications of 30 Nov (the apply
 * round's waiting list, "stops 3"), and left for the person because the
 * applier's commute rule (apply.mjs: "commute", "commuting") does not read
 * "commutable" or "reside within … distance".
 *
 * The person's own radius is their stated commute (search_config.radius_miles;
 * the claim never opens a posting beyond it), and the posting's distance is
 * measured from their own home to the nearest of its places. So: Yes only
 * where the posting is measured, not remote, and inside that radius. Never a
 * No (a posting beyond the radius is not applied to), never for a question
 * about relocating, or about one named place ("the location", a town), or a
 * remote posting. Pure, so unit.mjs checks it.
 */
const ASKS = /\b(?:reside|live|located|based)\b[^?]{0,40}\bwithin\b[^?]{0,30}\b(?:commutable|commuting|reasonable|driving)\s+distance\b|\bcommutable distance\b/i;

/** "Yes" where the posting is measured inside the person's radius and the question asks exactly that; otherwise null. */
export function commutableAnswer(label, job, radius) {
  const l = String(label ?? "");
  if (!ASKS.test(l) || /relocat/i.test(l)) return null;
  if (!job || job.remote === true || job.distance_miles == null) return null;
  const r = Number(radius);
  const d = Number(job.distance_miles);
  if (!(r > 0) || !Number.isFinite(d) || d < 0) return null;
  return d <= r ? "Yes" : null;
}
