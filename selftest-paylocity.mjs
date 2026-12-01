// A Paylocity posting and its application, as recruiting.paylocity.com draws
// them, for selftest.mjs. Made-up employer and person; nothing leaves the
// machine.
//
// The shape modelled (boards.mjs reads these boards in production: 23 boards,
// 290 postings read on 30 Nov, adp/boards run 46525245622): the board lists
// postings at /Recruiting/Jobs/Details/<id>; a posting's page carries an
// Apply link to /Recruiting/Jobs/Apply/<id>, an application that takes a
// visitor without an account: a third party's "Apply with Indeed" above the
// form (never pressed), the resume, the person's name, email, phone and
// address with a list of states, how they heard of the posting (optional),
// the employer's own question, voluntary self-identification, and an
// electronic signature (the name typed, a box to agree) before "Submit
// Application". What the page was given is told to the test's own server.
// The application page's real markup is to be confirmed by sysprobe.mjs and
// the rehearsal in docs/completion/fc-plat.md; nothing here is copied from
// a real employer.
//
// `mode`:
//   "pass"   — sent, and Paylocity's thank-you drawn in place of the form.
//   "signin" — the posting's Apply opens a sign-in with a password box and
//              no form (a board set to take only accounts): the person's.
//   "address" — the shape production met on 30 Nov (apply.yml 46532019533,
//              46533737685; paylocity.mjs): boxes named only info.firstname
//              and the like, and the home address block — Country and State
//              as Paylocity's pick-one (an empty box, the choice drawn beside
//              it in a frame `<id>-input-base`; State's list opens on a
//              press, not on typing), Address Line 1 a role=combobox that
//              suggests an unrelated address as one types and takes what is
//              typed — then "Next Step" and "Submit Application".
//   "howheard" — as "address", with the box production met on 1 Dec (apply
//              run 46729012098): a required pick-one named only
//              info.howDidYouHearAboutUs, no words beside it, whose own error
//              line "Please select an option" refuses "Next Step".
//   "address2" — as "address", with a second address block of other ids
//              that nothing on file answers: never given the home address;
//              the application waits for the person.
//   "workhist" — as "address", with a Work History part: the employer's
//              name, the title, and that employer's address block
//              (production's ids, public-candidate-work-history-address-0-*) — the part production met (rehearsal
//              46543365658: 6 required work-history address items). Its
//              boxes are given only an address the person confirmed or
//              their own town settled (employerhistory.mjs); `SEEN.got`
//              carries what the block held when sent.

export const PAYLOCITY_PATH = "/Recruiting/Jobs";

export const SEEN = { submits: 0, thirdParty: 0, got: null, signinTyped: 0, wh: null };
export function resetSeen() { SEEN.submits = 0; SEEN.thirdParty = 0; SEEN.got = null; SEEN.signinTyped = 0; SEEN.wh = null; }

const STATES = ["Alabama", "Alaska", "Arizona", "California", "Connecticut", "Delaware", "New Jersey", "New York", "Pennsylvania"]
  .map((s) => `<option value="${s === "New Jersey" ? "NJ" : s.slice(0, 2).toUpperCase()}">${s}</option>`).join("");

