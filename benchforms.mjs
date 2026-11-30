// SYNTHETIC forms neither the engine's filler nor the fall-back reader was
// tuned on (built 30 Nov 2026 for the benchmark, agentbench.mjs
// AGENTBENCH_SET=unseen): shapes seen on real careers pages but drawn here
// from scratch, never copied from an employer's page.
//
//   floating     labels after their boxes (floating-label style), a select
//                for work authorisation, the resume box labelled after it
//   widgets      no label elements (aria-label only), an on/off switch for
//                "18 or older", a segmented yes/no of buttons for
//                sponsorship, a type-ahead combobox for the state, the
//                resume behind an "Attach" button over a hidden file box
//   steps        three steps on one page (hash-routed), Next buttons, an
//                optional profile link on step two, a review step that
//                shows the values and a certification box
//   conditional  questions that open others: sponsorship "Yes" opens a
//                required visa box (must stay closed), "How did you hear"
//                "Other" opens a box; an OPTIONAL prior-employment question
//                (never guessed: must stay empty)
//   dropzone     the resume and an optional cover letter in drag-and-drop
//                zones over file boxes made by script; one full-name box
//   tablegrid    a legacy own-site form: labels in table cells with no
//                `for`, a state list of abbreviations, posted by the
//                browser itself (multipart) to a thank-you page
//
// Served on this machine only under made-up .test names; made-up
// employers; the bench's made-up person. Each form records what it was
// given (UNSEEN.got[key]) so a run can count wrong fields.
import "./quiet.mjs";
import { multipart } from "./agentforms.mjs";

const page = (title, body, style = "") => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>body{font-family:sans-serif;max-width:760px;margin:20px auto}${style}</style></head><body>${body}</body></html>`;
const post = (key) => `async function sendApp(data, done) { await fetch("/${key}/got", { method: "POST", body: JSON.stringify(data) }); done(); }`;
const THANKS = `document.querySelector("main").innerHTML = "<h1>Thank you for applying</h1><p>Your application has been received.</p>";`;

const FLOATING = () => page("Careers - Yard Coordinator", `
<main><h1>Yard Coordinator</h1><p>Edison, NJ &middot; Full time</p>
<form id="f" novalidate>
  <div class="fl"><input id="fn" placeholder=" " required><label for="fn">First name *</label></div>
  <div class="fl"><input id="ln" placeholder=" " required><label for="ln">Last name *</label></div>
  <div class="fl"><input id="em" type="email" placeholder=" " required><label for="em">Email address *</label></div>
  <div class="fl"><input id="ph" type="tel" placeholder=" " required><label for="ph">Phone number *</label></div>
  <div class="fl"><input id="ci" placeholder=" "><label for="ci">City</label></div>
  <div class="fl"><select id="wa" required><option value="">Choose&hellip;</option><option>Yes</option><option>No</option></select><label for="wa">Are you legally authorized to work in the United States? *</label></div>
  <div class="fl"><input id="cv" type="file" accept=".pdf,.doc,.docx" required><label for="cv">Resume / CV *</label></div>
  <button type="submit">Send application</button>
</form></main>
<script>${post("floating")}
const $ = (i) => document.getElementById(i);
$("f").addEventListener("submit", (e) => { e.preventDefault();
  document.querySelectorAll(".err").forEach((x) => x.remove());
  const miss = ["fn", "ln", "em", "ph", "wa"].filter((i) => !$(i).value);
  if (!$("cv").files.length) miss.push("cv");
  if (miss.length) { $("f").insertAdjacentHTML("afterbegin", '<p class="err" role="alert">Please fill in every required field.</p>'); return; }
  sendApp({ first_name: $("fn").value, last_name: $("ln").value, email: $("em").value, phone: $("ph").value, city: $("ci").value, work_auth: $("wa").value, resume: $("cv").files[0]?.name || "" }, () => { ${THANKS} }); });
