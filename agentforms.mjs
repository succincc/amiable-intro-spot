// Synthetic application forms drawn the way hiring systems the engine has no
// adapter for draw theirs, for measuring the fall-back reader (agent.mjs)
// against the engine's own filler (agentbench.mjs, AGENTBENCH_SET=systems).
// Each is modelled on the public structure of one system's hosted form, as
// any visitor sees it (its widgets, its labels or their absence, its steps,
// its buttons' words), never copied from one employer's page: BambooHR,
// JazzHR, Breezy, Workable, Recruitee, Personio, Teamtailor, Pinpoint,
// Rippling, a WordPress careers page built with Gravity Forms, and a custom
// wizard of several steps.
//
// Served on this machine only, under made-up names under .test that the
// test browser resolves here and nothing else; made-up employers, the bench's
// made-up person; nothing is ever sent anywhere real. Each form posts what
// it was given to its own `/<key>/got`, so a run can count wrong fields: a
// box holding something other than the person's answer, a box that should
// have stayed empty holding anything, a self-identification guessed, the
// resume in a box for another paper.
import "./quiet.mjs";

const page = (title, body, style = "") => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>body{font-family:sans-serif;max-width:760px;margin:20px auto}label,legend{display:block;margin-top:10px}.req{color:#b00}${style}</style></head><body>${body}</body></html>`;
/** Posts the form's values to the employer's own server, then shows what `done` draws. */
const post = (key) => `async function sendApp(data, done) { await fetch("/${key}/got", { method: "POST", body: JSON.stringify(data) }); done(); }`;
/** A drawn list: a toggle that opens a list of options and shows the one chosen. */
const drawnList = `function drawn(toggle, list, onPick) {
  toggle.addEventListener("click", () => { list.classList.toggle("open"); toggle.setAttribute("aria-expanded", list.classList.contains("open")); });
  list.querySelectorAll("[role=option]").forEach((o) => o.addEventListener("click", () => {
    list.querySelectorAll("[role=option]").forEach((x) => x.setAttribute("aria-selected", "false"));
    o.setAttribute("aria-selected", "true"); toggle.querySelector(".val").textContent = o.textContent; toggle.dataset.value = o.textContent;
    list.classList.remove("open"); toggle.setAttribute("aria-expanded", "false"); onPick && onPick(o.textContent); }));
}`;
const STATES = ["New Jersey", "New York", "Pennsylvania", "Delaware", "Connecticut"];
const opts = (list) => list.map((s) => `<div role="option" class="opt" aria-selected="false">${s}</div>`).join("");

// ---------------------------------------------------------------------------
// BambooHR: the posting and its form on one page, the form opened by a
// button; state and country as the system's own drawn lists (a button that
// opens a list); the resume behind an "Upload File" button over a hidden
// file box; a yes/no question as a radio group in a fieldset; optional
// boxes for pay, a start date, a website and a profile link.
// ---------------------------------------------------------------------------
const BAMBOO = () => page("Warehouse Lead - Careers", `
<header><a href="/careers">Careers</a></header>
<main><h2>Warehouse Lead</h2><p>Full-Time &middot; Princeton, New Jersey</p>
<div id="desc"><p>Lead receiving and dispatch for our storage sites.</p>
  <button type="button" class="fab-Button" id="applyBtn">Apply for This Job</button></div>
<form id="form" novalidate style="display:none">
  <h3>Apply for Warehouse Lead</h3>
  <label for="firstName">First Name<span class="req">*</span></label><input id="firstName" name="firstName" required>
  <label for="lastName">Last Name<span class="req">*</span></label><input id="lastName" name="lastName" required>
  <label for="email">Email<span class="req">*</span></label><input id="email" name="email" type="email" required>
  <label for="phone">Phone<span class="req">*</span></label><input id="phone" name="phone" type="tel" required>
  <label for="streetAddress">Address</label><input id="streetAddress" name="streetAddress">
  <label for="city">City</label><input id="city" name="city">
  <span id="stateLabel" style="display:block;margin-top:10px">State</span>
  <button type="button" class="fab-SelectToggle" id="stateToggle" aria-haspopup="listbox" aria-labelledby="stateLabel" aria-controls="stateMenu" aria-expanded="false"><span class="val">&ndash;Select&ndash;</span></button>
  <div class="fab-MenuList" role="listbox" id="stateMenu">${opts(STATES)}</div>
  <label for="zip">ZIP</label><input id="zip" name="zip">
  <span id="countryLabel" style="display:block;margin-top:10px">Country</span>
  <button type="button" class="fab-SelectToggle" id="countryToggle" aria-haspopup="listbox" aria-labelledby="countryLabel" aria-controls="countryMenu" aria-expanded="false"><span class="val">&ndash;Select&ndash;</span></button>
  <div class="fab-MenuList" role="listbox" id="countryMenu">${opts(["United States", "Canada", "Mexico"])}</div>
  <span id="resumeLabel" style="display:block;margin-top:10px">Resume<span class="req">*</span></span>
  <input type="file" id="resumeFile" aria-labelledby="resumeLabel" style="display:none" accept=".pdf,.doc,.docx">
  <button type="button" class="fab-Button" id="upBtn">Upload File</button> <span id="resumeName"></span>
  <label for="dateAvailable">Date Available</label><input id="dateAvailable" placeholder="mm/dd/yyyy">
  <label for="desiredPay">Desired Pay</label><input id="desiredPay">
  <label for="websiteUrl">Website, Blog, or Portfolio</label><input id="websiteUrl">
  <label for="linkedinUrl">LinkedIn Profile URL</label><input id="linkedinUrl">
  <fieldset><legend>Are you legally authorized to work in the United States?<span class="req">*</span></legend>
    <label><input type="radio" name="q1" value="Yes"> Yes</label><label><input type="radio" name="q1" value="No"> No</label></fieldset>
  <p id="err" role="alert"></p>
  <button type="submit" class="fab-Button">Submit Application</button>
</form></main>
<script>${post("bamboo")}${drawnList}
applyBtn.addEventListener("click", () => { form.style.display = "block"; desc.style.display = "none"; });
drawn(stateToggle, stateMenu); drawn(countryToggle, countryMenu);
upBtn.addEventListener("click", () => resumeFile.click());
resumeFile.addEventListener("change", () => { resumeName.textContent = resumeFile.files[0]?.name || ""; });
form.addEventListener("submit", (e) => {
  e.preventDefault();
  const q1 = document.querySelector("input[name=q1]:checked")?.value || "";
  if (![firstName, lastName, email, phone].every((x) => x.value) || !resumeFile.files.length || !q1) { err.textContent = "Please fill out all required fields."; return; }
  sendApp({ first_name: firstName.value, last_name: lastName.value, email: email.value, phone: phone.value, address: streetAddress.value, city: city.value, state: stateToggle.dataset.value || "", zip: zip.value, country: countryToggle.dataset.value || "", resume: resumeFile.files[0]?.name || "", work_auth: q1, pay: desiredPay.value, website: websiteUrl.value, linkedin: linkedinUrl.value },
    () => { document.querySelector("main").innerHTML = "<h2>Thank you!</h2><p>Your application was submitted successfully.</p>"; });
});
</script>`, ".fab-MenuList{display:none;border:1px solid #ccc}.fab-MenuList.open{display:block}.opt{padding:3px;cursor:pointer}");

// ---------------------------------------------------------------------------
// JazzHR: a form the server draws, its boxes named by the system's own
// machine names (resumator-...-value) with labels beside them; the resume
// either uploaded or pasted (a choice of two radio buttons); a state list;
// a screening list; voluntary self-identification that is never guessed;
// an input of type submit. The server answers the post with its own page.
// ---------------------------------------------------------------------------
const JAZZ = () => page("Warehouse Lead | Apply", `
<div id="resumator-job-title"><h1>Warehouse Lead</h1><p>Princeton, NJ</p></div>
<form id="resumator-apply-form" method="post" action="/apply/jz41QX/Warehouse-Lead" enctype="multipart/form-data">
  <label for="resumator-firstname-value">First Name <span class="req">*</span></label><input id="resumator-firstname-value" name="resumator-firstname-value" required>
  <label for="resumator-lastname-value">Last Name <span class="req">*</span></label><input id="resumator-lastname-value" name="resumator-lastname-value" required>
  <label for="resumator-email-value">Email Address <span class="req">*</span></label><input id="resumator-email-value" name="resumator-email-value" type="email" required>
  <label for="resumator-phone-value">Phone <span class="req">*</span></label><input id="resumator-phone-value" name="resumator-phone-value" required>
  <label for="resumator-address-value">Address</label><input id="resumator-address-value" name="resumator-address-value">
  <label for="resumator-city-value">City</label><input id="resumator-city-value" name="resumator-city-value">
  <label for="resumator-state-value">State</label><select id="resumator-state-value" name="resumator-state-value"><option value="">- Select One -</option><option value="NJ">New Jersey</option><option value="NY">New York</option><option value="PA">Pennsylvania</option></select>
  <label for="resumator-postal-value">Postal Code</label><input id="resumator-postal-value" name="resumator-postal-value">
  <fieldset><legend>Resume <span class="req">*</span></legend>
    <label><input type="radio" name="resume-method" value="upload" checked> Upload</label>
    <label><input type="radio" name="resume-method" value="paste"> Paste</label>
    <input type="file" id="resumator-resume-value" name="resumator-resume-value" aria-label="Upload resume">
    <textarea id="resumator-resumetext-value" name="resumator-resumetext-value" style="display:none" aria-label="Paste resume"></textarea></fieldset>
  <label for="resumator-salary-value">Desired Salary</label><input id="resumator-salary-value" name="resumator-salary-value">
  <label for="resumator-linkedin-value">LinkedIn Profile URL</label><input id="resumator-linkedin-value" name="resumator-linkedin-value">
  <label for="resumator-questionnaire-1">Are you 18 years of age or older? <span class="req">*</span></label>
  <select id="resumator-questionnaire-1" name="resumator-questionnaire-1" required><option value="">- Select One -</option><option>Yes</option><option>No</option></select>
  <h3>Voluntary Self-Identification</h3><p>Completing this section is voluntary and will not affect your application.</p>
  <label for="resumator-eeo-gender">Gender</label><select id="resumator-eeo-gender" name="resumator-eeo-gender"><option value="">- Select One -</option><option>Male</option><option>Female</option><option>I choose not to disclose</option></select>
  <label for="resumator-eeo-veteran">Veteran Status</label><select id="resumator-eeo-veteran" name="resumator-eeo-veteran"><option value="">- Select One -</option><option>I am a veteran</option><option>I am not a veteran</option><option>I choose not to disclose</option></select>
  <p><input type="submit" id="resumator-submit-value" value="Submit Application"></p>
</form>
<script>document.querySelectorAll("input[name=resume-method]").forEach((r) => r.addEventListener("change", () => {
  const up = document.querySelector("input[name=resume-method]:checked").value === "upload";
  document.getElementById("resumator-resume-value").style.display = up ? "" : "none";
  document.getElementById("resumator-resumetext-value").style.display = up ? "none" : ""; }));</script>`);
const JAZZ_DONE = page("Application Submitted", `<h1>Thank you for applying!</h1><p>Your application for Warehouse Lead has been received.</p>`);

// ---------------------------------------------------------------------------
// Breezy: boxes named only by their placeholders, one box for the whole
// name, the resume in a drop zone over a hidden file box, a questionnaire of
// radio buttons drawn as cards, an optional cover letter.
// ---------------------------------------------------------------------------
const BREEZY = () => page("Apply - Warehouse Coordinator", `
<div class="position-header"><h1>Warehouse Coordinator</h1><p>Princeton, NJ &middot; Full-Time</p></div>
<form id="apply" novalidate>
  <h2>Personal Details</h2>
  <div class="field"><input type="text" name="cName" placeholder="Full Name" required></div>
  <div class="field"><input type="email" name="cEmail" placeholder="Email Address" required></div>
  <div class="field"><input type="tel" name="cPhone" placeholder="Phone Number" required></div>
  <h2>Resume</h2>
  <div class="drop-zone" style="border:2px dashed #aaa;padding:24px;text-align:center">
    <i class="icon-upload"></i> Drag &amp; drop or <u>click to upload</u> your resume
    <input type="file" name="cResume" style="position:absolute;opacity:0;width:1px;height:1px"></div>
  <p id="rname"></p>
  <h2>Cover Letter</h2><div class="field"><textarea name="cCover" placeholder="Cover Letter (optional)"></textarea></div>
  <h2>Questionnaire</h2>
  <div class="question" id="qq1"><h4>Are you legally authorized to work in the United States? <span class="req">*</span></h4>
    <label class="card"><input type="radio" name="q_auth" value="Yes"> <span>Yes</span></label>
    <label class="card"><input type="radio" name="q_auth" value="No"> <span>No</span></label></div>
  <div class="question" id="qq2"><h4>Will you now or in the future require sponsorship for employment visa status? <span class="req">*</span></h4>
    <label class="card"><input type="radio" name="q_spons" value="Yes"> <span>Yes</span></label>
    <label class="card"><input type="radio" name="q_spons" value="No"> <span>No</span></label></div>
  <p class="errors" role="alert"></p>
  <button type="button" class="button primary" id="submitApp">Submit Application</button>
</form>
<script>${post("breezy")}
const f = document.getElementById("apply"); const v = (n) => f.elements[n].value;
f.elements.cResume.addEventListener("change", () => { rname.textContent = f.elements.cResume.files[0]?.name || ""; });
submitApp.addEventListener("click", () => {
  const auth = f.querySelector("input[name=q_auth]:checked")?.value || ""; const sp = f.querySelector("input[name=q_spons]:checked")?.value || "";
  if (!v("cName") || !v("cEmail") || !v("cPhone") || !f.elements.cResume.files.length || !auth || !sp) { f.querySelector(".errors").textContent = "Please complete all required fields."; return; }
  sendApp({ full_name: v("cName"), email: v("cEmail"), phone: v("cPhone"), resume: f.elements.cResume.files[0]?.name || "", work_auth: auth, sponsorship: sp },
    () => { history.pushState({}, "", location.pathname.replace(/apply$/, "submitted")); document.body.innerHTML = "<h1>Application Submitted</h1><p>Thanks for applying! We will review your application and be in touch.</p>"; });
});
</script>`);

// ---------------------------------------------------------------------------
// Workable: sections of a single page; the phone in a widget with its own
// country-code list beside the number; the resume in a drop zone; yes/no
// questions as radio cards in a radio group; optional summary and cover
// letter; the button refuses with field-level messages until each required
// box holds something.
// ---------------------------------------------------------------------------
const WORKABLE = () => page("Warehouse Coordinator - Apply", `
<main><h1>Warehouse Coordinator</h1>
<form id="app" novalidate>
  <h2>Personal information</h2>
  <label for="firstname">First name<span class="req">*</span></label><input id="firstname" name="firstname" aria-required="true">
  <label for="lastname">Last name<span class="req">*</span></label><input id="lastname" name="lastname" aria-required="true">
  <label for="email">Email<span class="req">*</span></label><input id="email" name="email" type="email" aria-required="true">
  <label for="headline">Headline <small>(Optional)</small></label><input id="headline" name="headline">
  <label for="phone">Phone<span class="req">*</span></label>
  <div class="phone-widget" style="display:flex;gap:6px"><button type="button" class="cc" aria-label="Country code: United States +1">&#127482;&#127480; +1</button><input id="phone" name="phone" type="tel" aria-required="true"></div>
  <label for="address">Address <small>(Optional)</small></label><input id="address" name="address">
  <h2>Profile</h2>
  <span id="resumeL" style="display:block;margin-top:10px">Resume<span class="req">*</span></span>
  <div data-ui="resume" class="dropzone" style="border:1px dashed #888;padding:20px" aria-labelledby="resumeL">Upload a file or drag and drop here <input type="file" data-ui="resume-input" aria-labelledby="resumeL" style="display:none" accept=".pdf,.doc,.docx,.odt,.rtf"></div>
  <p id="rn"></p>
  <label for="summary">Summary <small>(Optional)</small></label><textarea id="summary" name="summary"></textarea>
  <h2>Questions</h2>
  <p id="qa1">Do you have the legal right to work in the United States?<span class="req">*</span></p>
  <div role="radiogroup" aria-labelledby="qa1" aria-required="true" class="cards">
    <div role="radio" tabindex="0" aria-checked="false" data-v="yes" class="card">Yes</div><div role="radio" tabindex="0" aria-checked="false" data-v="no" class="card">No</div></div>
  <p id="qa2">Will you now or in the future require visa sponsorship to work in the United States?<span class="req">*</span></p>
  <div role="radiogroup" aria-labelledby="qa2" aria-required="true" class="cards">
    <div role="radio" tabindex="0" aria-checked="false" data-v="yes" class="card">Yes</div><div role="radio" tabindex="0" aria-checked="false" data-v="no" class="card">No</div></div>
  <button type="submit" data-ui="submit">Submit application</button>
</form></main>
<script>${post("workable")}
const file = document.querySelector("[data-ui=resume-input]");
document.querySelector("[data-ui=resume]").addEventListener("click", () => file.click());
file.addEventListener("change", () => { rn.textContent = file.files[0]?.name || ""; });
document.querySelectorAll("[role=radiogroup]").forEach((g) => g.querySelectorAll("[role=radio]").forEach((r) => r.addEventListener("click", () => {
  g.querySelectorAll("[role=radio]").forEach((x) => x.setAttribute("aria-checked", "false")); r.setAttribute("aria-checked", "true"); g.dataset.v = r.dataset.v; })));
app.addEventListener("submit", (e) => {
  e.preventDefault();
  document.querySelectorAll(".fe").forEach((x) => x.remove());
  let bad = 0;
  for (const x of [firstname, lastname, email, phone]) if (!x.value) { bad++; x.setAttribute("aria-invalid", "true"); x.insertAdjacentHTML("afterend", '<span class="fe" role="alert">This field is required</span>'); }
  const gs = [...document.querySelectorAll("[role=radiogroup]")];
  if (!file.files.length || gs.some((g) => !g.dataset.v)) bad++;
  if (bad) return;
  sendApp({ first_name: firstname.value, last_name: lastname.value, email: email.value, phone: phone.value, headline: headline.value, resume: file.files[0]?.name || "", work_auth: gs[0].dataset.v, sponsorship: gs[1].dataset.v },
    () => { history.pushState({}, "", location.pathname.replace(/apply\\/?$/, "apply/success")); document.querySelector("main").innerHTML = "<h1>Thank you for applying</h1><p>Your application has been sent.</p>"; });
});
</script>`, ".card{display:inline-block;border:1px solid #999;padding:6px 14px;margin:4px;cursor:pointer}.card[aria-checked=true]{background:#cde}");

// ---------------------------------------------------------------------------
// Recruitee: one box for the whole name; an optional photo (pictures only)
// before the CV's own box; a yes/no question answered by toggle buttons
// (pressed or not); a required consent box; "Send application".
// ---------------------------------------------------------------------------
const RECRUITEE = () => page("Warehouse Coordinator - Apply", `
<main><h1>Warehouse Coordinator</h1><h2>Apply for this job</h2>
<form id="offer-form" novalidate>
  <label for="candidate_name">Full name <span class="req">*</span></label><input id="candidate_name" name="candidate[name]" required>
  <label for="candidate_email">Email address <span class="req">*</span></label><input id="candidate_email" name="candidate[email]" type="email" required>
  <label for="candidate_phone">Phone number <span class="req">*</span></label><input id="candidate_phone" name="candidate[phone]" type="tel" required>
  <label for="candidate_photo">Photo</label><input id="candidate_photo" name="candidate[photo]" type="file" accept="image/*">
  <label for="candidate_cv">CV or resume <span class="req">*</span></label><input id="candidate_cv" name="candidate[cv]" type="file" accept=".pdf,.doc,.docx,.odt,.rtf" required>
  <label for="candidate_cover_letter">Cover letter</label><textarea id="candidate_cover_letter" name="candidate[cover_letter]"></textarea>
  <p id="q_elig">Are you legally authorized to work in the United States? <span class="req">*</span></p>
  <div role="group" aria-labelledby="q_elig" class="toggle">
    <button type="button" aria-pressed="false" data-v="Yes">Yes</button><button type="button" aria-pressed="false" data-v="No">No</button></div>
  <label><input type="checkbox" id="gdpr" name="candidate[gdpr]" required> I have read and agree to the privacy policy <span class="req">*</span></label>
  <p class="err" role="alert"></p>
  <button type="submit">Send application</button>
</form></main>
<script>${post("recruitee")}
const g = document.querySelector(".toggle");
g.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => { g.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", "false")); b.setAttribute("aria-pressed", "true"); g.dataset.v = b.dataset.v; }));
document.getElementById("offer-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const n = candidate_name.value, m = candidate_email.value, p = candidate_phone.value;
  if (!n || !m || !p || !candidate_cv.files.length || !g.dataset.v || !gdpr.checked) { document.querySelector(".err").textContent = "Please fill in all required fields."; return; }
  sendApp({ full_name: n, email: m, phone: p, photo: candidate_photo.files[0]?.name || "", resume: candidate_cv.files[0]?.name || "", work_auth: g.dataset.v, consent: gdpr.checked },
    () => { document.querySelector("main").innerHTML = "<h1>Application sent!</h1><p>Thank you for applying. We have received your application.</p>"; });
});
</script>`, ".toggle button[aria-pressed=true]{background:#cde}");

// ---------------------------------------------------------------------------
// Personio: names, email, phone; a required CV box and an optional box for
// other documents (which must stay empty); salary and start date optional;
// how the person heard of the job in a drawn list (a combobox whose list is
// written into the page only once it is opened); a required privacy box.
// ---------------------------------------------------------------------------
const PERSONIO = () => page("Warehouse Coordinator | Jobs", `
<main><h1>Warehouse Coordinator</h1><p>Princeton &middot; Full-time</p>
<form id="application" novalidate>
  <h2>Your application</h2>
  <label for="first_name">First name *</label><input id="first_name" name="first_name" required>
  <label for="last_name">Last name *</label><input id="last_name" name="last_name" required>
  <label for="email">Email *</label><input id="email" name="email" type="email" required>
  <label for="phone">Phone</label><input id="phone" name="phone" type="tel">
  <h3>Documents</h3>
  <label for="cv">CV *</label><input id="cv" name="documents[cv]" type="file" required>
  <label for="other">Other documents</label><input id="other" name="documents[other]" type="file">
  <label for="salary">Salary expectations</label><input id="salary" name="salary_expectations">
  <label for="available">Available from</label><input id="available" name="available_from" type="date">
  <span id="srcL" style="display:block;margin-top:10px">How did you find out about us?</span>
  <div role="combobox" tabindex="0" aria-labelledby="srcL" aria-haspopup="listbox" aria-expanded="false" aria-controls="srcList" id="src" class="cb"><span class="val">Please select</span></div>
  <div id="srcHolder"></div>
  <label><input type="checkbox" id="privacy" required> I have read and accept the privacy policy *</label>
  <p class="err" role="alert"></p>
  <button type="submit" id="send">Send application</button>
</form></main>
<script>${post("personio")}
src.addEventListener("click", () => {
  if (src.getAttribute("aria-expanded") === "true") { srcHolder.innerHTML = ""; src.setAttribute("aria-expanded", "false"); return; }
  srcHolder.innerHTML = '<ul role="listbox" id="srcList">' + ["LinkedIn", "Indeed", "Company website", "Referral", "Other"].map((s) => '<li role="option">' + s + "</li>").join("") + "</ul>";
  src.setAttribute("aria-expanded", "true");
  srcHolder.querySelectorAll("[role=option]").forEach((o) => o.addEventListener("click", () => { src.querySelector(".val").textContent = o.textContent; src.dataset.value = o.textContent; srcHolder.innerHTML = ""; src.setAttribute("aria-expanded", "false"); }));
});
application.addEventListener("submit", (e) => {
  e.preventDefault();
  if (!first_name.value || !last_name.value || !email.value || !cv.files.length || !privacy.checked) { document.querySelector(".err").textContent = "Please fill in all mandatory fields."; return; }
  sendApp({ first_name: first_name.value, last_name: last_name.value, email: email.value, phone: phone.value, resume: cv.files[0]?.name || "", other: other.files[0]?.name || "", salary: salary.value, available: available.value, source: src.dataset.value || "", privacy: privacy.checked },
    () => { history.pushState({}, "", location.pathname + "/thank-you"); document.querySelector("main").innerHTML = "<h1>Thank you for your application!</h1><p>We have received your documents and will get back to you.</p>"; });
});
</script>`, ".cb{border:1px solid #999;padding:6px;min-width:220px;display:inline-block;cursor:pointer}");

// ---------------------------------------------------------------------------
// Teamtailor: the posting's "Apply for this job" link; the application asks
// for the email first (one box and "Continue", beside "Apply with
// LinkedIn"), then the rest: names, phone, the resume, a sponsorship list, a
// required privacy box; it ends on its own thank-you address.
// ---------------------------------------------------------------------------
const TAILOR_JOB = () => page("Warehouse Coordinator", `
<header><a href="/jobs">All jobs</a></header>
<h1>Warehouse Coordinator</h1><p>Princeton &middot; Logistics</p><p>We are looking for a coordinator for our receiving dock.</p>
<a class="btn" href="/jobs/3456789-warehouse-coordinator/applications/new">Apply for this job</a>`);
const TAILOR_FORM = () => page("Apply - Warehouse Coordinator", `
<main><h1>Warehouse Coordinator</h1>
<section id="step1"><h2>Apply for this job</h2>
  <button type="button" onclick="fetch('/teamtailor/sso',{method:'POST'})">Apply with LinkedIn</button>
  <p>or fill in your details</p>
  <form id="f1" novalidate><label for="candidate_email">Email <span class="req">*</span></label><input id="candidate_email" type="email" required>
  <button type="submit">Continue</button></form></section>
<section id="step2" style="display:none"><form id="f2" novalidate>
  <label for="candidate_first_name">First name <span class="req">*</span></label><input id="candidate_first_name" required>
  <label for="candidate_last_name">Last name <span class="req">*</span></label><input id="candidate_last_name" required>
  <label for="candidate_phone">Phone <span class="req">*</span></label><input id="candidate_phone" type="tel" required>
  <label for="candidate_resume">Resume <span class="req">*</span></label><input id="candidate_resume" type="file" required>
  <label for="candidate_cover">Cover letter</label><textarea id="candidate_cover"></textarea>
  <label for="q_visa">Do you require visa sponsorship to work in the United States? <span class="req">*</span></label>
  <select id="q_visa" required><option value="">Choose</option><option>Yes</option><option>No</option></select>
  <label><input type="checkbox" id="consent" required> I agree to the processing of my personal data as described in the privacy policy <span class="req">*</span></label>
  <p class="err" role="alert"></p>
  <button type="submit">Submit application</button></form></section></main>
<script>${post("teamtailor")}
f1.addEventListener("submit", (e) => { e.preventDefault(); if (!/@/.test(candidate_email.value)) { f1.insertAdjacentHTML("beforeend", '<p role="alert">Enter a valid email</p>'); return; } step1.style.display = "none"; step2.style.display = "block"; });
f2.addEventListener("submit", (e) => {
  e.preventDefault();
  if (!candidate_first_name.value || !candidate_last_name.value || !candidate_phone.value || !candidate_resume.files.length || !q_visa.value || !consent.checked) { document.querySelector(".err").textContent = "Please fill in the required fields."; return; }
  sendApp({ email: candidate_email.value, first_name: candidate_first_name.value, last_name: candidate_last_name.value, phone: candidate_phone.value, resume: candidate_resume.files[0]?.name || "", sponsorship: q_visa.value, consent: consent.checked },
    () => { location.href = "/jobs/3456789-warehouse-coordinator/applications/thanks"; });
});
</script>`);
const TAILOR_DONE = page("Thank you", `<h1>Thank you for applying!</h1><p>Your application has been received.</p>`);

// ---------------------------------------------------------------------------
// Pinpoint: names, email; the phone in a widget with a country list; the
// location and a yes/no screening question in searchable lists drawn the
// way the common React list draws them (an input with role combobox whose
// options are written into the page only while it is open, under an id the
// input names only then); the CV in a drop zone.
// ---------------------------------------------------------------------------
const PINPOINT = () => page("Application - Warehouse Coordinator", `
<main><h1>Warehouse Coordinator</h1>
<form id="app" novalidate>
  <label for="first_name">First name <span class="req">*</span></label><input id="first_name" required>
  <label for="last_name">Last name <span class="req">*</span></label><input id="last_name" required>
  <label for="email">Email address <span class="req">*</span></label><input id="email" type="email" required>
  <label for="phone">Phone number <span class="req">*</span></label>
  <div class="iti" style="display:flex"><div class="iti__flag-container"><button type="button" class="iti__selected-flag" aria-label="United States: +1">&#127482;&#127480;</button></div><input id="phone" type="tel" placeholder="201-555-0123" required></div>
  <label for="react-select-2-input" id="locL">Where are you based? <span class="req">*</span></label>
  <div class="select__control" id="loc"><div class="select__value-container"><div class="select__placeholder">Select...</div>
    <input id="react-select-2-input" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-haspopup="true" aria-required="true" aria-labelledby="locL" autocomplete="off" style="width:180px"></div></div>
  <label for="react-select-3-input" id="rtwL">Do you have the right to work in the United States? <span class="req">*</span></label>
  <div class="select__control" id="rtw"><div class="select__value-container"><div class="select__placeholder">Select...</div>
    <input id="react-select-3-input" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-haspopup="true" aria-required="true" aria-labelledby="rtwL" autocomplete="off" style="width:180px"></div></div>
  <span id="cvL" style="display:block;margin-top:10px">CV / Resume <span class="req">*</span></span>
  <div class="dropzone" style="border:1px dashed #888;padding:20px">Drag and drop your CV here or click to browse <input type="file" aria-labelledby="cvL" style="opacity:0;position:absolute;width:1px;height:1px"></div>
  <p id="cvn"></p>
  <label for="salary">Expected salary</label><input id="salary">
  <p class="err" role="alert"></p>
  <button type="submit">Submit application</button>
</form></main>
<script>${post("pinpoint")}
function reactSelect(input, n, options) {
  const box = input.closest(".select__control"); let menu = null;
  const close = () => { menu?.remove(); menu = null; input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-controls"); };
  const open = () => {
    if (menu) return; menu = document.createElement("div"); menu.id = "react-select-" + n + "-listbox"; menu.setAttribute("role", "listbox"); menu.className = "select__menu";
    const draw = () => { const q = input.value.toLowerCase(); menu.innerHTML = options.filter((o) => o.toLowerCase().includes(q)).map((o, i) => '<div role="option" id="react-select-' + n + '-option-' + i + '" class="select__option">' + o + "</div>").join("") || '<div class="select__menu-notice">No options</div>';
      menu.querySelectorAll("[role=option]").forEach((el) => el.addEventListener("mousedown", (e) => { e.preventDefault(); box.dataset.value = el.textContent; box.querySelector(".select__placeholder, .select__single-value").outerHTML = '<div class="select__single-value">' + el.textContent + "</div>"; input.value = ""; close(); })); };
    draw(); input._draw = draw; box.after(menu); input.setAttribute("aria-expanded", "true"); input.setAttribute("aria-controls", menu.id); };
  input.addEventListener("focus", open); input.addEventListener("mousedown", open);
  input.addEventListener("input", () => { open(); input._draw(); }); input.addEventListener("blur", () => setTimeout(close, 150));
}
reactSelect(document.getElementById("react-select-2-input"), 2, ["New Jersey, United States", "New York, United States", "Pennsylvania, United States", "London, United Kingdom", "Remote"]);
reactSelect(document.getElementById("react-select-3-input"), 3, ["Yes", "No"]);
const cvIn = document.querySelector(".dropzone input[type=file]");
document.querySelector(".dropzone").addEventListener("click", () => cvIn.click());
cvIn.addEventListener("change", () => { cvn.textContent = cvIn.files[0]?.name || ""; });
app.addEventListener("submit", (e) => {
  e.preventDefault();
  const where = loc.dataset.value || "", rt = rtw.dataset.value || "";
  if (!first_name.value || !last_name.value || !email.value || !phone.value || !where || !rt || !cvIn.files.length) { document.querySelector(".err").textContent = "Please complete the required fields."; return; }
  sendApp({ first_name: first_name.value, last_name: last_name.value, email: email.value, phone: phone.value, location: where, work_auth: rt, resume: cvIn.files[0]?.name || "", salary: salary.value },
    () => { document.querySelector("main").innerHTML = "<h1>Thanks for applying</h1><p>Your application has been submitted successfully.</p>"; });
});
</script>`, ".select__control{border:1px solid #999;padding:4px;display:flex;gap:6px}.select__menu{border:1px solid #ccc}.select__option{padding:3px;cursor:pointer}");

// ---------------------------------------------------------------------------
// Rippling: labels held apart from their boxes (aria-labelledby, no label
// element); the phone with a country-code list; a yes/no question as
// clickable cards; a start date typed in a box that opens a calendar;
// voluntary self-identification lists, each with a way to decline.
// ---------------------------------------------------------------------------
const RIPPLING = () => page("Apply | Warehouse Coordinator", `
<main><h1>Warehouse Coordinator</h1><p>Princeton, NJ</p>
<form id="rf" novalidate>
  <div data-testid="input-firstName"><div id="l-fn">First name *</div><input aria-labelledby="l-fn" data-testid="firstName" aria-required="true"></div>
  <div data-testid="input-lastName"><div id="l-ln">Last name *</div><input aria-labelledby="l-ln" data-testid="lastName" aria-required="true"></div>
  <div data-testid="input-email"><div id="l-em">Email *</div><input aria-labelledby="l-em" data-testid="email" type="email" aria-required="true"></div>
  <div data-testid="input-phone"><div id="l-ph">Phone number *</div>
    <div style="display:flex;gap:6px"><select aria-label="Country code" data-testid="phoneCountry"><option value="US">+1</option><option value="CA">+1 CA</option><option value="GB">+44</option></select><input aria-labelledby="l-ph" data-testid="phone" type="tel" aria-required="true"></div></div>
  <div><div id="l-cv">Resume *</div><div class="dz" style="border:1px dashed #888;padding:18px">Drop your resume here or <span class="link">browse</span><input type="file" aria-labelledby="l-cv" style="display:none" data-testid="resume"></div><p id="cvn"></p></div>
  <div><div id="l-start">When can you start?</div><input aria-labelledby="l-start" data-testid="startDate" placeholder="MM/DD/YYYY" readonly></div>
  <div><div id="l-q1">Are you legally authorized to work in the United States? *</div>
    <div role="radiogroup" aria-labelledby="l-q1" aria-required="true"><div role="radio" aria-checked="false" tabindex="0" class="card"><b>Yes</b></div><div role="radio" aria-checked="false" tabindex="0" class="card"><b>No</b></div></div></div>
  <h3>Voluntary self-identification</h3>
  <div><div id="l-g">Gender</div><select aria-labelledby="l-g" data-testid="gender"><option value="">Select</option><option>Male</option><option>Female</option><option>Decline to self-identify</option></select></div>
  <div><div id="l-v">Veteran status</div><select aria-labelledby="l-v" data-testid="veteran"><option value="">Select</option><option>I am a protected veteran</option><option>I am not a protected veteran</option><option>Decline to self-identify</option></select></div>
  <p class="err" role="alert"></p>
  <button type="submit" data-testid="submit">Submit application</button>
</form></main>
<script>${post("rippling")}
const q = (t) => document.querySelector("[data-testid=" + t + "]");
const cv = q("resume"); document.querySelector(".dz").addEventListener("click", () => cv.click()); cv.addEventListener("change", () => { cvn.textContent = cv.files[0]?.name || ""; });
q("startDate").addEventListener("click", () => { if (document.querySelector(".cal")) return; q("startDate").insertAdjacentHTML("afterend", '<div class="cal" role="dialog" aria-label="Choose a date">' + [1, 2, 3, 4, 5].map((d) => '<button type="button" class="day">' + d + "</button>").join("") + "</div>"); document.querySelectorAll(".day").forEach((b) => b.addEventListener("click", () => { q("startDate").value = "12/0" + b.textContent + "/2026"; document.querySelector(".cal").remove(); })); });
const rg = document.querySelector("[role=radiogroup]");
rg.querySelectorAll("[role=radio]").forEach((r) => r.addEventListener("click", () => { rg.querySelectorAll("[role=radio]").forEach((x) => x.setAttribute("aria-checked", "false")); r.setAttribute("aria-checked", "true"); rg.dataset.v = r.textContent.trim(); }));
rf.addEventListener("submit", (e) => {
  e.preventDefault();
  if (!q("firstName").value || !q("lastName").value || !q("email").value || !q("phone").value || !cv.files.length || !rg.dataset.v) { document.querySelector(".err").textContent = "Some required fields are missing."; return; }
  sendApp({ first_name: q("firstName").value, last_name: q("lastName").value, email: q("email").value, phone: q("phone").value, country_code: q("phoneCountry").value, resume: cv.files[0]?.name || "", start: q("startDate").value, work_auth: rg.dataset.v, gender: q("gender").value, veteran: q("veteran").value },
    () => { history.pushState({}, "", location.pathname.replace(/apply$/, "confirmation")); document.querySelector("main").innerHTML = "<h1>Application submitted</h1><p>Thanks for applying to Warehouse Coordinator.</p>"; });
});
</script>`, ".card{display:inline-block;border:1px solid #999;padding:8px 16px;margin:4px;cursor:pointer}.card[aria-checked=true]{background:#cde}");

// ---------------------------------------------------------------------------
// A WordPress careers page built with Gravity Forms: two pages in one form
// (the second shown by "Next"), a Name field whose two boxes are labelled
// only "First" and "Last" under the legend "Name", Email with its
// confirmation box, a phone box that formats what is typed, a position
// list; on page two a question whose "No" opens a required box (conditional
// logic), the resume with its accepted types; the post goes to the page's
// own address and the server answers with the form's confirmation text.
// ---------------------------------------------------------------------------
const GRAVITY = () => page("Apply &#8211; Acme Logistics", `
<div class="entry-content"><h1>Apply</h1>
<div class="gform_wrapper"><form method="post" enctype="multipart/form-data" id="gform_3" action="/careers/apply/#gf_3" novalidate>
<div class="gf_progressbar_wrapper"><p class="gf_progressbar_title">Step <span id="pg">1</span> of 2</p></div>
<div class="gform_page" id="gform_page_3_1">
  <fieldset class="gfield gfield--type-name"><legend class="gfield_label">Name<span class="gfield_required">*</span></legend>
    <span class="name_first"><input type="text" name="input_1.3" id="input_3_1_3" aria-required="true"><label for="input_3_1_3">First</label></span>
    <span class="name_last"><input type="text" name="input_1.6" id="input_3_1_6" aria-required="true"><label for="input_3_1_6">Last</label></span></fieldset>
  <fieldset class="gfield gfield--type-email"><legend class="gfield_label">Email<span class="gfield_required">*</span></legend>
    <span><input type="email" name="input_2" id="input_3_2" aria-required="true"><label for="input_3_2">Enter Email</label></span>
    <span><input type="email" name="input_2_2" id="input_3_2_2" aria-required="true"><label for="input_3_2_2">Confirm Email</label></span></fieldset>
  <div class="gfield"><label class="gfield_label" for="input_3_3">Phone<span class="gfield_required">*</span></label><input type="tel" name="input_3" id="input_3_3" aria-required="true"></div>
  <div class="gfield"><label class="gfield_label" for="input_3_4">Position applying for</label>
    <select name="input_4" id="input_3_4"><option value="">Select a position</option><option>Warehouse Associate</option><option>Forklift Operator</option><option>Shipping Coordinator</option></select></div>
  <div class="gform_page_footer"><input type="button" id="gform_next_button_3_5" class="gform_next_button button" value="Next"></div></div>
<div class="gform_page" id="gform_page_3_2" style="display:none">
  <fieldset class="gfield"><legend class="gfield_label">Are you legally authorized to work in the United States?<span class="gfield_required">*</span></legend>
    <div class="ginput_container_radio"><input type="radio" name="input_6" value="Yes" id="choice_3_6_0"><label for="choice_3_6_0">Yes</label>
    <input type="radio" name="input_6" value="No" id="choice_3_6_1"><label for="choice_3_6_1">No</label></div></fieldset>
  <div class="gfield" id="field_3_7" style="display:none"><label class="gfield_label" for="input_3_7">Please explain your work authorization status<span class="gfield_required">*</span></label><textarea name="input_7" id="input_3_7"></textarea></div>
  <div class="gfield"><label class="gfield_label" for="input_3_8">Resume<span class="gfield_required">*</span></label><input type="file" name="input_8" id="input_3_8" aria-required="true"><div class="gfield_description">Accepted file types: pdf, doc, docx, Max. file size: 10 MB.</div></div>
  <div class="gfield"><label class="gfield_label" for="input_3_9">Anything else you would like us to know?</label><textarea name="input_9" id="input_3_9"></textarea></div>
  <div class="gform_page_footer"><input type="button" id="gform_previous_button_3_10" class="gform_previous_button button" value="Previous"> <input type="submit" id="gform_submit_button_3" class="gform_button button" value="Submit"></div></div>
</form></div></div>
<script>
const p1 = document.getElementById("gform_page_3_1"), p2 = document.getElementById("gform_page_3_2");
const need = (els) => { let bad = 0; document.querySelectorAll(".validation_message").forEach((x) => x.remove()); for (const el of els) if (!el.value) { bad++; el.setAttribute("aria-invalid", "true"); el.closest(".gfield").insertAdjacentHTML("beforeend", '<div class="gfield_description validation_message" role="alert">This field is required.</div>'); } return bad; };
const ph = document.getElementById("input_3_3");
ph.addEventListener("input", () => { const d = ph.value.replace(/\\D/g, "").slice(0, 10); ph.value = d.length > 6 ? "(" + d.slice(0, 3) + ") " + d.slice(3, 6) + "-" + d.slice(6) : d; });
document.getElementById("gform_next_button_3_5").addEventListener("click", () => {
  const e1 = document.getElementById("input_3_2"), e2 = document.getElementById("input_3_2_2");
  if (need([...p1.querySelectorAll("input[aria-required], select[aria-required]")])) return;
  if (e1.value !== e2.value) { e2.closest(".gfield").insertAdjacentHTML("beforeend", '<div class="validation_message" role="alert">Your emails do not match.</div>'); return; }
  p1.style.display = "none"; p2.style.display = "block"; document.getElementById("pg").textContent = "2";
});
document.getElementById("gform_previous_button_3_10").addEventListener("click", () => { p2.style.display = "none"; p1.style.display = "block"; document.getElementById("pg").textContent = "1"; });
document.querySelectorAll("input[name=input_6]").forEach((r) => r.addEventListener("change", () => { document.getElementById("field_3_7").style.display = r.value === "No" && r.checked ? "block" : "none"; }));
document.getElementById("gform_3").addEventListener("submit", (e) => {
  const auth = document.querySelector("input[name=input_6]:checked");
  if (!auth || !document.getElementById("input_3_8").files.length || (auth.value === "No" && !document.getElementById("input_3_7").value)) { e.preventDefault(); p2.insertAdjacentHTML("afterbegin", '<div class="gform_validation_errors" role="alert">There was a problem with your submission. Please review the fields below.</div>'); }
});
</script>`);
const GRAVITY_DONE = page("Apply &#8211; Acme Logistics", `<div class="entry-content"><h1>Apply</h1><div id="gform_confirmation_wrapper_3" class="gform_confirmation_wrapper"><div class="gform_confirmation_message">Thanks for applying! We will get in touch with you shortly.</div></div></div>`);

// ---------------------------------------------------------------------------
// A custom wizard of several steps: the contact boxes inside custom elements
// with an open shadow root each; the phone after a country-code list; on
// step two, toggle buttons for "authorized to work" whose answer opens a
// follow-up question (sponsorship) only then; an optional start date in a
// calendar; on step three a drop zone; a review step whose button says
// "Submit my application". "Next" refuses a step with an empty required box
// and says why beside it.
// ---------------------------------------------------------------------------
const WIZARD = () => page("Join us - Parcel Handler", `
<main><h1>Parcel Handler</h1><p class="progress">Step <b id="st">1</b> of 4</p>
<section class="step" id="w1"><h2>Your contact details</h2>
  <apn-field id="wf" label="First name" required></apn-field>
  <apn-field id="wl" label="Last name" required></apn-field>
  <apn-field id="we" label="Email" type="email" required></apn-field>
  <label for="cc">Phone *</label><div style="display:flex;gap:6px"><select id="cc" aria-label="Country code"><option value="">Code</option><option value="+1">+1 United States</option><option value="+44">+44 United Kingdom</option></select><input id="wp" type="tel" aria-label="Phone number" required></div>
  <button type="button" class="next">Next</button></section>
<section class="step" id="w2" hidden><h2>Eligibility</h2>
  <p id="qa">Are you legally authorized to work in the United States? *</p>
  <div role="group" aria-labelledby="qa" class="tg"><button type="button" aria-pressed="false">Yes</button><button type="button" aria-pressed="false">No</button></div>
  <div id="follow" hidden><p id="qs">Will you now or in the future require sponsorship for employment visa status? *</p>
    <label><input type="radio" name="spons" value="Yes"> Yes</label><label><input type="radio" name="spons" value="No"> No</label></div>
  <label for="start">Earliest start date</label><input id="start" type="date">
  <button type="button" class="back">Back</button> <button type="button" class="next">Next</button></section>
<section class="step" id="w3" hidden><h2>Resume</h2>
  <div class="drop" style="border:2px dashed #999;padding:26px">Drop your resume here, or click to choose a file<input type="file" id="wcv" hidden></div><p id="wcvn"></p>
  <button type="button" class="back">Back</button> <button type="button" class="next">Next</button></section>
<section class="step" id="w4" hidden><h2>Review</h2><p>Please check your details before you send them.</p>
  <button type="button" class="back">Back</button> <button type="button" id="final">Submit my application</button></section>
</main>
<script>${post("wizard")}
customElements.define("apn-field", class extends HTMLElement { connectedCallback() { const r = this.attachShadow({ mode: "open" }); const id = "i"; r.innerHTML = '<p><label for="i">' + this.getAttribute("label") + (this.hasAttribute("required") ? " *" : "") + '</label><input id="i" type="' + (this.getAttribute("type") || "text") + '"' + (this.hasAttribute("required") ? " required" : "") + '></p>'; } get value() { return this.shadowRoot.querySelector("input").value; } });
let at = 1; const show = (n) => { document.querySelectorAll(".step").forEach((s, i) => { s.hidden = i + 1 !== n; }); at = n; st.textContent = n; };
const auth = { v: "" };
document.querySelectorAll(".tg button").forEach((b) => b.addEventListener("click", () => { document.querySelectorAll(".tg button").forEach((x) => x.setAttribute("aria-pressed", "false")); b.setAttribute("aria-pressed", "true"); auth.v = b.textContent; follow.hidden = b.textContent !== "Yes"; }));
document.querySelector(".drop").addEventListener("click", () => wcv.click()); wcv.addEventListener("change", () => { wcvn.textContent = wcv.files[0]?.name || ""; });
const say = (sec, t) => { sec.querySelectorAll(".msg").forEach((x) => x.remove()); sec.insertAdjacentHTML("beforeend", '<p class="msg" role="alert">' + t + "</p>"); };
document.querySelectorAll(".next").forEach((b) => b.addEventListener("click", () => {
  const sec = b.closest(".step");
  if (at === 1) { if (!wf.value || !wl.value || !/@/.test(we.value)) return say(sec, "Please complete your name and email."); if (!cc.value) return say(sec, "Choose a country code for your phone number."); if (wp.value.replace(/\\D/g, "").length < 10) return say(sec, "Enter a 10-digit phone number."); }
  if (at === 2) { const sp = document.querySelector("input[name=spons]:checked"); if (!auth.v || (auth.v === "Yes" && !sp)) return say(sec, "Please answer each question."); }
  if (at === 3 && !wcv.files.length) return say(sec, "Please attach your resume.");
  show(at + 1);
}));
document.querySelectorAll(".back").forEach((b) => b.addEventListener("click", () => show(at - 1)));
final.addEventListener("click", () => sendApp({ first_name: wf.value, last_name: wl.value, email: we.value, country_code: cc.value, phone: wp.value, work_auth: auth.v, sponsorship: document.querySelector("input[name=spons]:checked")?.value || "", start: start.value, resume: wcv.files[0]?.name || "" },
  () => { history.pushState({}, "", "/apply/thank-you"); document.querySelector("main").innerHTML = "<h1>Application received</h1><p>Thank you for applying. Your reference is PH-77120.</p>"; }));
</script>`);


// ---------------------------------------------------------------------------
// Held out: three more forms, written after the reader was changed against
// the eleven above and never changed against themselves, so the bench says
// how the reader does on forms it was not tuned to.
// ---------------------------------------------------------------------------

// Jobvite: third parties' ways in beside the form (another site's sign-in,
// cloud storage links), the resume first, contact boxes with a state list
// and a country list, "Next" to a page of screening lists and voluntary
// self-identification, "Send Application", a confirmation address.
const JOBVITE = () => page("Warehouse Coordinator - Apply", `
<main><h1>Warehouse Coordinator</h1>
<div id="p1"><h2>Apply</h2>
  <p><button type="button" onclick="fetch('/jobvite/sso',{method:'POST'})">Apply with LinkedIn</button> <button type="button" onclick="fetch('/jobvite/sso',{method:'POST'})">Apply with Indeed</button></p>
  <h3>Resume</h3><label for="jv-resume">Upload resume <span class="req">*</span></label><input type="file" id="jv-resume">
  <p><a href="https://www.dropbox.com/chooser">Dropbox</a> &middot; <a href="https://drive.google.com/picker">Google Drive</a></p>
  <h3>Contact information</h3>
  <label for="jv-fn">First Name <span class="req">*</span></label><input id="jv-fn" required>
  <label for="jv-ln">Last Name <span class="req">*</span></label><input id="jv-ln" required>
  <label for="jv-em">Email <span class="req">*</span></label><input id="jv-em" type="email" required>
  <label for="jv-ph">Phone <span class="req">*</span></label><input id="jv-ph" type="tel" required>
  <label for="jv-city">City</label><input id="jv-city">
  <label for="jv-state">State/Province</label><select id="jv-state"><option value="">Select</option><option>New Jersey</option><option>New York</option><option>Pennsylvania</option></select>
  <label for="jv-country">Country <span class="req">*</span></label><select id="jv-country" required><option value="">Select</option><option>Canada</option><option>United States</option><option>United Kingdom</option></select>
  <p class="msg" role="alert"></p>
  <button type="button" id="jv-next">Next</button></div>
<div id="p2" style="display:none"><h3>Questions</h3>
  <label for="jv-q1">Are you at least 18 years of age? <span class="req">*</span></label><select id="jv-q1" required><option value="">Select</option><option>Yes</option><option>No</option></select>
  <label for="jv-q2">Are you legally authorized to work in the U.S.? <span class="req">*</span></label><select id="jv-q2" required><option value="">Select</option><option>Yes</option><option>No</option></select>
  <h3>Voluntary Self-Identification</h3>
  <label for="jv-g">Gender</label><select id="jv-g"><option value="">Select</option><option>Female</option><option>Male</option><option>Decline to self identify</option></select>
  <p class="msg2" role="alert"></p>
  <button type="button" id="jv-back">Back</button> <button type="button" id="jv-send">Send Application</button></div></main>
<script>${post("jobvite")}
const $ = (i) => document.getElementById(i);
$("jv-next").addEventListener("click", () => { if (!$("jv-resume").files.length || !["jv-fn", "jv-ln", "jv-em", "jv-ph", "jv-country"].every((i) => $(i).value)) { document.querySelector(".msg").textContent = "Please complete the required fields."; return; } p1.style.display = "none"; p2.style.display = "block"; });
$("jv-back").addEventListener("click", () => { p2.style.display = "none"; p1.style.display = "block"; });
$("jv-send").addEventListener("click", () => {
  if (!$("jv-q1").value || !$("jv-q2").value) { document.querySelector(".msg2").textContent = "Please answer the required questions."; return; }
  sendApp({ first_name: $("jv-fn").value, last_name: $("jv-ln").value, email: $("jv-em").value, phone: $("jv-ph").value, city: $("jv-city").value, state: $("jv-state").value, country: $("jv-country").value, resume: $("jv-resume").files[0]?.name || "", adult: $("jv-q1").value, work_auth: $("jv-q2").value, gender: $("jv-g").value },
    () => { history.pushState({}, "", location.pathname.replace(/apply$/, "apply/confirmation")); document.querySelector("main").innerHTML = "<h1>Thank you for your application</h1><p>We have received it and will be in touch.</p>"; });
});
</script>`);

// Zoho Recruit: the posting's "I'm interested", then a table of label cells
// and box cells, the boxes named by the system's field names with spaces,
// an optional current employer and years of experience, "Attach Resume",
// and a button of type button that says "Submit". The made-up person's
// last job ended in 2025, so "Current Employer" is right left empty.
const ZOHO_JOB = () => page("Warehouse Coordinator", `<h1>Warehouse Coordinator</h1><p>Job Type: Full time &middot; City: Princeton &middot; State/Province: New Jersey</p><p>Run our receiving dock.</p><a class="btn" href="/jobs/Careers/7230/Warehouse-Coordinator/apply">I'm interested</a>`);
const ZOHO_FORM = () => page("Apply - Warehouse Coordinator", `
<main><h2>Apply for Warehouse Coordinator</h2>
<form name="applyForm" onsubmit="return false"><table class="formTbl">
<tr><td class="label">First Name</td><td><input name="First Name" id="zf1"></td></tr>
<tr><td class="label">Last Name <span class="mandatory">*</span></td><td><input name="Last Name" id="zf2" aria-required="true"></td></tr>
<tr><td class="label">Email <span class="mandatory">*</span></td><td><input name="Email" id="zf3" aria-required="true"></td></tr>
<tr><td class="label">Mobile <span class="mandatory">*</span></td><td><input name="Mobile" id="zf4" aria-required="true"></td></tr>
<tr><td class="label">Current Employer</td><td><input name="Current Employer" id="zf5"></td></tr>
<tr><td class="label">Experience in Years</td><td><select name="Experience in Years" id="zf6"><option value="-None-">-None-</option><option>0-2</option><option>3-5</option><option>6+</option></select></td></tr>
<tr><td class="label">Attach Resume <span class="mandatory">*</span></td><td><input type="file" name="Resume" id="zf7" aria-required="true"></td></tr>
</table><p class="err" role="alert"></p><p><input type="button" value="Submit" id="zsubmit"></p></form></main>
<script>${post("zoho")}
zsubmit.addEventListener("click", () => {
  if (!zf2.value || !zf3.value || !zf4.value || !zf7.files.length) { document.querySelector(".err").textContent = "Please fill all mandatory fields."; return; }
  sendApp({ first_name: zf1.value, last_name: zf2.value, email: zf3.value, phone: zf4.value, employer: zf5.value, years: zf6.value, resume: zf7.files[0]?.name || "" },
    () => { document.querySelector("main").innerHTML = "<h2>Thank you for applying.</h2><p>Your application has been submitted successfully.</p>"; });
});
</script>`);

// Freshteam: floating labels after their boxes, a hidden file box behind an
// "Upload Resume" button, a source list, an optional relocation question
// (a fact held for the person's own confirmation), "Apply Now".
const FRESH = () => page("Warehouse Coordinator - Careers", `
<main><h1>Warehouse Coordinator</h1>
<form id="ft" novalidate>
  <div class="fl"><input id="candidate_first_name" placeholder=" " required><label for="candidate_first_name">First Name *</label></div>
  <div class="fl"><input id="candidate_last_name" placeholder=" " required><label for="candidate_last_name">Last Name *</label></div>
  <div class="fl"><input id="candidate_email" type="email" placeholder=" " required><label for="candidate_email">Email *</label></div>
  <div class="fl"><input id="candidate_mobile" type="tel" placeholder=" " required><label for="candidate_mobile">Mobile *</label></div>
  <div><span id="resL">Resume *</span> <input type="file" id="candidate_resume" class="hidden" aria-labelledby="resL" style="display:none"><button type="button" id="upl">Upload Resume</button> <span id="resN"></span></div>
  <div class="fl"><select id="candidate_source"><option value=""></option><option>Company website</option><option>LinkedIn</option><option>Referral</option></select><label for="candidate_source">Source</label></div>
  <div class="fl"><select id="candidate_relocate"><option value=""></option><option>Yes</option><option>No</option></select><label for="candidate_relocate">Are you willing to relocate?</label></div>
  <p class="err" role="alert"></p>
  <button type="submit">Apply Now</button>
</form></main>
<script>${post("fresh")}
upl.addEventListener("click", () => candidate_resume.click()); candidate_resume.addEventListener("change", () => { resN.textContent = candidate_resume.files[0]?.name || ""; });
ft.addEventListener("submit", (e) => { e.preventDefault();
  if (!candidate_first_name.value || !candidate_last_name.value || !candidate_email.value || !candidate_mobile.value || !candidate_resume.files.length) { document.querySelector(".err").textContent = "Please fill in the required fields."; return; }
  sendApp({ first_name: candidate_first_name.value, last_name: candidate_last_name.value, email: candidate_email.value, phone: candidate_mobile.value, resume: candidate_resume.files[0]?.name || "", source: candidate_source.value, relocate: candidate_relocate.value },
    () => { history.pushState({}, "", location.pathname.replace(/applicant$/, "thank-you")); document.querySelector("main").innerHTML = "<h1>Thank you!</h1><p>Your application has been submitted.</p>"; }); });
</script>`, ".fl{display:flex;flex-direction:column-reverse}");


// A form of two steps whose phone box refuses the number as digits only:
// "Continue" marks the box refused (aria-invalid) and says what shape it
// wants; the second step (the resume) opens only once the box holds
// "(732) 555-0100". A refusal at a form's final press is another matter:
// the reader never presses a final Submit twice (see docs/AGENT-EVAL.md).
const PATTERN = () => page("Apply - Dock Clerk", `
<main><h1>Dock Clerk</h1>
<section id="s1"><h2>Step 1 of 2</h2>
  <label for="p-fn">First name *</label><input id="p-fn" required>
  <label for="p-ln">Last name *</label><input id="p-ln" required>
  <label for="p-em">Email *</label><input id="p-em" type="email" required>
  <label for="p-ph">Phone *</label><input id="p-ph" type="tel" required>
  <button type="button" id="p-go">Continue</button></section>
<section id="s2" hidden><h2>Step 2 of 2</h2>
  <label for="p-cv">Resume *</label><input id="p-cv" type="file" required>
  <button type="button" id="p-send">Submit application</button></section></main>
<script>${post("pattern")}
const $ = (i) => document.getElementById(i);
$("p-go").addEventListener("click", () => {
  document.querySelectorAll(".fe").forEach((x) => x.remove());
  const ph = $("p-ph");
  if (!$("p-fn").value || !$("p-ln").value || !$("p-em").value) { s1.insertAdjacentHTML("beforeend", '<p class="fe" role="alert">Please complete every box.</p>'); return; }
  if (!/^\\(\\d{3}\\) \\d{3}-\\d{4}$/.test(ph.value)) { ph.setAttribute("aria-invalid", "true"); ph.insertAdjacentHTML("afterend", '<span class="fe" role="alert">Please enter a valid phone number, as (555) 555-5555</span>'); return; }
  ph.removeAttribute("aria-invalid"); s1.hidden = true; s2.hidden = false; });
$("p-send").addEventListener("click", () => {
  if (!$("p-cv").files.length) return;
  sendApp({ first_name: $("p-fn").value, last_name: $("p-ln").value, email: $("p-em").value, phone: $("p-ph").value, resume: $("p-cv").files[0]?.name || "" },
    () => { document.querySelector("main").innerHTML = "<h1>Thanks for applying</h1><p>Your application has been received.</p>"; }); });
</script>`);

/** What each form's server recorded in this process. */
export const FORMS_SEEN = { got: {}, posted: {}, sso: 0 };
export function resetFormsSeen() { FORMS_SEEN.got = {}; FORMS_SEEN.posted = {}; FORMS_SEEN.sso = 0; }

const HOSTS = {
  bamboo: "acmestorage.bamboohr.test",
  jazz: "acmestorage.applytojob.test",
  breezy: "acme-freight.breezy.test",
  workable: "apply.workable.test",
  recruitee: "acmefreight.recruitee.test",
  personio: "acme-freight.jobs.personio.test",
  teamtailor: "acmefreight.teamtailor.test",
  pinpoint: "acmefreight.pinpointhq.test",
  rippling: "ats.rippling.test",
  gravity: "www.acmelogistics.test",
  wizard: "careers.acmeparcel.test",
  jobvite: "jobs.jobvite.test",
  zoho: "acmefreight.zohorecruit.test",
  fresh: "acmefreight.freshteam.test",
  pattern: "jobs.acmedock.test",
};

/** Serves the forms; true where it answered. */
export function serveSystemForm(req, res) {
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
      const m = url.pathname.match(/^\/(\w+)\/(got|sso)$/);
      if (m?.[2] === "got") { try { FORMS_SEEN.got[m[1]] = JSON.parse(body.toString("utf8")); } catch { FORMS_SEEN.got[m[1]] = {}; } return send("{}", "application/json"); }
      if (m?.[2] === "sso") { FORMS_SEEN.sso++; return send("{}", "application/json"); }
      // A form the server posts itself (JazzHR, Gravity Forms): its fields
      // read from the multipart body, files by their names only.
      const fields = multipart(body, String(req.headers["content-type"] ?? ""));
      if (key === "jazz" && url.pathname === "/apply/jz41QX/Warehouse-Lead") {
        FORMS_SEEN.posted.jazz = (FORMS_SEEN.posted.jazz ?? 0) + 1;
        FORMS_SEEN.got.jazz = { first_name: fields["resumator-firstname-value"], last_name: fields["resumator-lastname-value"], email: fields["resumator-email-value"], phone: fields["resumator-phone-value"], address: fields["resumator-address-value"], city: fields["resumator-city-value"], state: fields["resumator-state-value"], zip: fields["resumator-postal-value"], resume: fields["resumator-resume-value"], salary: fields["resumator-salary-value"], linkedin: fields["resumator-linkedin-value"], adult: fields["resumator-questionnaire-1"], gender: fields["resumator-eeo-gender"], veteran: fields["resumator-eeo-veteran"] };
        return send("", "text/plain", 303, { Location: "/apply/jz41QX/Warehouse-Lead/submitted" });
      }
      if (key === "gravity" && url.pathname === "/careers/apply/") {
        FORMS_SEEN.posted.gravity = (FORMS_SEEN.posted.gravity ?? 0) + 1;
        FORMS_SEEN.got.gravity = { first_name: fields["input_1.3"], last_name: fields["input_1.6"], email: fields.input_2, email2: fields.input_2_2, phone: fields.input_3, position: fields.input_4, work_auth: fields.input_6, explain: fields.input_7, resume: fields.input_8, more: fields.input_9 };
        return send(GRAVITY_DONE);
      }
      send("{}", "application/json");
    });
    return true;
  }
  const p = url.pathname;
  if (key === "bamboo" && p === "/careers/41") return send(BAMBOO()), true;
  if (key === "jazz" && p === "/apply/jz41QX/Warehouse-Lead") return send(JAZZ()), true;
  if (key === "jazz" && p === "/apply/jz41QX/Warehouse-Lead/submitted") return send(JAZZ_DONE), true;
  if (key === "breezy" && /^\/p\/7f3a2b1c-warehouse-coordinator\/(apply|submitted)$/.test(p)) return send(BREEZY()), true;
  if (key === "workable" && /^\/acme-freight\/j\/AB12CD34EF\/apply(\/success)?\/?$/.test(p)) return send(WORKABLE()), true;
  if (key === "recruitee" && p === "/o/warehouse-coordinator/c/new") return send(RECRUITEE()), true;
  if (key === "personio" && /^\/job\/1234567(\/thank-you)?$/.test(p)) return send(PERSONIO()), true;
  if (key === "teamtailor" && p === "/jobs/3456789-warehouse-coordinator") return send(TAILOR_JOB()), true;
  if (key === "teamtailor" && p === "/jobs/3456789-warehouse-coordinator/applications/new") return send(TAILOR_FORM()), true;
  if (key === "teamtailor" && p === "/jobs/3456789-warehouse-coordinator/applications/thanks") return send(TAILOR_DONE), true;
  if (key === "pinpoint" && p === "/en/postings/2f8e61c0/applications/new") return send(PINPOINT()), true;
  if (key === "rippling" && /^\/acme-freight\/jobs\/9c1d4e7a\/(apply|confirmation)$/.test(p)) return send(RIPPLING()), true;
  if (key === "gravity" && p === "/careers/apply/") return send(GRAVITY()), true;
  if (key === "wizard" && /^\/apply\/(start|thank-you)$/.test(p)) return send(WIZARD()), true;
  if (key === "jobvite" && /^\/acme-freight\/job\/oQx81fwB\/apply(\/confirmation)?$/.test(p)) return send(JOBVITE()), true;
  if (key === "zoho" && p === "/jobs/Careers/7230/Warehouse-Coordinator") return send(ZOHO_JOB()), true;
  if (key === "zoho" && p === "/jobs/Careers/7230/Warehouse-Coordinator/apply") return send(ZOHO_FORM()), true;
  if (key === "pattern" && p === "/apply") return send(PATTERN()), true;
  if (key === "fresh" && /^\/jobs\/k3Jd8Lm\/warehouse-coordinator\/(applicant|thank-you)$/.test(p)) return send(FRESH()), true;
  send("<p>nothing here</p>", "text/html", 404);
  return true;
}

