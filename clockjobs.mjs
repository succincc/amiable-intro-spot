/**
 * clockjobs.mjs: what the clock (watch.yml) is set to start, read from the
 * workflow file itself, so that what is decided there and what is checked
 * elsewhere cannot drift apart (Renaissance, pre-flight P2-A and P2-D).
 *
 *   clockJobs(yaml)   every line of jobs_list: { wf, everyH, give, hour }
 *   holdList(yaml)    the temporary hold list and the dated reason each entry
 *                     must carry, with what is wrong where one does not
 *   overdue(...)      which jobs have not run within twice their period
 *                     (missed-run detection: the production alarm's fourth sign)
 *
 * Pure: no network, no database, nothing printed. Read by unit.mjs and
 * prodalarm.mjs.
 */

/** Every job the clock starts: { wf, everyH, give, hour } (hour: the one UTC hour it may start in, or null). Pure. */
export function clockJobs(yaml) {
  const m = String(yaml ?? "").match(/jobs_list="([\s\S]*?)"/);
  if (!m) return [];
  return m[1].split("\n").map((l) => l.trim()).filter((l) => /^[a-z0-9-]+\.yml\|/.test(l)).map((l) => {
    const [wf, every, give, hour] = l.split("|");
    return { wf, everyH: Number(every), give: give ?? "-", hour: hour != null && hour !== "" ? Number(hour) : null };
  });
}

/**
 * The hold list (`held_for_db_load=" a.yml b.yml "`) and its reasons, each a
 * comment line `# hold: <workflow.yml> | since <YYYY-MM-DD> | <why>`.
 * { held: [wf], reasons: { wf: { since, why } }, problems: [text] }. A hold
 * with no dated reason, a reason for a job that is not held, a held job the
 * clock does not list, and a date that is not a day are each a problem. Pure.
 */
export function holdList(yaml) {
  const text = String(yaml ?? "");
  const m = text.match(/^\s*held_for_db_load="([^"]*)"/m);
  const held = m ? m[1].split(/\s+/).filter(Boolean) : [];
  const reasons = {};
  const problems = [];
  if (!m) problems.push("watch.yml has no held_for_db_load line");
  for (const l of text.split("\n")) {
    const r = /^\s*#\s*hold:\s*([a-z0-9-]+\.yml)\s*\|\s*since\s+(\S+)\s*\|\s*(.+?)\s*$/.exec(l);
    if (!r) continue;
    const day = /^\d{4}-\d{2}-\d{2}$/.test(r[2]) && !Number.isNaN(Date.parse(`${r[2]}T00:00:00Z`));
    if (!day) problems.push(`${r[1]}: the hold's date is not a day (YYYY-MM-DD)`);
    if (r[3].length < 12) problems.push(`${r[1]}: the hold's reason says too little`);
    reasons[r[1]] = { since: r[2], why: r[3] };
  }
  const listed = new Set(clockJobs(text).map((j) => j.wf));
  for (const wf of held) {
    if (!reasons[wf]) problems.push(`${wf} is held with no dated reason (# hold: ${wf} | since YYYY-MM-DD | why)`);
    if (!listed.has(wf)) problems.push(`${wf} is held but is not a job the clock starts`);
  }
  for (const wf of Object.keys(reasons)) if (!held.includes(wf)) problems.push(`${wf} has a hold reason but is not held: remove the line with the hold`);
  return { held, reasons, problems };
}

/**
 * Jobs that have not run within twice their period. `lastRun` is
 * { wf: ISO time of the newest run on main, or null }. A job the clock looks
 * at every time (period 0) is given the clock's own period, 25 minutes; a
 * job with one hour of the day is given a day. Held jobs and jobs never run
 * are told apart: { late: [{ wf, hours, period }], never: [wf] }. Pure.
 */
export function overdue(jobs, lastRun, now, held = []) {
  const late = [];
  const never = [];
  for (const j of jobs) {
    if (held.includes(j.wf)) continue;
    const at = lastRun?.[j.wf];
    if (!at) { never.push(j.wf); continue; }
    const period = j.hour != null ? Math.max(24, j.everyH) : j.everyH > 0 ? j.everyH : 25 / 60;
    const hours = (now - Date.parse(at)) / 3_600_000;
    // Ten minutes' grace is the clock's own; a look every 25 minutes adds up to one more.
    if (hours > 2 * period + 0.6) late.push({ wf: j.wf, hours: Math.round(hours * 10) / 10, period });
  }
  return { late, never };
}
