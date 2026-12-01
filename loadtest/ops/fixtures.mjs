// The watchdog's synthetic fixtures (watchdog-fixtures.json) as database rows
// at a given clock: hours-before become timestamps. Used by unit.mjs and by
// the isolated run (watch.mjs). Synthetic only.
const at = (now, h) => (h == null ? null : new Date(now - h * 3_600_000).toISOString());

export function fixtureRows(fx, now = Date.parse(fx.now)) {
  return fx.rows.map(({ want: _w, updated_h, posted_h, found_h, ...r }) => ({
    attempts: 0, help_reason: null, last_error: null, remote: false, distance_miles: null, submitted_at: null, send_hold: null, reoffered_for: null, applied_at: null, confirm_state: null,
    ...r,
    updated_at: at(now, updated_h ?? 1),
    posted_at: at(now, posted_h ?? 24),
    found_at: at(now, found_h ?? updated_h ?? 1),
  }));
}

export function fixtureSent(fx, now = Date.parse(fx.now)) {
  return fx.context.sent.map((s) => ({ company: s.company, ats: s.ats, applied_at: at(now, s.applied_h), submitted_at: at(now, s.submitted_h), apply_mode: null }));
}