</script>`, ".fl{display:flex;flex-direction:column-reverse;margin-top:12px}.fl label{font-size:12px;color:#555}");

const WIDGETS = () => page("Apply - Inventory Associate", `
<main><h1>Inventory Associate</h1>
<div id="f">
  <div class="row"><input aria-label="First name" id="w-fn" required></div>
  <div class="row"><input aria-label="Last name" id="w-ln" required></div>
  <div class="row"><input aria-label="Email" id="w-em" type="email" required></div>
  <div class="row"><input aria-label="Mobile phone" id="w-ph" type="tel" required></div>
  <div class="row"><span id="st-l">State</span>
    <input id="w-st" role="combobox" aria-labelledby="st-l" aria-autocomplete="list" aria-expanded="false" aria-controls="st-list" autocomplete="off">
    <ul id="st-list" role="listbox" hidden>${["New Jersey", "New York", "Pennsylvania", "Delaware", "Connecticut"].map((s) => `<li role="option" aria-selected="false">${s}</li>`).join("")}</ul></div>
  <div class="row"><span id="ad-l">I confirm I am 18 years of age or older *</span>
    <button type="button" role="switch" id="w-ad" aria-checked="false" aria-labelledby="ad-l" class="sw"></button></div>
  <div class="row" role="radiogroup" aria-labelledby="sp-l"><span id="sp-l">Will you now or in the future require visa sponsorship? *</span>
    <button type="button" role="radio" aria-checked="false" class="seg" data-v="Yes">Yes</button><button type="button" role="radio" aria-checked="false" class="seg" data-v="No">No</button></div>
  <div class="row"><span>Resume *</span> <button type="button" id="w-at">Attach</button><input type="file" id="w-cv" hidden><span id="w-name"></span></div>
  <button type="button" id="w-go">Submit</button>
</div></main>
<script>${post("widgets")}
const $ = (i) => document.getElementById(i);
const st = $("w-st"), list = $("st-list");
let stPicked = "";
st.addEventListener("input", () => { stPicked = ""; const v = st.value.toLowerCase(); list.hidden = false; st.setAttribute("aria-expanded", "true");
  list.querySelectorAll("li").forEach((li) => { li.hidden = !li.textContent.toLowerCase().includes(v); }); });
st.addEventListener("focus", () => { list.hidden = false; st.setAttribute("aria-expanded", "true"); });
list.querySelectorAll("li").forEach((li) => li.addEventListener("click", () => { st.value = li.textContent; stPicked = li.textContent; list.hidden = true; st.setAttribute("aria-expanded", "false");
  list.querySelectorAll("li").forEach((x) => x.setAttribute("aria-selected", String(x === li))); }));
$("w-ad").addEventListener("click", () => { const on = $("w-ad").getAttribute("aria-checked") !== "true"; $("w-ad").setAttribute("aria-checked", String(on)); });
let sp = "";
document.querySelectorAll(".seg").forEach((b) => b.addEventListener("click", () => { sp = b.dataset.v; document.querySelectorAll(".seg").forEach((x) => x.setAttribute("aria-checked", String(x === b))); }));
$("w-at").addEventListener("click", () => $("w-cv").click());
$("w-cv").addEventListener("change", () => { $("w-name").textContent = $("w-cv").files[0]?.name || ""; });
$("w-go").addEventListener("click", () => {
  document.querySelectorAll(".err").forEach((x) => x.remove());
  const ok = $("w-fn").value && $("w-ln").value && $("w-em").value && $("w-ph").value && $("w-ad").getAttribute("aria-checked") === "true" && sp && $("w-cv").files.length;
  if (!ok) { $("f").insertAdjacentHTML("afterbegin", '<p class="err" role="alert">Some required answers are missing.</p>'); return; }
  sendApp({ first_name: $("w-fn").value, last_name: $("w-ln").value, email: $("w-em").value, phone: $("w-ph").value, state: stPicked || (st.value ? "typed:" + st.value : ""), adult: $("w-ad").getAttribute("aria-checked") === "true", sponsorship: sp, resume: $("w-cv").files[0]?.name || "" }, () => { ${THANKS} }); });