export function paylocityDetails(id, mode = "pass") {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Dock Coordinator - Fixture Payroll Co Careers</title></head><body>
<header><a href="/recruiting/jobs/All/0b1c2d3e-1111-2222-3333-444455556666">View All Jobs</a></header>
<main class="job-preview">
  <h1 class="job-preview-title">Dock Coordinator</h1>
  <div class="job-preview-details">Princeton, NJ &middot; Full Time</div>
  <section class="job-listing-description"><p>Receive and count stock. Keep the dock schedule.</p></section>
  <div class="job-preview-apply"><a class="btn btn-primary" href="${PAYLOCITY_PATH}/Apply/${id}${mode === "pass" ? "" : `?mode=${mode}`}">Apply</a></div>
</main>
<script>window.pageData = {"Job":{"JobId":${Number(id) || 0},"JobTitle":"Dock Coordinator"}};</script>
</body></html>`;
}

const SIGNIN = `<!doctype html><html><head><title>Sign In</title></head><body>
<h1>Sign in to apply</h1>
<form method="post" action="${PAYLOCITY_PATH}/signin">
  <p><label for="u">Email</label><input id="u" name="u" type="email"></p>
  <p><label for="p">Password</label><input id="p" name="p" type="password"></p>
  <p><button type="submit">Sign In</button></p>
</form>
<script>for (const id of ["u", "p"]) document.getElementById(id).addEventListener("input", () => fetch("${PAYLOCITY_PATH}/signin-typed", { method: "POST" }));</script>
</body></html>`;

const STATE_LINES = ["Alabama", "Alaska", "New Hampshire", "New Jersey", "New Mexico", "New York", "Pennsylvania"].map((s) => `<li role="option">${s}</li>`).join("");
const addressBlock = (suffix = "") => `
  <div class="pcty-input-select_"><div data-automation-id="public-site-address-country${suffix}-input-base" class="pcty-input-select-frame">
    <label for="public-site-address-country${suffix}">Country</label>
    <input id="public-site-address-country${suffix}" type="text" aria-haspopup="listbox" autocomplete="off" required>
    <span class="pcty-input-select-value">United States</span><button type="button" tabindex="-1" aria-label="open"><svg width="8" height="8" aria-hidden="true"><path d="M0 0L4 4L8 0"/></svg></button>
  </div></div>
  <div data-automation-id="public-site-address-address-1${suffix}">
    <label for="public-site-address-address-1${suffix}">Address Line 1</label>
    <input id="public-site-address-address-1${suffix}" type="text" role="combobox" aria-autocomplete="list" aria-expanded="false" ${suffix ? "" : 'aria-controls="addr-suggest"'} autocomplete="off" required>
    ${suffix ? "" : '<ul id="addr-suggest" role="listbox" hidden></ul>'}
  </div>
  <p><label for="public-site-address-address-2${suffix}">Address Line 2(optional)</label><input id="public-site-address-address-2${suffix}" type="text"></p>
  <p><label for="public-site-address-city${suffix}">City</label><input id="public-site-address-city${suffix}" type="text" required></p>
  <div class="pcty-input-select_"><div data-automation-id="public-site-address-us-state${suffix}-input-base" class="pcty-input-select-frame">
    <label for="public-site-address-us-state${suffix}">State</label>
    <input id="public-site-address-us-state${suffix}" type="text" aria-haspopup="listbox" autocomplete="off" required>
    <span class="pcty-input-select-value" data-empty="1">Select a state</span><button type="button" tabindex="-1" aria-label="open"><svg width="8" height="8" aria-hidden="true"><path d="M0 0L4 4L8 0"/></svg></button>
    <ul class="pcty-select-menu" role="listbox" hidden>${STATE_LINES}</ul>
  </div></div>
  <p><label for="public-site-address-zip${suffix}">Zip Code</label><input id="public-site-address-zip${suffix}" type="text" required></p>`;

function paylocityRealShape(id, mode) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Apply - Dock Coordinator</title></head><body>
<div id="react-root"><h1>Dock Coordinator</h1>
<form id="applicationForm" novalidate>
 <section id="step1">
  <h2>Contact Information</h2>
  <p><label for="fn">First Name</label><input id="fn" name="info.firstname" type="text" required></p>
  <p><label for="ln">Last Name</label><input id="ln" name="info.lastname" type="text" required></p>
  <p><label for="em">Email</label><input id="em" name="info.email" type="email" required></p>
  <p><label for="cp">Cell Phone</label><input id="cp" name="info.cellphone" type="tel" required></p>
  <p><label for="Resume">Resume *</label><input id="Resume" name="Resume" type="file" required></p>
  ${addressBlock("")}
  ${mode === "howheard" ? `<div class="pcty-input-select_"><div data-automation-id="info.howDidYouHearAboutUs-input-base" class="pcty-input-select-frame">
    <input id="info.howDidYouHearAboutUs" name="info.howDidYouHearAboutUs" type="text" aria-haspopup="listbox" autocomplete="off" required>
    <span class="pcty-input-select-value" data-empty="1">Select an option</span><button type="button" tabindex="-1" aria-label="open"><svg width="8" height="8" aria-hidden="true"><path d="M0 0L4 4L8 0"/></svg></button>
    <ul class="pcty-select-menu" role="listbox" hidden>${["Employee Referral", "Company Website", "Indeed", "LinkedIn", "Job Fair", "Staffing Agency", "Other"].map((x) => `<li role="option">${x}</li>`).join("")}</ul>
    <span id="info.howDidYouHearAboutUs-error" class="info.howDidYouHearAboutUs-error-message" hidden>Please select an option</span>
  </div></div>` : ""}
  ${mode === "address2" ? `<h3>Address history</h3>${addressBlock("-h1")}` : ""}
  ${mode === "workhist" ? `<section class="work-history-item"><h3>Work History</h3>
    <p><label for="public-candidate-work-history-0-employer">Employer Name</label><input id="public-candidate-work-history-0-employer" name="workHistory[0].employerName" type="text" required></p>
    <p><label for="public-candidate-work-history-0-title">Job Title</label><input id="public-candidate-work-history-0-title" name="workHistory[0].jobTitle" type="text"></p>
    ${addressBlock("-wh0").replaceAll("public-site-address-", "public-candidate-work-history-address-0-").replaceAll("-wh0", "")}
  </section>` : ""}
  <p><button type="button" id="next">Next Step</button></p>
 </section>
 <section id="step2" hidden>
  <h2>Review</h2>
  <p><button type="submit">Submit Application</button></p>
 </section>
 <div role="alert" id="err" style="display:none"></div>
</form></div>
<script>
  const f = document.getElementById("applicationForm");
  const sug = document.getElementById("addr-suggest");
  const line = document.getElementById("public-site-address-address-1");
  line.addEventListener("input", () => { sug.innerHTML = '<li role="option">99 Unrelated Rd, Elsewhere</li>'; sug.hidden = false; line.setAttribute("aria-expanded", "true"); });
  line.addEventListener("keydown", (e) => { if (e.key === "Escape") { sug.hidden = true; line.setAttribute("aria-expanded", "false"); } });
  sug.addEventListener("click", (e) => { if (e.target.matches("li")) { line.value = e.target.textContent; sug.hidden = true; } });
  for (const frame of document.querySelectorAll(".pcty-input-select-frame")) {
    const menu = frame.querySelector(".pcty-select-menu");
    const shown = frame.querySelector(".pcty-input-select-value");
    const box = frame.querySelector("input");
    // "address-typed" (production's canary 46579476108: "offered no options" on a press): the State list is a
    // searchable select drawn only as letters are typed, its lines plain divs with no role, filtered by the words.
    if (${JSON.stringify(mode)} === "address-typed" && /us-state/.test(box.id)) {
      if (menu) menu.remove();
      const typed = document.createElement("div");
      typed.className = "css-26l3qy-menu"; typed.hidden = true; frame.appendChild(typed);
      const NAMES = ["Alabama", "Alaska", "New Hampshire", "New Jersey", "New Mexico", "New York", "Pennsylvania"];
      box.addEventListener("input", () => {
        const q = box.value.trim().toLowerCase();
        const hits = q ? NAMES.filter((n) => n.toLowerCase().includes(q)) : [];
        typed.innerHTML = hits.map((n, i) => '<div class="css-yt9ioa-option" id="react-select-5-option-' + i + '" tabindex="-1">' + n + '</div>').join("");
        typed.hidden = !hits.length;
      });
      typed.addEventListener("click", (e) => { const o = e.target.closest("[id^=react-select-5-option-]"); if (o) { shown.textContent = o.textContent; shown.removeAttribute("data-empty"); box.value = ""; typed.hidden = true; } });
      continue;
    }
    const open = () => { if (menu) menu.hidden = false; };
    box.addEventListener("click", open);
    frame.querySelector("button").addEventListener("click", open);
    if (menu) menu.addEventListener("click", (e) => { if (e.target.matches("li")) { shown.textContent = e.target.textContent; shown.removeAttribute("data-empty"); menu.hidden = true; } });
  }
  // A work-history entry's boxes carry production's ids (rehearsal 46551627621): public-candidate-work-history-address-<n>-<box>.
  const idOf = (base, b) => (b === "-wh0" ? base.replace("public-site-address-", "public-candidate-work-history-address-0-") : base + b);
  const shownOf = (id) => document.querySelector('[data-automation-id="' + id + '-input-base"] .pcty-input-select-value');
  const blocks = ["", ${mode === "address2" ? '"-h1"' : mode === "workhist" ? '"-wh0"' : ""}].filter((x) => x !== undefined);
  const missing = () => {
    const out = [];
    for (const n of ["info.firstname", "info.lastname", "info.email", "info.cellphone"]) if (!f.elements[n].value.trim()) out.push(n);
    if (!f.elements["Resume"].files.length) out.push("Resume");
    {
      // production's refusal (apply run 46729012098): the box's own error line, "Please select an option".
      const hh = shownOf("info.howDidYouHearAboutUs");
      if (hh) { const empty = hh.hasAttribute("data-empty"); document.getElementById("info.howDidYouHearAboutUs-error").hidden = !empty; if (empty) out.push("howheard"); }
    }
    for (const b of blocks) {
      for (const id of ["public-site-address-address-1", "public-site-address-city", "public-site-address-zip"]) if (!document.getElementById(idOf(id, b)).value.trim()) out.push(idOf(id, b));
      if (shownOf(idOf("public-site-address-us-state", b)).hasAttribute("data-empty")) out.push("state" + b);
    }
    return out;
  };
  document.getElementById("next").addEventListener("click", () => {
    const m = missing();
    if (m.length) { const err = document.getElementById("err"); err.textContent = "Please complete all required fields."; err.style.display = "block"; return; }
    document.getElementById("step1").hidden = true; document.getElementById("step2").hidden = false;
  });
  f.addEventListener("submit", (e) => {
    e.preventDefault();
    if (missing().length) return;
    fetch("${PAYLOCITY_PATH}/Apply/${id}/submit", { method: "POST", body: JSON.stringify({
      first: f.elements["info.firstname"].value, last: f.elements["info.lastname"].value,
      line1: line.value, city: document.getElementById("public-site-address-city").value, zip: document.getElementById("public-site-address-zip").value,
      state: shownOf("public-site-address-us-state").textContent, country: shownOf("public-site-address-country").textContent,
      resume: f.elements["Resume"].files[0]?.name ?? null,
      heard: shownOf("info.howDidYouHearAboutUs")?.textContent ?? null,
      wh: document.getElementById("public-candidate-work-history-0-employer") ? {
        employer: document.getElementById("public-candidate-work-history-0-employer").value,
        line1: document.getElementById("public-candidate-work-history-address-0-address-1").value, city: document.getElementById("public-candidate-work-history-address-0-city").value,
        zip: document.getElementById("public-candidate-work-history-address-0-zip").value, state: shownOf("public-candidate-work-history-address-0-us-state").textContent,
      } : null,
    }) }).then(() => { document.getElementById("react-root").innerHTML = "<h2>Thank you for applying!</h2><p>Your application has been submitted successfully.</p>"; });
  });
  // What the work-history block holds whenever a box changes, for the test (made-up data only).
  f.addEventListener("input", () => {
    const g = (id) => document.getElementById(id)?.value ?? "";
    if (document.getElementById("public-candidate-work-history-0-employer")) fetch("${PAYLOCITY_PATH}/wh-state", { method: "POST", body: JSON.stringify({ line1: g("public-candidate-work-history-address-0-address-1"), city: g("public-candidate-work-history-address-0-city"), zip: g("public-candidate-work-history-address-0-zip") }) });
  });
</script>
</body></html>`;
}

