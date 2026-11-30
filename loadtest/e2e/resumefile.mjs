// A fictional candidate's resume as a real file, for the panel's own upload
// (loadtest/e2e/mock2.mjs): a text PDF (Helvetica, one page per ~55 lines,
// proper xref) and a Word .docx (a minimal OOXML package). No libraries: the
// bytes are written here. Every fact comes from candidates.mjs (made up).
import zlib from "node:zlib";

/** The resume's lines, from a candidate record. */
export function resumeLines(c, email) {
  const lines = [`${c.first} ${c.last}`, `${c.city}, ${c.state} ${c.zip} | ${c.phone} | ${email}`, "", "SUMMARY", `${c.years} years in ${c.field}.`, "", "EXPERIENCE"];
  for (const h of c.history) for (const l of h.split("\\n")) lines.push(l);
  lines.push("", "EDUCATION", c.school, "", "SKILLS", c.skills, "", "AVAILABILITY", c.availability);
  return lines;
}

const pdfText = (s) => String(s).replace(/[^\x20-\x7e]/g, "-").replace(/([\\()])/g, "\\$1");

/** A text PDF of the lines (PDF 1.4, standard Helvetica, WinAnsi). */
export function pdfOf(lines) {
  const pages = [];
  for (let i = 0; i < lines.length; i += 55) pages.push(lines.slice(i, i + 55));
  const objs = [];
  const add = (s) => (objs.push(s), objs.length);
  const catalog = add(null);
  const pagesObj = add(null);
  const font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const kids = [];
  for (const pl of pages) {
    const content = ["BT", "/F1 11 Tf", "14 TL", "54 770 Td", ...pl.map((l) => `(${pdfText(l)}) Tj T*`), "ET"].join("\n");
    const c = add(`<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${c} 0 R >>`));
  }
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
  objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;
  let out = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";
  const offs = [];
  objs.forEach((o, i) => { offs.push(Buffer.byteLength(out, "latin1")); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

/** A ZIP of [name, Buffer] entries (deflated), as OOXML expects. */
export function zipOf(entries) {
  const locals = [];
  const centrals = [];
  let off = 0;
  for (const [name, data] of entries) {
    const n = Buffer.from(name, "utf8");
    const z = zlib.deflateRawSync(data);
    const crc = zlib.crc32(data) >>> 0;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0, 6); lh.writeUInt16LE(8, 8);
    lh.writeUInt16LE(0, 10); lh.writeUInt16LE(0x21, 12); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(z.length, 18);
    lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(n.length, 26); lh.writeUInt16LE(0, 28);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0, 8); ch.writeUInt16LE(8, 10);
    ch.writeUInt16LE(0, 12); ch.writeUInt16LE(0x21, 14); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(z.length, 20); ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, n, z);
    centrals.push(ch, n);
    off += 30 + n.length + z.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}

const xml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** A Word document of the lines (one paragraph per line). */
export function docxOf(lines) {
  const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const body = lines.map((l) => (l ? `<w:p><w:r><w:t xml:space="preserve">${xml(l)}</w:t></w:r></w:p>` : "<w:p/>")).join("");
  return zipOf([
    ["[Content_Types].xml", Buffer.from('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')],
    ["_rels/.rels", Buffer.from('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')],
    ["word/document.xml", Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${W}"><w:body>${body}<w:sectPr/></w:body></w:document>`)],
  ]);
}