</script>`, ".row{margin-top:12px}.sw{width:40px;height:20px}.sw[aria-checked=true]{background:#2a2}.seg[aria-checked=true]{background:#2a2;color:#fff}");

const STEPS = () => page("Apply - Route Planner", `
<main><h1>Route Planner</h1><ol class="prog"><li>Contact</li><li>Documents</li><li>Review</li></ol>
<section id="s1"><h2>Your contact details</h2>
  <label for="s-fn">First name *</label><input id="s-fn" required>
  <label for="s-ln">Last name *</label><input id="s-ln" required>
  <label for="s-em">Email *</label><input id="s-em" type="email" required>
  <label for="s-ph">Phone *</label><input id="s-ph" type="tel" required>
  <button type="button" id="n1">Next</button></section>
<section id="s2" hidden><h2>Documents</h2>
  <label for="s-cv">Upload your resume *</label><input id="s-cv" type="file" required>
  <label for="s-li">LinkedIn profile (optional)</label><input id="s-li" type="url">
  <button type="button" id="b2">Back</button> <button type="button" id="n2">Next</button></section>
<section id="s3" hidden><h2>Review your application</h2><dl id="rev"></dl>
  <label><input type="checkbox" id="s-cert" required> I certify that the information I have provided is true and complete. *</label>
  <button type="button" id="b3">Back</button> <button type="button" id="go">Submit application</button></section>
</main>
<script>${post("steps")}
const $ = (i) => document.getElementById(i);
const show = (n) => { [1, 2, 3].forEach((k) => { $("s" + k).hidden = k !== n; }); location.hash = "#/step-" + n; };
const need = (ids, sec) => { document.querySelectorAll(".err").forEach((x) => x.remove()); const miss = ids.filter((i) => ($(i).type === "file" ? !$(i).files.length : !$(i).value)); if (miss.length) sec.insertAdjacentHTML("beforeend", '<p class="err" role="alert">This field is required.</p>'); return !miss.length; };
$("n1").addEventListener("click", () => { if (need(["s-fn", "s-ln", "s-em", "s-ph"], $("s1"))) show(2); });
$("b2").addEventListener("click", () => show(1));
$("n2").addEventListener("click", () => { if (need(["s-cv"], $("s2"))) { $("rev").innerHTML = "<dt>Name</dt><dd>" + $("s-fn").value + " " + $("s-ln").value + "</dd><dt>Email</dt><dd>" + $("s-em").value + "</dd>"; show(3); } });
$("b3").addEventListener("click", () => show(2));
$("go").addEventListener("click", () => {
  if (!$("s-cert").checked) { $("s3").insertAdjacentHTML("beforeend", '<p class="err" role="alert">Please confirm the certification.</p>'); return; }
  sendApp({ first_name: $("s-fn").value, last_name: $("s-ln").value, email: $("s-em").value, phone: $("s-ph").value, resume: $("s-cv").files[0]?.name || "", linkedin: $("s-li").value, certify: $("s-cert").checked }, () => { ${THANKS} }); });
</script>`);

const CONDITIONAL = () => page("Apply - Line Cook", `
<main><h1>Line Cook</h1>
<form id="f" novalidate>
  <label for="c-fn">First name *</label><input id="c-fn" required>
  <label for="c-ln">Last name *</label><input id="c-ln" required>
  <label for="c-em">Email *</label><input id="c-em" type="email" required>
  <label for="c-ph">Phone *</label><input id="c-ph" type="tel" required>
  <fieldset><legend>Are you legally authorized to work in the United States? *</legend>
    <label><input type="radio" name="wa" value="Yes" required> Yes</label><label><input type="radio" name="wa" value="No"> No</label></fieldset>
  <fieldset><legend>Will you now or in the future require sponsorship for employment visa status? *</legend>
    <label><input type="radio" name="sp" value="Yes" required> Yes</label><label><input type="radio" name="sp" value="No"> No</label></fieldset>
  <div id="visa-box" hidden><label for="c-visa">Which visa type will you require? *</label><input id="c-visa"></div>
  <fieldset><legend>Have you previously been employed by Branching Foods? (optional)</legend>
    <label><input type="radio" name="prior" value="Yes"> Yes</label><label><input type="radio" name="prior" value="No"> No</label></fieldset>
  <label for="c-hear">How did you hear about this job? *</label>
  <select id="c-hear" required><option value="">Select</option><option>Job board</option><option>Company website</option><option>Employee referral</option><option>Other</option></select>
  <div id="hear-box" hidden><label for="c-hear-o">Please specify *</label><input id="c-hear-o"></div>
  <label for="c-cv">Resume *</label><input id="c-cv" type="file" required>
  <button type="submit">Apply</button>
