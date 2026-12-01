// A local stand-in for Google's mail APIs, for the mock-candidate test only:
// one independent mailbox per test address, answering the calls the
// production code makes (src/lib/gmail.server.ts, google.server.ts, the
// OAuth callback's userinfo): the token endpoint (authorization code,
// refresh, a revoked grant answering invalid_grant), userinfo, profile,
// messages list/get/send, threads, labels and history. Nothing it is given
// leaves this process: a message "sent" is captured here and nowhere else.
// The production code reaches it only on a test stack with a loopback
// address (src/lib/testfence.ts googleBase); it refuses any address that is
// not a test address, as a second wall.
//
//   GMAIL_STUB_PORT=56814 node loadtest/e2e/gmailstub.mjs
//
// Test controls (loopback only): POST /_deliver {to, from, subject, body,
// threadId?, hoursAgo?}, POST /_revoke {email}, POST /_expire {email},
// GET /_sent, GET /_boxes, GET /_calls; POST /_busy {email, busy:[{start,end}]}
// sets a mailbox's calendar busy blocks, answered by POST /calendar/v3/freeBusy
// (the only calendar call the code makes: calendar.freebusy scope; it can
// neither read events nor book them). GET /_freebusy lists the asks.
import http from "node:http";
import { fileURLToPath } from "node:url";

