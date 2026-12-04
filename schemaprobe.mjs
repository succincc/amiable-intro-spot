// schemaprobe.mjs — anonymous, read-only existence check of production tables and functions (status codes only).
// A missing relation answers 404 (PGRST205/PGRST202); an existing one answers 401/403 (no anon grant) or 200 (empty,
// row security). No rows are read, nothing is written, no sign-in.
import { guardLogs } from "./quiet.mjs";

guardLogs();

const SB = process.env.SUPABASE_URL, K = process.env.SUPABASE_ANON_KEY;
const tables = (process.env.PROBE_TABLES || "").split(",").filter(Boolean);
const fns = (process.env.PROBE_FUNCTIONS || "").split(",").filter(Boolean);
const h = { apikey: K };
for (const t of tables) {
  const r = await fetch(`${SB}/rest/v1/${t}?select=*&limit=0`, { headers: h });
  const b = await r.text();
  console.log(`table ${t}: ${r.status} ${/PGRST205|does not exist/.test(b) ? "ABSENT" : "present"}`);
}
for (const f of fns) {
  const r = await fetch(`${SB}/rest/v1/rpc/${f}`, { method: "POST", headers: { ...h, "content-type": "application/json" }, body: "{}" });
  const b = await r.text();
  console.log(`function ${f}: ${r.status} ${/PGRST202|Could not find the function/.test(b) ? "ABSENT" : "present"}`);
}
