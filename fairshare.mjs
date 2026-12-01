// Fair share across people when capacity is short: whoever has been served
// least today goes first, nobody past their own daily cap, nobody past the
// owner's 300 a day whatever their own setting says.
//
// Today the line is turned one place an hour (forusers.mjs turnOrder) and
// each person gets an even part of the job's time (shareOfTime). That is
// fair over a day when everybody's queue is alike; it is not when capacity
// is short and queues differ: a person whose turns keep falling at the end
// of a cut-short run is reached last again and again. Ordering by least
// served today (applications pressed today, the count claim_next_job itself
// counts) gives the next turn to whoever is furthest behind.
//
// allot() is the same rule for a fixed number of application slots: one
// slot at a time to the least served person who still has room, which is
// round-robin by least served (water-filling). Nobody is given a slot past
// min(own cap, ceiling); a slot nobody can take is left unused, never given
// twice.
//
//   FORUSERS_FAIR=1   forusers.mjs orders each round's line this way (off when unset)
//
// Pure; no network. The caps here only ever make a round do less: the
// database's own cap (claim_next_job, begin_submit) is what enforces them.

/** The owner's own daily cap (search_config.daily_cap, 28 Nov): no person is scheduled past it. */
export const CEILING = 300;
/** A cap never set is no personal limit (migration 20261206140000; was 50): bounded only by the round's allotment (ceiling), never by privilege. */
export const DEFAULT_CAP = Infinity;

/** A person's effective cap: their own (or the default), never past the ceiling, never negative. */
export function capOf(p, ceiling = CEILING) {
  const own = p?.cap === null || p?.cap === undefined || p?.cap === "" ? DEFAULT_CAP : Number(p.cap);
  return Math.max(0, Math.min(Number.isFinite(own) ? own : DEFAULT_CAP, ceiling));
}

/** A rank for ties that moves each hour, so equals are not always met in the same order. */
function tieRanks(people, now) {
  const n = people.length;
  const k = n ? Math.floor(Number(now) / 3_600_000) % n : 0;
  return new Map(people.map((p, i) => [p, (i - k + n) % n]));
}

/**
 * The order for a round's turns: people with room left, least served today
 * first; ties in the hour's turn. People at or past their cap are left out
 * (they would claim nothing). Each person: { id, servedToday, cap }.
 */
export function fairOrder(people, { now = Date.now(), ceiling = CEILING } = {}) {
  const list = [...(people ?? [])];
  const tie = tieRanks(list, now);
  return list
    .filter((p) => (Number(p.servedToday) || 0) < capOf(p, ceiling))
    .sort((a, b) => (Number(a.servedToday) || 0) - (Number(b.servedToday) || 0) || tie.get(a) - tie.get(b));
}

/** A small binary heap on [load, tie]. */
class Heap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  less(x, y) { return x.load < y.load || (x.load === y.load && x.tie < y.tie); }
  push(x) {
    const a = this.a;
    a.push(x);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(a[i], a[p])) break;
      [a[i], a[p]] = [a[p], a[i]];
      i = p;
    }
  }
  pop() {
    const a = this.a;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < a.length && this.less(a[l], a[m])) m = l;
        if (r < a.length && this.less(a[r], a[m])) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m], a[i]];
        i = m;
      }
    }
    return top;
  }
}

/**
 * Share `slots` applications among people: one at a time to whoever has the
 * fewest (served today + given so far) and still has room under their cap.
 * Returns { given: Map(id -> slots), used, unused }.
 */
export function allot(people, slots, { now = Date.now(), ceiling = CEILING } = {}) {
  const list = [...(people ?? [])];
  const tie = tieRanks(list, now);
  const given = new Map(list.map((p) => [p.id, 0]));
  const heap = new Heap();
  for (const p of list) {
    const cap = capOf(p, ceiling);
    const served = Math.max(0, Number(p.servedToday) || 0);
    if (served < cap) heap.push({ p, load: served, cap, tie: tie.get(p) });
  }
  let left = Math.max(0, Math.floor(Number(slots) || 0));
  let used = 0;
  while (left > 0 && heap.size) {
    const x = heap.pop();
    given.set(x.p.id, given.get(x.p.id) + 1);
    used++;
    left--;
    x.load++;
    if (x.load < x.cap) heap.push(x);
  }
  return { given, used, unused: left };
}

/** How fair an allotment came out: Jain's index over (served + given) of the people with room (1 is perfectly even). */
export function jain(values) {
  const xs = values.map(Number).filter((x) => Number.isFinite(x));
  const sum = xs.reduce((a, b) => a + b, 0);
  const sq = xs.reduce((a, b) => a + b * b, 0);
  return xs.length && sq ? Number(((sum * sum) / (xs.length * sq)).toFixed(4)) : 1;
}