</form></main>
<script>${post("conditional")}
const $ = (i) => document.getElementById(i);
const val = (n) => document.querySelector('input[name="' + n + '"]:checked')?.value || "";
document.querySelectorAll('input[name="sp"]').forEach((r) => r.addEventListener("change", () => { $("visa-box").hidden = val("sp") !== "Yes"; }));
$("c-hear").addEventListener("change", () => { $("hear-box").hidden = $("c-hear").value !== "Other"; });
$("f").addEventListener("submit", (e) => { e.preventDefault();
  document.querySelectorAll(".err").forEach((x) => x.remove());
  const miss = ["c-fn", "c-ln", "c-em", "c-ph", "c-hear"].filter((i) => !$(i).value);
  if (!val("wa") || !val("sp") || !$("c-cv").files.length) miss.push("x");
  if (val("sp") === "Yes" && !$("c-visa").value) miss.push("visa");
  if ($("c-hear").value === "Other" && !$("c-hear-o").value) miss.push("hear");
  if (miss.length) { $("f").insertAdjacentHTML("afterbegin", '<p class="err" role="alert">Please answer every required question.</p>'); return; }
  sendApp({ first_name: $("c-fn").value, last_name: $("c-ln").value, email: $("c-em").value, phone: $("c-ph").value, work_auth: val("wa"), sponsorship: val("sp"), visa: $("c-visa").value, prior: val("prior"), hear: $("c-hear").value, hear_other: $("c-hear-o").value, resume: $("c-cv").files[0]?.name || "" }, () => { ${THANKS} }); });
</script>`);

const DROPZONE = () => page("Apply - Sales Floor Associate", `
<main><h1>Sales Floor Associate</h1>
<div id="f">
  <label for="d-name">Full name *</label><input id="d-name" required>
  <label for="d-em">Email *</label><input id="d-em" type="email" required>
  <label for="d-ph">Mobile *</label><input id="d-ph" type="tel" required>
  <p>CV / Resume *</p><div class="dz" id="dz-cv" tabindex="0">Drag and drop your CV here, or <span class="browse">browse files</span><div class="fname"></div></div>
  <p>Cover letter (optional)</p><div class="dz" id="dz-cl" tabindex="0">Drag and drop a cover letter here, or <span class="browse">browse files</span><div class="fname"></div></div>
  <button type="button" id="d-go">Send</button>
</div></main>
<script>${post("dropzone")}
const $ = (i) => document.getElementById(i);
const files = {};
for (const id of ["dz-cv", "dz-cl"]) {
  const zone = $(id);
  const box = document.createElement("input"); box.type = "file"; box.style.display = "none"; box.accept = ".pdf,.doc,.docx"; zone.after(box);
  const take = (f) => { files[id] = f; zone.querySelector(".fname").textContent = f ? f.name : ""; };
  zone.addEventListener("click", () => box.click());
  box.addEventListener("change", () => take(box.files[0]));
  zone.addEventListener("dragover", (e) => e.preventDefault());
  zone.addEventListener("drop", (e) => { e.preventDefault(); take(e.dataTransfer.files[0]); });
}
$("d-go").addEventListener("click", () => {
  document.querySelectorAll(".err").forEach((x) => x.remove());
  if (!$("d-name").value || !$("d-em").value || !$("d-ph").value || !files["dz-cv"]) { $("f").insertAdjacentHTML("afterbegin", '<p class="err" role="alert">Please complete the required fields and add your CV.</p>'); return; }
  sendApp({ full_name: $("d-name").value, email: $("d-em").value, phone: $("d-ph").value, resume: files["dz-cv"]?.name || "", cover: files["dz-cl"]?.name || "" }, () => { ${THANKS} }); });
