// Benchmark only (fc/dbeff): nothing leaves this machine. Every request to a
// host other than the local stack fails at once, as an unreachable host
// does, so a geocoder or a posting's own site is never asked and the
// numbers are the database's alone. Preloaded with NODE_OPTIONS=--import.
const real = globalThis.fetch;
globalThis.fetch = async function offlineFetch(input, init) {
  const url = typeof input === "string" ? input : input?.url ?? String(input);
  if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(url)) return real(input, init);
  throw new TypeError("fetch failed", { cause: { code: "ENOTFOUND", message: "benchmark: offline" } });
};

// One clock for both runs (DBE_NOW, ms): the ranking's freshness and the
// person's dated record read the time, so a before and an after run minutes
// apart would differ by the clock alone. Date.now() and new Date() answer
// the fixed time, moving on only as the process runs.
if (process.env.DBE_NOW) {
  const RealDate = Date;
  const t0 = RealDate.now();
  const fixed = Number(process.env.DBE_NOW);
  const now = () => fixed + (RealDate.now() - t0);
  class FixedDate extends RealDate {
    constructor(...a) { if (a.length) super(...a); else super(now()); }
    static now() { return now(); }
  }
  globalThis.Date = FixedDate;
}