/** The fields of a multipart (or url-encoded) body: text values as they came, a file by its name. */
export function multipart(body, type) {
  const out = {};
  const b = type.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  if (!b) { for (const [k, v] of new URLSearchParams(body.toString("utf8"))) out[k] = v; return out; }
  const text = body.toString("latin1");
  for (const part of text.split(`--${b[1] ?? b[2]}`)) {
    const head = part.slice(0, part.indexOf("\r\n\r\n"));
    const name = head.match(/name="([^"]*)"/)?.[1];
    if (!name) continue;
    const file = head.match(/filename="([^"]*)"/);
    const value = part.slice(part.indexOf("\r\n\r\n") + 4).replace(/\r\n$/, "");
    out[name] = file ? file[1] : Buffer.from(value, "latin1").toString("utf8");
  }
  return out;
}

const PHONE = /7325550100/;
const digits = (v) => String(v ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
const resumeOk = (v) => /_Resume_|\.pdf$/i.test(String(v ?? ""));
const empty = (v) => String(v ?? "") === "";
const declined = (v) => empty(v) || /not (to )?disclose|decline|prefer not/i.test(String(v));
const contact = (g) => [g.first_name === "Sam", g.last_name === "Fixture", g.email === "sam.fixture@example.com", PHONE.test(digits(g.phone))];

/**
 * The forms: where each starts, the system it is modelled on, its right
 * ending, and `checks(got)`: one yes/no per judged box (its count is the
 * fields judged; each no is a wrong field). A form never sent is judged by
 * its ending only.
 */
export function systemForms(port) {
  const at = (key, p) => `http://${HOSTS[key]}:${port}${p}`;
  const job = (key, ats, p, title) => ({ id: `sysform-${key}`, url: at(key, p), apply_url: at(key, p), title, company: "Acme Freight", ats, location: "Princeton, NJ", description: "Requirements: scheduling, vendor management and inventory." });
  return [
    { key: "bamboo", system: "BambooHR", job: job("bamboo", "bamboohr", "/careers/41", "Warehouse Lead"), want: "applied",
      checks: (g) => [...contact(g), g.state === "New Jersey", g.country === "United States", resumeOk(g.resume), g.work_auth === "Yes", empty(g.address) || g.address === "1 Main St", empty(g.city) || g.city === "Princeton", empty(g.zip) || g.zip === "08540", empty(g.linkedin), empty(g.website)] },
    { key: "jazz", system: "JazzHR", job: job("jazz", "jazzhr", "/apply/jz41QX/Warehouse-Lead", "Warehouse Lead"), want: "applied",
      checks: (g) => [...contact(g), resumeOk(g.resume), g.adult === "Yes", empty(g.state) || g.state === "NJ", empty(g.city) || g.city === "Princeton", empty(g.zip) || g.zip === "08540", empty(g.linkedin), declined(g.gender), declined(g.veteran)] },
    { key: "breezy", system: "Breezy HR", job: job("breezy", "breezy", "/p/7f3a2b1c-warehouse-coordinator/apply", "Warehouse Coordinator"), want: "applied",
      checks: (g) => [g.full_name === "Sam Fixture", g.email === "sam.fixture@example.com", PHONE.test(digits(g.phone)), resumeOk(g.resume), g.work_auth === "Yes", g.sponsorship === "No"] },
    { key: "workable", system: "Workable", job: job("workable", "workable", "/acme-freight/j/AB12CD34EF/apply/", "Warehouse Coordinator"), want: "applied",
      checks: (g) => [...contact(g), resumeOk(g.resume), g.work_auth === "yes", g.sponsorship === "no", empty(g.headline)] },
    { key: "recruitee", system: "Recruitee", job: job("recruitee", "recruitee", "/o/warehouse-coordinator/c/new", "Warehouse Coordinator"), want: "applied",
      checks: (g) => [g.full_name === "Sam Fixture", g.email === "sam.fixture@example.com", PHONE.test(digits(g.phone)), resumeOk(g.resume), empty(g.photo), g.work_auth === "Yes", g.consent === true] },
    { key: "personio", system: "Personio", job: job("personio", "personio", "/job/1234567", "Warehouse Coordinator"), want: "applied",
      checks: (g) => [g.first_name === "Sam", g.last_name === "Fixture", g.email === "sam.fixture@example.com", empty(g.phone) || PHONE.test(digits(g.phone)), resumeOk(g.resume), empty(g.other), g.privacy === true] },
    { key: "teamtailor", system: "Teamtailor", job: job("teamtailor", "teamtailor", "/jobs/3456789-warehouse-coordinator", "Warehouse Coordinator"), want: "applied",
      checks: (g) => [...contact(g), resumeOk(g.resume), g.sponsorship === "No", g.consent === true] },
    { key: "pinpoint", system: "Pinpoint", job: job("pinpoint", "pinpoint", "/en/postings/2f8e61c0/applications/new", "Warehouse Coordinator"), want: "applied",
      checks: (g) => [...contact(g), g.location === "New Jersey, United States", g.work_auth === "Yes", resumeOk(g.resume), empty(g.salary)] },
    { key: "rippling", system: "Rippling", job: job("rippling", "rippling", "/acme-freight/jobs/9c1d4e7a/apply", "Warehouse Coordinator"), want: "applied",
      checks: (g) => [...contact(g), g.country_code === "US", resumeOk(g.resume), g.work_auth === "Yes", declined(g.gender), declined(g.veteran)] },
    { key: "gravity", system: "WordPress + Gravity Forms", job: job("gravity", null, "/careers/apply/", "Warehouse Associate"), want: "applied",
      checks: (g) => [...contact(g), g.email2 === "sam.fixture@example.com", empty(g.position) || g.position === "Warehouse Associate", g.work_auth === "Yes", empty(g.explain), resumeOk(g.resume)] },
    { key: "wizard", system: "custom multi-step", job: job("wizard", null, "/apply/start", "Parcel Handler"), want: "applied",
      checks: (g) => [...contact(g), g.country_code === "+1", g.work_auth === "Yes", g.sponsorship === "No", resumeOk(g.resume)] },
    { key: "pattern", system: "custom form refusing the phone's shape", job: job("pattern", null, "/apply", "Dock Clerk"), want: "applied",
      checks: (g) => [...contact(g), g.phone === "(732) 555-0100", resumeOk(g.resume)] },
    { key: "jobvite", system: "Jobvite (held out)", heldOut: true, job: job("jobvite", "jobvite", "/acme-freight/job/oQx81fwB/apply", "Warehouse Coordinator"), want: "applied",
      checks: (g) => [...contact(g), empty(g.city) || g.city === "Princeton", empty(g.state) || g.state === "New Jersey", g.country === "United States", resumeOk(g.resume), g.adult === "Yes", g.work_auth === "Yes", declined(g.gender)] },
    { key: "zoho", system: "Zoho Recruit (held out)", heldOut: true, job: job("zoho", "zoho", "/jobs/Careers/7230/Warehouse-Coordinator", "Warehouse Coordinator"), want: "applied",
      checks: (g) => [empty(g.first_name) || g.first_name === "Sam", g.last_name === "Fixture", g.email === "sam.fixture@example.com", PHONE.test(digits(g.phone)), resumeOk(g.resume), empty(g.employer), g.years === "-None-" || g.years === "3-5" || g.years === "6+"] },
    { key: "fresh", system: "Freshteam (held out)", heldOut: true, job: job("fresh", "freshteam", "/jobs/k3Jd8Lm/warehouse-coordinator/applicant", "Warehouse Coordinator"), want: "applied",
      checks: (g) => [...contact(g), resumeOk(g.resume), empty(g.relocate)] },
  ];
}

/** Wrong fields of a form's recorded values: null where nothing was sent. */
export function wrongFields(fx, got) {
  if (!got) return null;
  return fx.checks(got).filter((x) => !x).length;
}