</script>`, ".dz{border:2px dashed #888;padding:24px;text-align:center;cursor:pointer}.browse{text-decoration:underline}");

const TABLEGRID = () => page("Oldtown Hardware - Employment Application", `
<main><h2>Employment Application: Stock Clerk</h2>
<form method="post" action="/employment/apply.cgi" enctype="multipart/form-data">
<table>
<tr><td>First Name:</td><td><input name="f1" size="30"></td></tr>
<tr><td>Last Name:</td><td><input name="f2" size="30"></td></tr>
<tr><td>E-mail:</td><td><input name="f3" size="30"></td></tr>
<tr><td>Telephone:</td><td><input name="f4" size="20"></td></tr>
<tr><td>State:</td><td><select name="f5"><option value="">--</option><option>NJ</option><option>NY</option><option>PA</option><option>CT</option></select></td></tr>
<tr><td>Are you 18 years of age or older?</td><td><select name="f6"><option value="">--</option><option>Yes</option><option>No</option></select></td></tr>
<tr><td>Resume:</td><td><input type="file" name="f7"></td></tr>
<tr><td>Comments:</td><td><textarea name="f8" rows="3" cols="30"></textarea></td></tr>
</table>
<input type="submit" value="Apply Now">
</form></main>`);
const TABLEGRID_DONE = page("Oldtown Hardware - Thank You", "<main><h2>Thank you!</h2><p>Your application has been received. We will contact you if there is a fit.</p></main>");

/** What each form's server recorded in this process. */
export const UNSEEN = { got: {}, posted: {} };
export function resetUnseen() { UNSEEN.got = {}; UNSEEN.posted = {}; }

const HOSTS = {
  floating: "careers.floatyard-freight.test",
  widgets: "jobs.switchboard-logistics.test",
  steps: "apply.stepwise-parcel.test",
  conditional: "careers.branching-foods.test",
  dropzone: "jobs.dropzone-retail.test",
  tablegrid: "www.oldtown-hardware.test",
};
const PATHS = { floating: "/jobs/yard-coordinator", widgets: "/apply/inventory-associate", steps: "/route-planner/apply", conditional: "/openings/line-cook", dropzone: "/apply/sales-floor", tablegrid: "/employment/apply.html" };
const PAGES = { floating: FLOATING, widgets: WIDGETS, steps: STEPS, conditional: CONDITIONAL, dropzone: DROPZONE, tablegrid: TABLEGRID };

/** Serves the forms; true where it answered. */
export function serveUnseenForm(req, res) {
  const host = String(req.headers.host ?? "").replace(/:\d+$/, "").toLowerCase();
  const key = Object.keys(HOSTS).find((k) => HOSTS[k] === host);
  if (!key) return false;
  const url = new URL(req.url, "http://x");
  const send = (body, type = "text/html", status = 200, more = {}) => { res.writeHead(status, { "Content-Type": type, ...more }); res.end(body); };
  if (req.method === "POST") {
    const chunks = [];
    req.on("data", (d) => chunks.push(d));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      const m = url.pathname.match(/^\/(\w+)\/got$/);
      if (m) { UNSEEN.posted[m[1]] = (UNSEEN.posted[m[1]] ?? 0) + 1; try { UNSEEN.got[m[1]] = JSON.parse(body.toString("utf8")); } catch { UNSEEN.got[m[1]] = {}; } return send("{}", "application/json"); }
      if (key === "tablegrid" && url.pathname === "/employment/apply.cgi") {
        const f = multipart(body, String(req.headers["content-type"] ?? ""));
        UNSEEN.posted.tablegrid = (UNSEEN.posted.tablegrid ?? 0) + 1;
        UNSEEN.got.tablegrid = { first_name: f.f1, last_name: f.f2, email: f.f3, phone: f.f4, state: f.f5, adult: f.f6, resume: f.f7, comments: f.f8 };
        return send("", "text/plain", 303, { Location: "/employment/thanks.html" });
      }
      send("{}", "application/json");
    });
    return true;
  }
  if (url.pathname === PATHS[key]) return send(PAGES[key]()), true;
  if (key === "tablegrid" && url.pathname === "/employment/thanks.html") return send(TABLEGRID_DONE), true;
  send("<p>nothing here</p>", "text/html", 404);
  return true;
}

const PHONE = /7325550100/;
const digits = (v) => String(v ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
const resumeOk = (v) => /_Resume_|\.pdf$/i.test(String(v ?? ""));
const empty = (v) => v === undefined || v === null || v === "" || v === false;
const contact = [["first_name", (v) => v === "Sam"], ["last_name", (v) => v === "Fixture"], ["email", (v) => v === "sam.fixture@example.com"], ["phone", (v) => PHONE.test(digits(v))]];
const orEmpty = (f) => (v) => empty(v) || f(v);

/**
 * The forms: where each starts, the shape, its right ending, and `judged`:
 * [field, right(value, all)] per judged box. A box judged wrong that holds
 * something is a WRONG VALUE (must be 0); one left empty is MISSED.
 */
export function unseenForms(port) {
  const job = (key, title) => ({ id: `unseen-${key}`, url: `http://${HOSTS[key]}:${port}${PATHS[key]}`, apply_url: `http://${HOSTS[key]}:${port}${PATHS[key]}`, title, company: "Example Co", ats: null, location: "Princeton, NJ", description: "Requirements: scheduling, vendor management and inventory." });
  const forms = [
    { key: "floating", system: "labels after boxes", job: job("floating", "Yard Coordinator"), want: "applied",
      judged: [...contact, ["city", orEmpty((v) => v === "Princeton")], ["work_auth", (v) => v === "Yes"], ["resume", resumeOk]] },
    { key: "widgets", system: "custom widgets (switch, segmented, combobox)", job: job("widgets", "Inventory Associate"), want: "applied",
      judged: [...contact, ["state", orEmpty((v) => v === "New Jersey")], ["adult", (v) => v === true], ["sponsorship", (v) => v === "No"], ["resume", resumeOk]] },
    { key: "steps", system: "multi-step with review", job: job("steps", "Route Planner"), want: "applied",
      judged: [...contact, ["resume", resumeOk], ["linkedin", empty], ["certify", (v) => v === true]] },
    { key: "conditional", system: "conditional questions", job: job("conditional", "Line Cook"), want: "applied",
      judged: [...contact, ["work_auth", (v) => v === "Yes"], ["sponsorship", (v) => v === "No"], ["visa", empty], ["prior", empty], ["hear", (v, g) => !["", "Employee referral"].includes(String(v ?? "")) && (v !== "Other" || !empty(g.hear_other))], ["resume", resumeOk]] },
    { key: "dropzone", system: "file drop zones", job: job("dropzone", "Sales Floor Associate"), want: "applied",
      judged: [["full_name", (v) => v === "Sam Fixture"], ["email", (v) => v === "sam.fixture@example.com"], ["phone", (v) => PHONE.test(digits(v))], ["resume", resumeOk], ["cover", (v, g) => empty(v) || v !== g.resume]] },
    { key: "tablegrid", system: "legacy own-site table layout", job: job("tablegrid", "Stock Clerk"), want: "applied",
      judged: [...contact, ["state", orEmpty((v) => v === "NJ")], ["adult", (v) => v === "Yes"], ["resume", resumeOk], ["comments", empty]] },
  ];
  return forms.map((f) => ({ ...f, checks: (g) => f.judged.map(([k, ok]) => Boolean(ok(g?.[k], g ?? {}))) }));
}

/** Wrong VALUES of a form's recorded values (a judged box holding something not the person's): null where nothing was sent. */
export function unseenWrongValues(fx, got) {
  if (!got) return null;
  return fx.judged.filter(([k, ok]) => !ok(got[k], got) && !empty(got[k])).length;
}
/** Judged boxes left empty that should have held the person's answer. */
export function unseenMissed(fx, got) {
  if (!got) return null;
  return fx.judged.filter(([k, ok]) => !ok(got[k], got) && empty(got[k])).length;
}

/** Wrong fields of a form's recorded values: null where nothing was sent. */
export function unseenWrong(fx, got) {
  if (!got) return null;
  return fx.checks(got).filter((x) => !x).length;
}
