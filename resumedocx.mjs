// The resume as a Word file (.docx), for the forms that take no PDF.
//
// Built from the same text the PDF is printed from (tailor.mjs renderResume
// layout), with jszip (already a dependency of the panel; MIT): one column,
// no tables, text boxes, headers, footers or images; standard section
// headings in a Heading 1 style; real Word bullets; the role line as the PDF
// prints it (title, employer, dates after a right tab). Then read back by
// unzipping it and taking the text of every paragraph, and held to the same
// read-back test as the PDF (resumejudge.mjs atsReadBack): headings, contact,
// every role, words back. Zero cost, no network.
//
//   wantsDocx(accept)        whether a file box's accept list takes Word but not PDF
//   buildDocx(text, profile) -> Buffer
//   readDocxText(buffer)     -> { reader: "docx", lines, text, pages: null }

import JSZip from "jszip";

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");

/** A file box's accept list that takes .doc/.docx and refuses PDF (an empty list takes anything: PDF stays). */
export function wantsDocx(accept) {
  const a = String(accept ?? "").toLowerCase().split(/\s*,\s*/).filter(Boolean);
  if (!a.length) return false;
  const pdf = a.some((x) => x === ".pdf" || x === "application/pdf" || x === "*/*" || x === "application/*" || x === "*");
  const word = a.some((x) => x === ".docx" || x === ".doc" || x === "application/msword" || x === "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  return word && !pdf;
}

const run = (t, { bold = false, size = null } = {}) => `<w:r>${bold || size ? `<w:rPr>${bold ? "<w:b/>" : ""}${size ? `<w:sz w:val="${size}"/>` : ""}</w:rPr>` : ""}<w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;
const para = (runs, { style = null, list = false, tabRight = false, after = null } = {}) =>
  `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ""}${list ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>' : ""}${tabRight ? '<w:tabs><w:tab w:val="right" w:pos="10080"/></w:tabs>' : ""}${after != null ? `<w:spacing w:after="${after}"/>` : ""}</w:pPr>${runs}</w:p>`;

/** The document body from the renderResume layout. */
export function documentXml(text) {
  const lines = String(text ?? "").split("\n").map((l) => l.trim());
  const out = [];
  let section = "";
  let head = 0;
  for (const l of lines) {
    if (!l) continue;
    if (/^[A-Z][A-Z &]{2,}$/.test(l)) { section = l; out.push(para(run(l), { style: "Heading1" })); continue; }
    if (!section) {
      head++;
      // The name as a plain paragraph in large bold (a "Title" style is read as document metadata by some parsers).
      out.push(head === 1 ? para(run(l, { bold: true, size: 32 }), { after: 40 }) : para(run(l), { after: 60 }));
      continue;
    }
    const bullet = l.match(/^[-•*–·]\s+(.*)$/);
    if (bullet) { out.push(para(run(bullet[1]), { style: "ListBullet", list: true })); continue; }
    const role = l.match(/^(.*?)\s*\(([^()]*\d{4}[^()]*)\)\s*$/);
    if (role) {
      // As the PDF prints it: in the experience section the title leads and the employer follows.
      const parts = role[1].split(/\s+[-–—]\s+/);
      const isJob = /EXPERIENCE|EMPLOYMENT|WORK/.test(section) && parts.length > 1;
      const lead = isJob ? parts.slice(1).join(" - ") : parts[0];
      const follow = isJob ? parts[0] : parts.slice(1).join(" - ");
      out.push(para(`${run(lead, { bold: true })}${follow ? run(`, ${follow}`) : ""}<w:r><w:tab/></w:r>${run(role[2])}`, { tabRight: true }));
      continue;
    }
    const skill = /SKILL|COMPETENC|TOOLS/.test(section) ? l.match(/^([^:]{2,40}):\s*(.+)$/) : null;
    if (skill) { out.push(para(`${run(`${skill[1]}: `, { bold: true })}${run(skill[2])}`)); continue; }
    out.push(para(run(l)));
  }
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${out.join("")}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>`;
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="21"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="40" w:line="252" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="40"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="160" w:after="40"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="22"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListBullet"><w:name w:val="List Bullet"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="360" w:hanging="216"/></w:pPr></w:style>
</w:styles>`;
const NUMBERING = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="360" w:hanging="216"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;
const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`;
const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`;
const DOC_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/></Relationships>`;
// Only a title (the person's name, as the PDF's own title is): no author, company or dates that change the hash.
const core = (title) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(title)}</dc:title></cp:coreProperties>`;

/** The .docx bytes; the same text gives the same bytes (fixed file dates), so its hash names the version. */
export async function buildDocx(text, profile = {}) {
  const zip = new JSZip();
  const date = new Date("2026-01-01T00:00:00Z");
  const add = (name, body) => zip.file(name, body, { date });
  add("[Content_Types].xml", CONTENT_TYPES);
  add("_rels/.rels", RELS);
  add("word/_rels/document.xml.rels", DOC_RELS);
  add("word/document.xml", documentXml(text));
  add("word/styles.xml", STYLES);
  add("word/numbering.xml", NUMBERING);
  add("docProps/core.xml", core(`${String(profile.full_name ?? "").trim() || "Resume"} - Resume`));
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 6 } });
}

const unxml = (s) => String(s).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

/** The text of every paragraph of a .docx, in order (a tab read as a space), as a parser would take it. */
export async function readDocxText(buffer) {
  try {
    const zip = await JSZip.loadAsync(buffer);
    const xml = await zip.file("word/document.xml")?.async("string");
    if (!xml) return { reader: "docx", error: "no document part", lines: [], text: "", pages: null };
    const lines = [];
    for (const p of xml.match(/<w:p[ >][\s\S]*?<\/w:p>/g) ?? []) {
      let line = "";
      for (const m of p.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>/g)) line += m[1] != null ? unxml(m[1]) : " ";
      line = line.replace(/\s+/g, " ").trim();
      if (line) lines.push(line);
    }
    return { reader: "docx", lines, text: lines.join("\n"), pages: null };
  } catch (e) {
    return { reader: "docx", error: String(e?.message ?? e).slice(0, 60), lines: [], text: "", pages: null };
  }
}
