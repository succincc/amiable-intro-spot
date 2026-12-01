// A loopback stand-in for an OpenAI-compatible model (answers.mjs LOCAL_AI_URL),
// for the mock stack's fixture assessment only (mock2.mjs). It is NOT a model:
// it answers a pick-one question from the fixture assessment's own answer key
// (portal.mjs /assess/<n>), copying the allowed answer word for word, and
// UNKNOWN to anything else. Every ask is counted (GET /_asked); nothing leaves
// this machine.
//
//   MODEL_STUB_PORT=56927 node loadtest/e2e/modelstub.mjs
import http from "node:http";

// The fixture's questions and their right answers (portal.mjs).
const KEY = [
  [/spreadsheet program/i, /^Microsoft Excel$/],
  [/CRM stand for/i, /^Customer relationship management$/],
];
const asked = { models: 0, chats: 0, answered: 0, unknown: 0 };
const port = Number(process.env.MODEL_STUB_PORT || 56927);
http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const send = (code, o) => res.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify(o));
    const p = new URL(req.url, "http://x").pathname;
    if (p === "/_asked") return send(200, asked);
    if (p.endsWith("/models")) { asked.models++; return send(200, { data: [{ id: "fixture-answer-key" }] }); }
    if (p.endsWith("/chat/completions")) {
      asked.chats++;
      const text = String(JSON.parse(Buffer.concat(chunks).toString() || "{}")?.messages?.at(-1)?.content ?? "");
      const question = /Question:\n([\s\S]*?)\n\nAllowed answers:/.exec(text)?.[1] ?? "";
      const options = (/Allowed answers:\n([\s\S]*?)\n\n/.exec(text)?.[1] ?? "").split("\n").map((l) => l.replace(/^\d+\.\s*/, "").trim()).filter(Boolean);
      const rule = KEY.find(([q]) => q.test(question));
      const pick = rule ? options.find((o) => rule[1].test(o)) : null;
      pick ? asked.answered++ : asked.unknown++;
      return send(200, { choices: [{ message: { role: "assistant", content: pick ?? "UNKNOWN" } }] });
    }
    send(404, { error: "not here" });
  });
}).listen(port, "127.0.0.1", () => console.log(`model stand-in on ${port}`));
