// The audit's masked wordings, read again by every reader (Operation Renaissance, continuation of coverage).
//
//   node loadtest/heldout/wordingsread.mjs <file>
//
// <file>: the lines `backlog wording [<class>] on N: <masked wording>` from the answers audit (backlogclass.mjs).
// "[the employer]" is read as a stand-in employer. For each wording: which reader takes it now (the strict reader,
// the family reader, a legal topic, several conditions, a written question, a record answer) or the gate of the
// family reader it fails and the words outside its vocabulary. Sorted by postings. Local only: reads a file, prints.
import fs from "node:fs";
process.env.RESOLVEALL_IMPORT_ONLY = "1";
const { priorEmploymentStrict, writtenQuestion } = await import("../../answerpath.mjs");
const { priorFamily, priorFamilyWhy } = await import("../../priorfamily.mjs");
const { legalTopic } = await import("../../legaltopic.mjs");
const { conditionsOf } = await import("../../screening.mjs");
const { questionKey } = await import("../../normalize.mjs");
const { recordAnswer } = await import("../../recordanswer.mjs");
const FIRM = "Zzyzx Holdings";
const rows = fs.readFileSync(process.argv[2], "utf8").split("\n").map((l) => l.match(/backlog wording \[([^\]]+)\] on (\d+): (.*)$/)).filter(Boolean)
  .map((m) => ({ cls: m[1], n: Number(m[2]), q: m[3].replace(/\[the employer\]/g, "Zzyzx") }));
const tally = {};
for (const r of rows.sort((a, b) => b.n - a.n)) {
  let verdict;
  if (priorEmploymentStrict(r.q, FIRM)) verdict = "read: strict prior reader";
  else if (priorFamily(r.q, FIRM)) verdict = "read: family prior reader";
  else {
    const why = priorFamilyWhy(r.q, FIRM);
    const parts = conditionsOf(questionKey(r.q, FIRM));
    const lt = legalTopic(r.q, FIRM);
    verdict = r.cls.startsWith("prior") ? `unread prior: ${why?.gate}${why?.words?.length ? ` [${why.words.join(" ")}]` : ""}`
      : parts ? `several conditions (${parts.length})${lt ? `, legal: ${lt}` : ""}` : lt ? `legal: ${lt}` : writtenQuestion(r.q) ? "written question" : recordAnswer(r.q, [], { city: "x", state: "NJ", country: "United States", address: "x", education_level: "x", preferred_name: "x" }, [{ company: "x", title: "x", start_date: "2020-01", end_date: "" }]) ? "record answer" : "no reader";
  }
  const head = verdict.replace(/ \[.*$/, "");
  tally[head] = (tally[head] ?? 0) + r.n;
  console.log(`${String(r.n).padStart(4)}  ${verdict}  ::  ${r.q.replace(/Zzyzx/g, "[the employer]")}`);
}
console.log("\npostings by verdict:");
for (const [k, v] of Object.entries(tally).sort((a, b) => b[1] - a[1])) console.log(`${String(v).padStart(5)}  ${k}`);