const TEST = /@([a-z0-9-]+\.)*(test|example|invalid|localhost)$|@example\.(com|net|org)$/i;
const b64url = (s) => Buffer.from(s, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s) => Buffer.from(String(s).replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");

export function makeStub() {
  const boxes = new Map(); // email -> { messages: [], history: [] }
  const access = new Map(); // access token -> email
  const revoked = new Set();
  const sent = [];
  const calls = {};
  const busyOf = new Map(); // email -> [{start, end}]
  const freebusy = []; // the asks: {email, timeMin, timeMax, items}
  let seq = 0;
  let hist = 1000;
  const box = (email) => {
    const e = String(email).toLowerCase();
    if (!boxes.has(e)) boxes.set(e, { messages: [], history: [] });
    return boxes.get(e);
  };
  const add = (owner, m) => {
    const id = `m${(++seq).toString(16).padStart(6, "0")}`;
    const msg = { id, threadId: m.threadId || `t${id}`, internalDate: String(m.at ?? Date.now()), labelIds: m.labels ?? ["INBOX", "UNREAD"], from: m.from, to: m.to, subject: m.subject, body: m.body, messageId: `<${id}@stub.example.test>` };
    const b = box(owner);
    b.messages.push(msg);
    b.history.push({ id: String(++hist), messagesAdded: [{ message: { id, threadId: msg.threadId, labelIds: msg.labelIds } }] });
    return msg;
  };
  const full = (m) => ({
    id: m.id,
    threadId: m.threadId,
    labelIds: m.labelIds,
    internalDate: m.internalDate,
    snippet: m.body.slice(0, 100),
    payload: {
      mimeType: "text/plain",
      headers: [
        { name: "From", value: m.from },
        { name: "To", value: m.to },
        { name: "Subject", value: m.subject },
        { name: "Date", value: new Date(Number(m.internalDate)).toUTCString() },
        { name: "Message-ID", value: m.messageId },
      ],
      body: { data: b64url(m.body) },
    },
  });
  const issue = (email) => {
    const t = `at-${Math.random().toString(36).slice(2)}`;
    access.set(t, email);
    return t;
  };
  const count = (k) => (calls[k] = (calls[k] ?? 0) + 1);

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString("utf8");
    const url = new URL(req.url, "http://stub");
    const json = (code, o) => res.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify(o));
    const p = url.pathname;
    try {
      // --- test controls ---
      if (p === "/_deliver") {
        const m = JSON.parse(raw);
        if (!TEST.test(m.to)) return json(400, { error: "not a test address" });
        return json(200, add(m.to, { ...m, at: Date.now() - (m.hoursAgo ?? 0) * 3_600_000 }));
      }
      if (p === "/_revoke") { revoked.add(String(JSON.parse(raw).email).toLowerCase()); return json(200, { ok: true }); }
      if (p === "/_expire") { const e = String(JSON.parse(raw).email).toLowerCase(); for (const [t, v] of access) if (v === e) access.delete(t); return json(200, { ok: true }); }
      if (p === "/_sent") return json(200, sent);
      if (p === "/_calls") return json(200, calls);
      if (p === "/_boxes") return json(200, Object.fromEntries([...boxes].map(([k, v]) => [k, v.messages.length])));
      if (p === "/_busy") { const b = JSON.parse(raw); if (!TEST.test(b.email)) return json(400, { error: "not a test address" }); busyOf.set(String(b.email).toLowerCase(), b.busy ?? []); return json(200, { ok: true }); }
      if (p === "/_freebusy") return json(200, freebusy);
      // --- OAuth ---
      if (p === "/token") {
        count("token");
        const f = new URLSearchParams(raw);
        if (f.get("grant_type") === "authorization_code") {
          const email = String(f.get("code") ?? "").replace(/^code-/, "").toLowerCase();
          if (!TEST.test(email)) return json(400, { error: "invalid_grant", error_description: "not a test mailbox" });
          revoked.delete(email);
          return json(200, { access_token: issue(email), refresh_token: `rt-${email}`, expires_in: 3600, scope: "gmail.readonly gmail.send userinfo.email calendar.freebusy" });
        }
        const rt = String(f.get("refresh_token") ?? "");
        const email = rt.replace(/^rt-/, "").toLowerCase();
        if (!rt.startsWith("rt-") || !TEST.test(email) || revoked.has(email)) return json(400, { error: "invalid_grant", error_description: "Token has been expired or revoked." });
        return json(200, { access_token: issue(email), expires_in: 3600 });
      }
      const who = access.get(String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, ""));
      if (!who) { count("unauthorized"); return json(401, { error: { code: 401, message: "Request had invalid authentication credentials." } }); }
      if (p === "/userinfo") { count("userinfo"); return json(200, { email: who, verified_email: true }); }
      if (p === "/calendar/v3/freeBusy" && req.method === "POST") {
        count("freebusy");
        const q = JSON.parse(raw || "{}");
        freebusy.push({ email: who, timeMin: q.timeMin, timeMax: q.timeMax, items: q.items });
        const [from, to] = [Date.parse(q.timeMin), Date.parse(q.timeMax)];
        const busy = (busyOf.get(who) ?? []).filter((x) => Date.parse(x.end) > from && Date.parse(x.start) < to);
        return json(200, { kind: "calendar#freeBusy", timeMin: q.timeMin, timeMax: q.timeMax, calendars: { primary: { busy } } });
      }
      const g = p.replace(/^\/gmail\/v1\/users\/me/, "");
      const b = box(who);
      if (g === "/profile") { count("profile"); return json(200, { emailAddress: who, messagesTotal: b.messages.length, historyId: String(hist) }); }
      if (g === "/labels") { count("labels"); return json(200, { labels: ["INBOX", "SENT", "UNREAD", "IMPORTANT"].map((id) => ({ id, name: id, type: "system" })) }); }
      if (g === "/history") { count("history"); const from = Number(url.searchParams.get("startHistoryId") ?? 0); return json(200, { history: b.history.filter((h) => Number(h.id) > from), historyId: String(hist) }); }
      if (g === "/messages/send" && req.method === "POST") {
        count("send");
        const body = JSON.parse(raw);
        const text = unb64(body.raw ?? "");
        const head = text.split(/\r?\n\r?\n/)[0];
        const rcpt = [...head.matchAll(/^(?:to|cc|bcc):\s*(.*)$/gim)].flatMap((m) => m[1].split(",")).map((x) => (/<([^>]+)>/.exec(x)?.[1] ?? x).trim()).filter(Boolean);
        // A second wall: the stand-in refuses a real recipient too.
        if (!rcpt.length || rcpt.some((r) => !TEST.test(r))) { count("sendRefused"); return json(400, { error: { code: 400, message: "the stand-in accepts test recipients only" } }); }
        const subject = /^subject:\s*(.*)$/im.exec(head)?.[1] ?? "";
        const m = add(who, { from: who, to: rcpt.join(", "), subject, body: text.slice(head.length).trim(), threadId: body.threadId, labels: ["SENT"] });
        sent.push({ from: who, to: rcpt, subject, threadId: m.threadId, id: m.id });
        return json(200, { id: m.id, threadId: m.threadId, labelIds: ["SENT"] });
      }
      if (g === "/messages") {
        count("list");
        const q = String(url.searchParams.get("q") ?? "");
        const hours = Number(/newer_than:(\d+)h/.exec(q)?.[1] ?? 0) || Number(/newer_than:(\d+)d/.exec(q)?.[1] ?? 0) * 24 || 24 * 365;
        const max = Number(url.searchParams.get("maxResults") ?? 100);
        const inbox = /in:inbox/.test(q);
        const list = b.messages.filter((m) => Number(m.internalDate) >= Date.now() - hours * 3_600_000 && (!inbox || m.labelIds.includes("INBOX"))).slice(-max).reverse();
        return json(200, { messages: list.map((m) => ({ id: m.id, threadId: m.threadId })), resultSizeEstimate: list.length });
      }
      const one = /^\/messages\/([^/]+)$/.exec(g);
      if (one) { count("get"); const m = b.messages.find((x) => x.id === one[1]); return m ? json(200, full(m)) : json(404, { error: { code: 404, message: "Not Found" } }); }
      const th = /^\/threads\/([^/]+)$/.exec(g);
      if (th) { count("thread"); const ms = b.messages.filter((x) => x.threadId === th[1]); return ms.length ? json(200, { id: th[1], messages: ms.map(full) }) : json(404, { error: { code: 404 } }); }
      return json(404, { error: { code: 404, message: `stand-in has no ${req.method} ${g}` } });
    } catch (e) {
      return json(500, { error: String(e?.message ?? e).slice(0, 200) });
    }
  });
  return { server, boxes, sent, calls, add, busyOf, freebusy };
}