export function paylocityApply(id, mode = "pass") {
  if (mode === "signin") return SIGNIN;
  if (mode === "address" || mode === "address2" || mode === "workhist" || mode === "address-typed" || mode === "howheard") return paylocityRealShape(id, mode);
  return `<!doctype html><html><head><meta charset="utf-8"><title>Apply - Dock Coordinator</title></head><body>
<div id="react-root">
<h1>Dock Coordinator</h1>
<div class="third-party-apply"><button type="button" id="indeed" onclick="fetch('${PAYLOCITY_PATH}/thirdparty',{method:'POST'}).then(()=>location.href='${PAYLOCITY_PATH}/thirdparty')">Apply with Indeed</button></div>
<form id="applicationForm" novalidate>
  <fieldset><legend>Resume</legend>
    <p><label for="Resume">Resume / CV *</label><input id="Resume" name="Resume" type="file" accept=".pdf,.doc,.docx" required></p>
  </fieldset>
  <fieldset><legend>Personal Information</legend>
    <p><label for="FirstName">First Name *</label><input id="FirstName" name="FirstName" required></p>
    <p><label for="LastName">Last Name *</label><input id="LastName" name="LastName" required></p>
    <p><label for="Email">Email *</label><input id="Email" name="Email" type="email" required></p>
    <p><label for="Phone">Phone *</label><input id="Phone" name="Phone" type="tel" required></p>
    <p><label for="Address1">Address *</label><input id="Address1" name="Address1" required></p>
    <p><label for="City">City *</label><input id="City" name="City" required></p>
    <p><label for="State">State *</label><select id="State" name="State" required><option value="">Select a State</option>${STATES}</select></p>
    <p><label for="Zip">Zip Code *</label><input id="Zip" name="Zip" required></p>
  </fieldset>
  <fieldset><legend>Additional Information</legend>
    <p><label for="HowHeard">How did you hear about this position?</label><select id="HowHeard" name="HowHeard"><option value="">Select</option><option>Company Website</option><option>Job Board</option><option>Referral</option><option>Other</option></select></p>
  </fieldset>
  <fieldset><legend>Questions</legend>
    <div role="radiogroup" aria-labelledby="q1l"><p id="q1l">Are you legally authorized to work in the United States? *</p>
      <label><input type="radio" name="Question_101" value="Yes" required> Yes</label>
      <label><input type="radio" name="Question_101" value="No"> No</label></div>
  </fieldset>
  <fieldset><legend>Voluntary Self-Identification</legend>
    <p>Completion of this section is voluntary and will not affect your opportunity for employment.</p>
    <p><label for="Gender">Gender</label><select id="Gender" name="Gender"><option value="">Select</option><option>Male</option><option>Female</option><option>I do not wish to self-identify</option></select></p>
  </fieldset>
  <fieldset><legend>Electronic Signature</legend>
    <p>By typing my name below, I certify that the information in this application is true and complete to the best of my knowledge.</p>
    <p><label for="SignatureName">Type your full name *</label><input id="SignatureName" name="SignatureName" required></p>
    <p><label><input type="checkbox" id="Agree" name="Agree" required> I agree to the terms above *</label></p>
  </fieldset>
  <p><button type="submit" id="submitApplication">Submit Application</button></p>
  <div role="alert" id="err" style="display:none"></div>
</form>
</div>
<script>
  document.getElementById("applicationForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const f = e.target;
    const v = (n) => (f.elements[n] && "value" in f.elements[n] ? f.elements[n].value : "");
    const missing = ["FirstName", "LastName", "Email", "Phone", "Address1", "City", "State", "Zip", "SignatureName"].filter((n) => !String(v(n)).trim());
    if (!f.elements["Resume"].files.length) missing.push("Resume");
    if (!f.querySelector("input[name=Question_101]:checked")) missing.push("Question_101");
    if (!f.elements["Agree"].checked) missing.push("Agree");
    if (missing.length) { const err = document.getElementById("err"); err.textContent = "Please complete all required fields."; err.style.display = "block"; return; }
    fetch("${PAYLOCITY_PATH}/Apply/${id}/submit", { method: "POST", body: JSON.stringify({
      first: v("FirstName"), last: v("LastName"), state: v("State"), signature: v("SignatureName"), agreed: f.elements["Agree"].checked,
      authorized: f.querySelector("input[name=Question_101]:checked")?.value ?? null, howHeard: v("HowHeard"), gender: v("Gender"),
      resume: f.elements["Resume"].files[0]?.name ?? null,
    }) }).then(() => { document.getElementById("react-root").innerHTML = "<h2>Thank you for applying!</h2><p>Your application has been submitted successfully.</p>"; });
  });
</script>
</body></html>`;
}

