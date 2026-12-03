// NEXUS 3: what the router boundary (answers.mjs boundaryRefuses -> airouter.guardOf) keeps from every model, measured on the
// masked production wordings of 2 Dec (counts only). "added": refused only by the protected-class check (the sensitive
// check refused the rest before); "past the call site": of those, the ones the applier's own list-pick filter
// (apply.mjs NEVER_INFER) did not already keep from a model, i.e. the most the boundary can change in production.
//   node loadtest/heldout/boundary.mjs
import fs from "node:fs";
const root = new URL("../../", import.meta.url);
export async function measure() {
  const R = await import(new URL("airouter.mjs", root));
  const D = await import(new URL("deident.mjs", root));
  const src = fs.readFileSync(new URL("apply.mjs", root), "utf8");
  const grab = (name) => { const m = new RegExp(`const ${name} =\\s*\\n?\\s*(/.*?/[a-z]*);`, "s").exec(src); return m ? new Function(`return ${m[1]}`)() : null; };
  const A = grab("NEVER_INFER_ABOUT_THEM"), B = grab("NEVER_DISCLOSE");
  const t = /const NEVER_INFER = new RegExp\(`\$\{NEVER_INFER_ABOUT_THEM\.source\}\|\$\{NEVER_DISCLOSE\.source\}\|(.*)`, "i"\);/.exec(src);
  const NEVER = new RegExp(`${A.source}|${B.source}|${t[1].replace(/\\\\/g, "\\")}`, "i");
  const lines = fs.readFileSync(new URL("loadtest/heldout/production/wordings-2026-12-02.txt", root), "utf8").split("\n").filter((l) => /^backlog wording \[/.test(l));
  const out = { wordings: lines.length, refused: 0, added: 0, pastCallSite: 0, byClass: {}, pastCallSiteByClass: {} };
  for (const l of lines) {
    const w = l.replace(/^backlog wording \[[^\]]*\] on \d+: /, "");
    const g = R.guardOf(w);
    if (!g) continue;
    out.refused++;
    out.byClass[g] = (out.byClass[g] ?? 0) + 1;
    if (D.sensitiveQuestion(w)) continue;
    out.added++;
    if (!NEVER.test(w)) { out.pastCallSite++; out.pastCallSiteByClass[g] = (out.pastCallSiteByClass[g] ?? 0) + 1; }
  }
  return out;
}
if (import.meta.url === `file://${process.argv[1]}`) console.log(JSON.stringify(await measure()));