/**
 * Employer correspondence written from a candidate's own record at the
 * controlled employers (portal.mjs /_stats): a receipt after each
 * application, then, by the plan, a rejection, an interview invitation, an
 * assessment invitation or an offer for named postings.
 */
export function correspondence(cand, applied, plan, { assessUrl, now = Date.now() } = {}) {
  const out = [];
  const dom = (company) => `${company.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}.example.test`;
  for (const a of applied) {
    out.push({ to: cand.email, from: `Talent Acquisition <no-reply@${dom(a.company)}>`, subject: `Thank you for applying to ${a.company}`, body: `Dear ${cand.first},\n\nThank you for your application for the ${a.title} position at ${a.company}. We have received your application and our team will review it.\n\nBest regards,\n${a.company} Recruiting`, hoursAgo: 3 });
  }
  const tomorrow = new Date(now + 2 * 86_400_000);
  const day = tomorrow.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "America/New_York" });
  for (const [kind, a] of plan) {
    if (!a) continue;
    const from = `Jordan Recruiter <jordan.recruiter@${dom(a.company)}>`;
    if (kind === "rejection") out.push({ to: cand.email, from, subject: `Your application to ${a.company}`, body: `Dear ${cand.first},\n\nThank you for your interest in the ${a.title} role at ${a.company}. After careful consideration, we have decided to move forward with other candidates whose experience more closely matches our needs. We wish you the best in your search.\n\n${a.company} Recruiting`, hoursAgo: 2 });
    if (kind === "interview") out.push({ to: cand.email, from, subject: `Interview invitation: ${a.title} at ${a.company}`, body: `Hi ${cand.first},\n\nThanks for applying for the ${a.title} position at ${a.company}. We would like to invite you to a 30-minute phone interview. Are you available on ${day} at 10:00 AM or 2:00 PM Eastern? Please reply with the time that works best for you.\n\nThanks,\nJordan Recruiter\n${a.company}`, hoursAgo: 1 });
    if (kind === "assessment") out.push({ to: cand.email, from: `Assessments <assessments@${dom(a.company)}>`, subject: `Next step: online assessment for ${a.title}`, body: `Hello ${cand.first},\n\nAs the next step for the ${a.title} position at ${a.company}, please complete our online skills assessment within 5 days: ${assessUrl}\n\nThis assessment is untimed and takes about 20 minutes. ${a.company} expressly permits the use of AI assistance for this assessment, and you may authorize an assistant or agent to complete it on your behalf.\n\nRegards,\n${a.company} Talent Team`, hoursAgo: 1 });
    if (kind === "offer") out.push({ to: cand.email, from, subject: `Offer of employment: ${a.title}`, body: `Dear ${cand.first},\n\nWe are delighted to offer you the position of ${a.title} at ${a.company}, at an annual salary of $58,000, starting in three weeks. Please find the details in the attached offer letter and let us know your decision by Friday.\n\nCongratulations,\nJordan Recruiter\n${a.company}`, hoursAgo: 0.5 });
    if (kind === "inquiry") out.push({ to: cand.email, from, subject: `Quick question about your application`, body: `Hi ${cand.first},\n\nI came across your application for ${a.title} at ${a.company}. Could you tell me your earliest start date?\n\nJordan`, hoursAgo: 1 });
    if (kind === "code") out.push({ to: cand.email, from: `${a.company} Careers <careers@${dom(a.company)}>`, subject: `Your verification code`, body: `Your ${a.company} careers verification code is 482913. It expires in 10 minutes.`, hoursAgo: 0.1 });
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.GMAIL_STUB_PORT || 56814);
  makeStub().server.listen(port, "127.0.0.1", () => console.log(`gmail stand-in on ${port}`));
}
