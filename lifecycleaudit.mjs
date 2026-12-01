// apx-rec: the lifecycle reader measured on held-out made-up mail (default
// H6, loadtest/mail-corpus6.mjs, committed before any reader read it):
// per class, recall (of the messages that ARE the class, how many were read
// so) and precision (of the messages READ as the class, how many are), each
// with its 95% Wilson interval, and "too few to tell" under 10; the
// status-moving reading (mailtransition.ts classifyMessage at high
// confidence: what may move an application) on its own; and the deadline a
// message sets (src/lib/deadline.ts deadlineOf), precision and recall.
//
//   node lifecycleaudit.mjs            counts only; nothing is read but the made-up set
// Node reads the TypeScript sources directly (Node 22).
import "./quiet.mjs";
import { wilson } from "./mailaudit.mjs";

export const TOO_FEW = 10;
const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(1)}%` : "-");
const iv = (a, b) => { const w = wilson(a, b); return w ? `[${(100 * w[0]).toFixed(1)}–${(100 * w[1]).toFixed(1)}%]` : ""; };
/** One share, its interval, and "too few to tell" under TOO_FEW. */
export const share = (a, b) => (b ? `${a}/${b} ${pct(a, b)} ${iv(a, b)}${b < TOO_FEW ? " (too few to tell)" : ""}` : "none");

/** Per class precision and recall of `got` against `want` (arrays of labels, same order). Pure. */
export function prf(want, got, classes) {
  const out = {};
  for (const c of classes) {
    const tp = want.filter((w, i) => w === c && got[i] === c).length;
    out[c] = { tp, actual: want.filter((w) => w === c).length, said: got.filter((g) => g === c).length };
  }
  return out;
}

export async function measure(corpus) {
  const { classifyEmail, emailKind } = await import("./src/lib/classify.server.ts");
  const { classifyMessage } = await import("./src/lib/mailtransition.ts");
  const { deadlineOf } = await import("./src/lib/deadline.ts");
  const { readClass } = await import("./mailaudit.mjs");
  const lib = { classifyEmail, emailKind };
  const want = corpus.map((e) => e.label);
  const got = corpus.map((e) => readClass(lib, e.subject, e.body).cls);
  const moving = corpus.map((e) => { const r = classifyMessage(e.subject, e.body); return r.confidence === "high" && ["rejection", "interview", "offer", "position_closed"].includes(r.cls) ? r.cls : "no move"; });
  const received = new Date("2026-12-01T15:00:00Z");
  const dl = corpus.map((e) => Boolean(deadlineOf(`${e.subject}\n${e.body}`, received)));
  const wrong = corpus.filter((e, i) => got[i] !== e.label).map((e, i) => ({ id: e.id, want: e.label, got: got[corpus.indexOf(e)] }));
  return { n: corpus.length, want, got, moving, dl, wrong, right: corpus.filter((e, i) => got[i] === e.label).length };
}

export function lines(m, corpus) {
  const out = [];
  out.push(`lifecycle reader, held-out made-up mail: ${m.n} messages; read right ${share(m.right, m.n)}`);
  const classes = [...new Set(m.want)];
  const p = prf(m.want, m.got, classes);
  for (const c of ["interview", "rejection", "offer", "position_closed", ...classes.filter((x) => !["interview", "rejection", "offer", "position_closed"].includes(x))]) {
    if (!p[c]) continue;
    out.push(`  ${c}: recall ${share(p[c].tp, p[c].actual)}; precision ${share(p[c].tp, p[c].said)}`);
  }
  // What may move a status: high-confidence readings of the four moving classes.
  const mv = prf(m.want, m.moving, ["interview", "rejection", "offer", "position_closed"]);
  const wrongMoves = m.moving.filter((g, i) => g !== "no move" && g !== m.want[i]).length;
  const said = m.moving.filter((g) => g !== "no move").length;
  out.push(`  status-moving readings (high confidence): ${said}, wrong ${wrongMoves} (precision ${share(said - wrongMoves, said)}); recall per class: ${Object.entries(mv).map(([c, v]) => `${c} ${v.tp}/${v.actual}`).join(", ")}`);
  const dWant = corpus.map((e) => e.deadline);
  const tp = dWant.filter((w, i) => w && m.dl[i]).length;
  out.push(`  deadlines: recall ${share(tp, dWant.filter(Boolean).length)}; precision ${share(tp, m.dl.filter(Boolean).length)}`);
  const conf = {};
  for (const w of m.wrong) conf[`${w.want} as ${w.got}`] = (conf[`${w.want} as ${w.got}`] ?? 0) + 1;
  out.push(`  misread: ${JSON.stringify(conf)}`);
  return out;
}

async function main() {
  const { heldOut6Corpus } = await import("./loadtest/mail-corpus6.mjs");
  const corpus = heldOut6Corpus();
  const m = await measure(corpus);
  for (const l of lines(m, corpus)) console.log(l);
  if (process.argv.includes("--ids")) console.log(JSON.stringify(m.wrong.map((w) => w.id)));
}

if (process.argv[1]?.endsWith("lifecycleaudit.mjs")) main().catch((e) => { console.error(`lifecycleaudit: ${String(e?.message ?? e).slice(0, 160)}`); process.exit(1); });
