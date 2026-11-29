// ZipRecruiter's own search, as zipmcp.mjs asks it, against a stand-in
// endpoint over real HTTP on this machine: nothing real is asked. What
// unit.mjs checks with stand-in answers is checked here with a real
// request and reply (headers, an event-stream body, a 403 page, a 429).
//
//   node loadtest/zip-standin.mjs
//
// Prints one JSON line; exits 1 on any failure.
import "../quiet.mjs";
import http from "node:http";
import { runSearch } from "../zipmcp.mjs";

let mode = "ok";
const seen = [];
const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    const msg = JSON.parse(body || "{}");
    seen.push({ method: msg.method, tool: msg.params?.name ?? null, session: req.headers["mcp-session-id"] ?? null, version: req.headers["mcp-protocol-version"] ?? null, accept: req.headers.accept });
    if (mode === "403") { res.writeHead(403, { "Content-Type": "text/html", Server: "edge" }); return res.end("<html><body><h1>Access Denied</h1></body></html>"); }
    if (mode === "429" && msg.method === "tools/call" && seen.filter((s) => s.method === "tools/call").length > 1) { res.writeHead(429, { "Retry-After": "120" }); return res.end("slow down"); }
    if (msg.method === "notifications/initialized") { res.writeHead(202); return res.end(); }
    const result = msg.method === "initialize" ? { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "stand-in", version: "0" } }
      : msg.method === "tools/list" ? { tools: [
        { name: "apply_to_job", description: "A tool that must never be called" },
        { name: "search_jobs", annotations: { readOnlyHint: true }, inputSchema: { type: "object", properties: { search: { type: "string" }, location: { type: "string" }, radius: { type: "integer" }, days: { type: "integer", enum: [1, 5, 10, 30] }, offset: { type: "integer", minimum: 0, maximum: 5 } } } },
      ] }
      : { content: [{ type: "text", text: JSON.stringify({ jobs: Array.from({ length: 5 }, (_, i) => ({ title: "Store Manager", hiring_company: { name: `Example Goods ${i}` }, posted_time: new Date().toISOString() })) }) }] };
    // The streamable transport's event-stream answer, as a real endpoint may give it.
    res.writeHead(200, { "Content-Type": "text/event-stream", "Mcp-Session-Id": "stand-in-session" });
    res.end(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: msg.id, result })}\n\n`);
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const to = `http://127.0.0.1:${server.address().port}/mcp`;
// The client's own requests, sent to this machine instead of the endpoint.
const fetchImpl = (_url, init) => fetch(to, init);
const quick = { pause: async () => {}, pauseMs: 0 };
const fail = [];
const out = {};

const ok = await runSearch({ titles: ["Store Manager"], where: "Exampleton, NJ", fetchImpl, ...quick });
const calls = seen.filter((s) => s.method === "tools/call");
out.answered = { outcome: ok.outcome, status: ok.http_status, calls: ok.calls, postings: ok.postings, tool: ok.tool, toolsOffered: ok.tools.length };
if (ok.outcome !== "answered" || ok.http_status !== 200 || ok.postings !== 10 || ok.tool !== "search_jobs") fail.push(`a search that goes through: ${JSON.stringify(out.answered)}`);
if (!calls.length || !calls.every((c) => c.tool === "search_jobs" && c.session === "stand-in-session" && c.version === "2025-06-18")) fail.push("a call went without the session, without the endpoint's protocol version, or to a tool that is not the search");
if (seen.some((s) => s.tool === "apply_to_job")) fail.push("a tool that applies was called");

mode = "403"; seen.length = 0;
const no = await runSearch({ titles: ["Store Manager", "Cashier"], where: "Exampleton, NJ", fetchImpl, ...quick });
out.refused = { outcome: no.outcome, status: no.http_status, calls: no.calls, requests: seen.length };
if (no.outcome !== "refused" || no.http_status !== 403 || seen.length !== 1 || no.postings !== 0) fail.push(`a refusal at the door: ${JSON.stringify(out.refused)}`);

mode = "429"; seen.length = 0;
const slow = await runSearch({ titles: ["Store Manager", "Cashier"], where: "Exampleton, NJ", fetchImpl, ...quick });
out.limited = { outcome: slow.outcome, status: slow.http_status, postings: slow.postings, searches: seen.filter((s) => s.method === "tools/call").length };
if (slow.outcome !== "limited" || slow.http_status !== 429 || slow.postings !== 5 || out.limited.searches !== 2) fail.push(`a limit part-way: ${JSON.stringify(out.limited)}`);

server.close();
const gone = await runSearch({ titles: ["Store Manager"], where: "Exampleton, NJ", fetchImpl, ...quick, timeoutMs: 3000 });
out.unreachable = { outcome: gone.outcome, status: gone.http_status };
if (gone.outcome !== "unreachable" || gone.http_status !== 0) fail.push(`no answer at all: ${JSON.stringify(out.unreachable)}`);

out.failures = fail;
console.log(JSON.stringify(out));
process.exit(fail.length ? 1 : 0);
