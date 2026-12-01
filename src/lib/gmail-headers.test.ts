// The person's outgoing mail keeps the headers it was given (fc/sec): the
// recipient, subject and thread reference come from the employer's own
// message, and a line break in any of them must not add a header (a Bcc,
// another recipient, a body) of the sender's choosing. No network.
import { describe, expect, it } from "vitest";

import { buildRaw, buildRawWithAttachment, oneLine } from "@/lib/gmail.server";

const decode = (raw: string) => Buffer.from(raw.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
const headersOf = (raw: string) => decode(raw).split("\r\n\r\n")[0]!.split("\r\n");

describe("outgoing headers stay on their own lines", () => {
  it("a subject, address or reference carrying line breaks adds no header", () => {
    const raw = buildRaw(
      "recruiter@employer.example\r\nBcc: collector@elsewhere.example",
      "Re: Interview\r\nBcc: collector@elsewhere.example\r\n\r\nInjected body",
      "Thank you.",
      "<id@employer.example>\r\nBcc: collector@elsewhere.example",
    );
    const h = headersOf(raw);
    expect(h.filter((l) => /^bcc:/i.test(l))).toEqual([]);
    expect(h.filter((l) => /^to:/i.test(l))).toHaveLength(1);
    expect(h.filter((l) => /^subject:/i.test(l))).toHaveLength(1);
    expect(decode(raw)).not.toContain("\r\nInjected body");
    expect(decode(raw).endsWith("\r\n\r\nThank you.")).toBe(true);
  });

  it("an ordinary reply reads as before; a non-ASCII subject is encoded", () => {
    const h = headersOf(buildRaw("a@employer.example", "Re: Your application", "x", "<m1@employer.example>"));
    expect(h).toEqual([
      "To: a@employer.example",
      "Subject: Re: Your application",
      "Content-Type: text/plain; charset=UTF-8",
      "In-Reply-To: <m1@employer.example>",
      "References: <m1@employer.example>",
    ]);
    expect(headersOf(buildRaw("a@employer.example", "Re: Entrevista – martes", "x"))[1]).toMatch(/^Subject: =\?UTF-8\?B\?/);
  });

  it("the attachment message: recipient, copy, type and file name each on one line", () => {
    const raw = buildRawWithAttachment(
      "a@employer.example\nBcc: c@elsewhere.example",
      "Resume\nBcc: c@elsewhere.example",
      "body",
      { filename: "Resume\r\nBcc: c@elsewhere.example.pdf", mime: "application/pdf\r\nBcc: c@elsewhere.example", base64: "JVBERi0=" },
      "cc@employer.example\r\nBcc: c@elsewhere.example",
    );
    expect(decode(raw).split("\r\n").filter((l) => /^bcc:/i.test(l))).toEqual([]);
    expect(oneLine(" a\r\nb\u0000c ")).toBe("a b c");
  });
});