/** The fixture's own server: true where it answered the request. */
export function servePaylocity(req, res, url) {
  if (!url.pathname.startsWith(`${PAYLOCITY_PATH}/`)) return false;
  const send = (body, type = "text/html", status = 200) => { res.writeHead(status, { "Content-Type": type }); res.end(body); };
  const mode = url.searchParams.get("mode") ?? "pass";
  let m;
  if ((m = url.pathname.match(/\/Apply\/(\d+)\/submit$/))) {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => { SEEN.submits++; try { SEEN.got = JSON.parse(body); } catch { SEEN.got = {}; } send("{}", "application/json"); });
    return true;
  }
  if (url.pathname === `${PAYLOCITY_PATH}/wh-state`) {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => { try { SEEN.wh = JSON.parse(body); } catch { /* none */ } send("{}", "application/json"); });
    return true;
  }
  if (url.pathname === `${PAYLOCITY_PATH}/thirdparty`) { if (req.method === "POST") SEEN.thirdParty++; send("<p>third party</p>"); return true; }
  if (url.pathname === `${PAYLOCITY_PATH}/signin-typed`) { SEEN.signinTyped++; send("{}", "application/json"); return true; }
  if (url.pathname === `${PAYLOCITY_PATH}/signin`) { SEEN.signinTyped++; send("<p>signed</p>"); return true; }
  if ((m = url.pathname.match(/\/Details\/(\d+)$/))) { send(paylocityDetails(m[1], mode)); return true; }
  if ((m = url.pathname.match(/\/Apply\/(\d+)$/))) { send(paylocityApply(m[1], mode)); return true; }
  return false;
}
