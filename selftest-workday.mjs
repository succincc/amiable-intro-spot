// A Workday application, as its own pages draw one, for selftest.mjs.
//
// Workday is most of what is found, qualified and sent, and the shapes it
// stopped on in a week were three: "no submit button found after filling N
// fields", "N required items are still empty" and "the portal refused to
// move past this screen over: Error-…". This draws the screens those came
// from with the widgets Workday uses — a multiselect that keeps its answer
// beside its search box, prompt lists that open on a button, a radio group
// with no input of its own, a date in three spinbuttons, an agreement box,
// the self-identification set, a review screen whose one button is Submit
// — and refuses a screen exactly as Workday does: the screen stays, an
// error list at the top names each field "Error-<its label>", and the field
// is marked invalid.
//
// Made-up employer and person. Nothing leaves the machine.

/** The page. `mode` changes one thing, to reproduce one shape at a time. */
export function workdayPage(mode = "") {
  // closure REL: the posting as production met it (46763564700): Apply, then Apply Manually, which opens the
  // application step at its own address, drawn late ("late" below).
  // Renaissance (holds report A'): "latechromepost" is the same, the step's first load drawing only the portal's own
  // header (a language picker, Settings, the signed-in account's button) and no application step.
  // Assurance (round 46983934974, 5 Workday postings at 5 employers): the POSTING's own page drawn with nothing on it
  // at the door (no button, no link, no box; the document complete), so no banner was answered and Apply never
  // pressed; the step loop's reload then drew the posting, a cookie banner over it, and the posting was filed "No
  // submit button found after filling 0 fields. The page offered: Read Full Privacy Message | Decline | Accept
  // Cookies | English | Sign In | Search for Jobs | main menu | Apply". "blankdoor": the first load draws nothing;
  // loaded again, the posting with its banner, Apply, then Apply Manually.
  if (mode === "blankdoor") {
    return `<!doctype html><html><head><title>Dock Lead</title>
<style>#banner { position: fixed; left: 0; right: 0; bottom: 0; height: 60%; background: #fff; border-top: 2px solid #333; padding: 12px; }</style></head><body>
<div id="posting" style="display:none">
<header><button type="button">English</button> <button type="button">Sign In</button> <button type="button">Search for Jobs</button> <button type="button" aria-label="main menu">main menu</button></header>
<div data-automation-id="jobPostingPage"><h2 data-automation-id="jobPostingHeader">Dock Lead</h2>
<p>Posted Today</p><div data-automation-id="jobPostingDescription"><p>Job description: lead the dock team; receiving, scheduling and inventory counts.</p></div>
<a role="button" href="#" id="apply" data-automation-id="adventureButton">Apply</a>
<div id="how" hidden><a role="button" data-automation-id="applyManually" href="/en-US/External/job/Princeton-NJ/Dock-Lead_R1/apply/applyManually">Apply Manually</a></div></div>
<div id="banner" data-automation-id="legalNotice"><p>We use cookies to run this site and to improve it.</p>
<button type="button" id="privacy">Read Full Privacy Message</button> <button type="button" id="decline" data-automation-id="legalNoticeDeclineButton">Decline</button> <button type="button" id="accept" data-automation-id="legalNoticeAcceptButton">Accept Cookies</button></div>
</div>
<script>
let seen = false;
try { seen = sessionStorage.getItem("wd-door-seen") === "1"; sessionStorage.setItem("wd-door-seen", "1"); } catch { seen = false; }
if (seen) document.getElementById("posting").style.display = "";
for (const id of ["accept", "decline"]) document.getElementById(id).addEventListener("click", () => { fetch("/wd-banner?pressed=" + id).catch(() => {}); document.getElementById("banner").remove(); });
document.getElementById("apply").addEventListener("click", (e) => { e.preventDefault(); if (document.getElementById("banner")) return; document.getElementById("how").hidden = false; });
</script></body></html>`;
  }
  if (mode === "latepost" || mode === "latechromepost") {
    return `<!doctype html><html><head><title>Dock Lead</title></head><body>
<div data-automation-id="jobPostingPage"><h2 data-automation-id="jobPostingHeader">Dock Lead</h2>
<p>Posted Today</p><div data-automation-id="jobPostingDescription"><p>Job description: lead the dock team; receiving, scheduling and inventory counts.</p></div>
<a role="button" href="#" id="apply" data-automation-id="adventureButton">Apply</a>
<div id="how" hidden><a role="button" data-automation-id="applyManually" href="/en-US/External/job/Princeton-NJ/Dock-Lead_R1/apply/applyManually?mode=${mode.replace("post", "")}">Apply Manually</a></div></div>
<script>document.getElementById("apply").addEventListener("click", (e) => { e.preventDefault(); document.getElementById("how").hidden = false; });</script>
</body></html>`;
  }
  return `<!doctype html><html><head><title>Dock Lead</title>
<style>
  body { font-family: sans-serif; }
  .opt { padding: 4px 8px; cursor: pointer; }
  [role=listbox] { border: 1px solid #999; background: #fff; max-width: 360px; }
  .hidden { display: none; }
  footer { margin-top: 24px; }
</style></head><body>
${mode === "late" ? '<h1 id="late-heading">Apply Manually</h1>' : mode === "latechrome" ? '<div id="late-heading"><button type="button">English</button> <button type="button">Settings</button> <button type="button">sam.fixture@example.com</button><h1>Apply Manually</h1></div>' : ""}
<div data-automation-id="applyFlowPage"${/^late(chrome)?$/.test(mode) ? ' style="display:none"' : ""}>
  <h2 data-automation-id="jobPostingHeader">Dock Lead</h2>
  <ol data-automation-id="progressBar"></ol>
  <div id="errors" data-automation-id="errorBanner" class="hidden"></div>
  <div id="step"></div>
  <footer><button id="back" data-automation-id="backButton" type="button">Back</button>
  <button id="next" data-automation-id="bottom-navigation-next-button" type="button">Save and Continue</button></footer>
</div>
<script>
const MODE = ${JSON.stringify(mode)};
const STEPS = ["My Information", "My Experience", "Application Questions", "Voluntary Disclosures", "Self Identify", "Review"];
let at = 0;
const got = {};
const $ = (s, r = document) => r.querySelector(s);
let uid = 0;
const id = () => "input-" + (++uid);

function field(key, label, inner, required = true) {
  return '<div data-automation-id="formField-' + key + '" data-key="' + key + '" data-required="' + required + '">' +
    '<label id="label-' + key + '" for="in-' + key + '">' + label + (required ? '<abbr title="required">*</abbr>' : '') + '</label>' + inner +
    '<div data-automation-id="inputAlert" class="hidden"></div></div>';
}
function text(key, label, required = true, type = "text") {
  return field(key, label, '<input id="in-' + key + '" data-automation-id="' + key + '" type="' + type + '"' + (required ? ' aria-required="true"' : '') + '>', required);
}
// Workday's single pick: a button that opens a list of prompt options.
function pick(key, label, options, required = true, preset = "") {
  return field(key, label, '<button id="in-' + key + '" type="button" aria-haspopup="listbox" data-automation-id="' + key + '" aria-label="' + label + ' ' + (preset || "Select One") + (required ? ' Required' : '') + '" value="' + preset + '" data-options="' + encodeURIComponent(JSON.stringify(options)) + '">' + (preset || "Select One") + '</button>', required);
}
// Workday's multiselect: a search box, and what is chosen drawn beside it.
function multi(key, label, options) {
  return field(key, label, '<div data-automation-id="multiselectInputContainer"><div class="chosen"></div><input id="in-' + key + '" data-automation-id="searchBox" role="combobox" aria-required="true" aria-expanded="false" placeholder="Search" data-options="' + encodeURIComponent(JSON.stringify(options)) + '"></div>');
}
// Workday's yes/no as a group of radio inputs inside a fieldset.
function radios(key, label, options) {
  return '<fieldset data-automation-id="formField-' + key + '" data-key="' + key + '" data-required="true"><legend><label>' + label + '<abbr title="required">*</abbr></label></legend><div role="radiogroup" aria-required="true" data-automation-id="' + key + '">' +
    options.map((o, i) => '<span><input type="radio" id="' + key + i + '" name="' + key + '" value="' + o + '"><label for="' + key + i + '">' + o + '</label></span>').join("") + '</div><div data-automation-id="inputAlert" class="hidden"></div></fieldset>';
}
function date(key, label) {
  return field(key, label, '<div data-automation-id="dateInputWrapper">' +
    '<input data-automation-id="dateSectionMonth-input" role="spinbutton" aria-label="Month" aria-required="true" aria-valuemin="1" aria-valuemax="12" maxlength="2" size="2">/' +
    '<input data-automation-id="dateSectionDay-input" role="spinbutton" aria-label="Day" aria-required="true" aria-valuemin="1" aria-valuemax="31" maxlength="2" size="2">/' +
    '<input data-automation-id="dateSectionYear-input" role="spinbutton" aria-label="Year" aria-required="true" maxlength="4" size="4">' +
    '<button type="button" data-automation-id="dateIcon" aria-label="Calendar">&#128197;</button></div>');
}

// Workday's month/year date: two spinbuttons whose ids carry the block's field ("workExperience-2--endDate-…").
function monthYear(base, v) {
  return '<div data-automation-id="dateInputWrapper">' +
    '<input id="' + base + '-dateSectionMonth-input" data-automation-id="dateSectionMonth-input" role="spinbutton" aria-label="Month" aria-required="true" maxlength="2" size="2" value="' + v[0] + '">/' +
    '<input id="' + base + '-dateSectionYear-input" data-automation-id="dateSectionYear-input" role="spinbutton" aria-label="Year" aria-required="true" maxlength="4" size="4" value="' + v[1] + '"></div>';
}
function wexp(n, title, company, from, to, loc = false) {
  const b = "workExperience-" + (40 + n) + "--";
  // asr/exe "experience-location": the block's one free-text Location box, required, named only by its id.
  const where = loc ? field("wx" + n + "loc", "Location", '<input id="' + b + 'location" data-automation-id="location" aria-required="true">') : "";
  return '<div data-automation-id="workExperience-' + n + '" role="group" aria-label="Work Experience ' + n + '"><h4>Work Experience ' + n + '</h4>' +
    field("wx" + n + "title", "Job Title", '<input id="' + b + 'jobTitle" data-automation-id="jobTitle" aria-required="true" value="' + title + '">') +
    field("wx" + n + "company", "Company", '<input id="' + b + 'companyName" data-automation-id="company" value="' + company + '">', false) + where +
    field("wx" + n + "current", "I currently work here", '<span><input type="checkbox" id="' + b + 'currentlyWorkHere" data-automation-id="currentlyWorkHere" data-block="' + n + '"><label for="' + b + 'currentlyWorkHere">I currently work here</label></span>', false) +
    field("wx" + n + "from", "From", monthYear(b + "startDate", from)) +
    '<div id="to-' + n + '">' + field("wx" + n + "to", "To", monthYear(b + "endDate", to)) + '</div></div>';
}

function screen() {
  const name = STEPS[at];
  $("[data-automation-id=progressBar]").innerHTML = STEPS.map((s, i) => '<li' + (i === at ? ' data-automation-id="progressBarActiveStep"' : '') + '>' + s + '</li>').join("");
  $("#errors").classList.add("hidden");
  $("#next").textContent = at === STEPS.length - 1 ? "Submit" : "Save and Continue";
  let h = '<h3>' + name + '</h3>';
  if (name === "My Information") {
    h += multi("source", "How Did You Hear About Us?", ["Company Website", "Job Board", "Referral", "Other Job Site"]);
    h += radios("candidateIsPreviousWorker", "Have you previously been employed by Example Freight?", ["Yes", "No"]);
    h += pick("countryDropdown", "Country", ["United States of America", "Canada"], true, "United States of America");
    h += text("legalNameSection_firstName", "First Name") + text("legalNameSection_lastName", "Last Name");
    h += text("addressSection_addressLine1", "Address Line 1") + text("addressSection_city", "City");
    h += pick("addressSection_countryRegion", "State", ["New Jersey", "New York", "Pennsylvania"]);
    h += text("addressSection_postalCode", "Postal Code");
    h += text("email", "Email Address", true, "email");
    h += pick("phone-device-type", "Phone Device Type", ["Home", "Mobile", "Work"]);
    h += text("phone-number", "Phone Number", true, "tel");
  } else if (name === "My Experience") {
    h += '<div data-automation-id="formField-resume" data-key="resume" data-required="true"><label>Resume/CV<abbr title="required">*</abbr></label>' +
      '<div data-automation-id="attachments-FileUpload"><input id="in-resume" data-automation-id="file-upload-input-ref" type="file"><div data-automation-id="file-upload-successful" class="hidden">Successfully Uploaded!</div></div><div data-automation-id="inputAlert" class="hidden"></div></div>';
    if (MODE !== "no-links") h += text("linkedinQuestion", "LinkedIn", false);
    // Two Work Experience blocks as Workday's reading of the resume leaves them: the current role with no To,
    // a past role whose To holds a month and no year (apply 46579476108: "Error-To … Invalid Date: 12/").
    if (MODE === "experience") h += wexp(1, "Operations Lead", "Current Co", ["3", "2021"], ["", ""]) + wexp(2, "Dock Associate", "Prior Co", ["6", "2016"], ["12", ""]);
    if (MODE === "experience-location") h += wexp(1, "Operations Lead", "Current Co", ["3", "2021"], ["", ""], true) + wexp(2, "Dock Associate", "Prior Co", ["6", "2016"], ["12", "2020"], true);
  } else if (name === "Application Questions") {
    h += pick("q-age", "Are you at least 18 years of age?", ["Yes", "No"]);
    h += pick("q-auth", "Are you legally authorized to work in the United States?", ["Yes", "No"]);
    h += pick("q-sponsor", "Will you now or in the future require sponsorship for employment visa status?", ["Yes", "No"]);
    if (MODE === "ask") h += pick("q-licence", "Do you hold a current forklift operator certification?", ["Yes", "No"]);
    // "startdate" (6 Dec 2026, a beta tester's round: three forms refused over "What is your desired start date in your
    // new role?" in three spinbuttons, and four over "Have you ever worked for …?" whose buttons sit in a wrapper of
    // another name, so the question read "Yes No"): both, as those portals drew them.
    if (MODE === "startdate") {
      h += date("q-start", "What is your desired start date in your new role?");
      h += text("q-where", "If yes, what are some locations of interest?");
      h += '<fieldset data-automation-id="formField-q-prev" data-key="q-prev" data-required="true"><legend><label>Have you ever worked for Example Freight?<abbr title="required">*</abbr></label></legend>' +
        '<div data-automation-id="radioGroupWrapper"><div role="radiogroup" aria-required="true" data-automation-id="radioGroup">' +
        ["true", "false"].map((v, i) => '<span><input type="radio" id="pw' + i + '" name="candidateIsPreviousWorker" value="' + v + '"><label for="pw' + i + '">' + (v === "true" ? "Yes" : "No") + '</label></span>').join("") +
        '</div></div><div data-automation-id="inputAlert" class="hidden"></div></fieldset>';
    }
    h += '<div id="ref-wrap"></div>';
  } else if (name === "Voluntary Disclosures") {
    // "optional": a questionnaire that may be left empty, as a voluntary one is on many portals.
    const must = MODE !== "optional";
    h += pick("gender", "Gender", ["Male", "Female", "I do not wish to answer"], must);
    h += pick("veteranStatus", "Veteran Status", ["I identify as one or more of the classifications of protected veteran", "I am not a protected veteran", "I do not wish to self-identify"], must);
    h += pick("ethnicity", "Please select the ethnicity which most accurately describes how you identify yourself", ["Hispanic or Latino", "White", "I do not wish to answer"], must);
    if (MODE !== "pickers") h += field("agreementCheckbox", "Terms and Conditions", '<span><input type="checkbox" id="in-agreementCheckbox" data-automation-id="agreementCheckbox" aria-required="true"><label for="in-agreementCheckbox">Yes, I have read and consent to the terms and conditions</label></span>');
  } else if (name === "Self Identify") {
    h += text("name", "Name");
    h += date("dateSignedOn", "Date");
    const mustSay = MODE !== "optional";
    h += '<fieldset data-automation-id="formField-disabilityStatus" data-key="disabilityStatus" data-required="' + mustSay + '"><legend>Please check one of the boxes below:' + (mustSay ? '<abbr title="required">*</abbr>' : '') + '</legend>' +
      ["Yes, I have a disability, or have had one in the past", "No, I do not have a disability and have not had one in the past", "I do not want to answer"].map((o, i) =>
        '<span><input type="checkbox" id="dis' + i + '" data-automation-id="disabilityStatus-' + i + '"' + (mustSay ? ' aria-required="true"' : '') + '><label for="dis' + i + '">' + o + '</label></span>').join("") +
      '<div data-automation-id="inputAlert" class="hidden"></div></fieldset>';
  } else {
    h += '<div data-automation-id="reviewPage"><p>Review your application before you submit it.</p></div>';
  }
  $("#step").innerHTML = h;
  wire();
}

function closeLists() { document.querySelectorAll("[role=listbox]").forEach((l) => l.remove()); document.querySelectorAll("[aria-expanded=true]").forEach((b) => b.setAttribute("aria-expanded", "false")); }
function openList(anchor, options, choose) {
  closeLists();
  const list = document.createElement("div");
  const lid = "list-" + (++uid);
  list.id = lid; list.setAttribute("role", "listbox");
  for (const o of options) {
    const li = document.createElement("div");
    li.setAttribute("role", "option"); li.className = "opt";
    li.innerHTML = '<div data-automation-id="promptOption" data-automation-label="' + o + '">' + o + '</div>';
    li.addEventListener("click", (e) => { e.stopPropagation(); choose(o); closeLists(); });
    list.appendChild(li);
  }
  anchor.setAttribute("aria-controls", lid);
  anchor.setAttribute("aria-expanded", "true");
  anchor.insertAdjacentElement("afterend", list);
}

function wire() {
  for (const b of document.querySelectorAll("button[aria-haspopup=listbox]")) {
    const options = JSON.parse(decodeURIComponent(b.dataset.options));
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      openList(b, options, (o) => {
        b.textContent = o; b.value = o;
        b.setAttribute("aria-label", b.getAttribute("aria-label").replace(/ (Select One|[^]*?)( Required)?$/, " " + o + "$2"));
        b.removeAttribute("aria-invalid");
        // A yes to sponsorship asks for more, as Workday's questions do.
        if (b.dataset.automationId === "q-sponsor" || b.getAttribute("data-automation-id") === "q-sponsor") {
          const wrap = document.getElementById("ref-wrap");
          wrap.innerHTML = o === "Yes" ? '<div data-automation-id="formField-sponsorDetail" data-key="sponsorDetail" data-required="true"><label>If yes, which visa do you hold?<abbr>*</abbr></label><textarea data-automation-id="sponsorDetail" aria-required="true"></textarea></div>' : "";
        }
      });
    });
  }
  for (const box of document.querySelectorAll("[data-automation-id=searchBox]")) {
    const options = JSON.parse(decodeURIComponent(box.dataset.options));
    const show = () => openList(box, options.filter((o) => !box.value || o.toLowerCase().includes(box.value.toLowerCase())), (o) => {
      const chosen = box.parentElement.querySelector(".chosen");
      chosen.innerHTML = '<div data-automation-id="selectedItem" role="button">' + o + ' <span data-automation-id="DELETE_charm">x</span></div><span>1 item selected, ' + o + '</span>';
      box.value = "";
      box.removeAttribute("aria-invalid");
    });
    box.addEventListener("click", (e) => { e.stopPropagation(); show(); });
    box.addEventListener("input", show);
    box.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); const first = document.querySelector("[role=listbox] [role=option]"); if (first) first.click(); } });
  }
  // "I currently work here" takes the To date away, as Workday's does.
  for (const c of document.querySelectorAll("[data-automation-id=currentlyWorkHere]")) {
    c.addEventListener("change", () => {
      const wrap = document.getElementById("to-" + c.dataset.block);
      const f = wrap.querySelector("[data-key]");
      f.dataset.required = c.checked ? "false" : "true";
      wrap.style.display = c.checked ? "none" : "";
    });
  }
  const file = document.getElementById("in-resume");
  if (file) file.addEventListener("change", () => { got.resume = file.files[0]?.name ?? null; document.querySelector("[data-automation-id=file-upload-successful]").classList.remove("hidden"); });
  // Self-identification: one box of the three.
  for (const c of document.querySelectorAll("[data-automation-id^=disabilityStatus-]")) {
    c.addEventListener("change", () => { if (c.checked) for (const o of document.querySelectorAll("[data-automation-id^=disabilityStatus-]")) if (o !== c) o.checked = false; });
  }
}
document.addEventListener("click", () => closeLists());

function value(f) {
  const key = f.dataset.key;
  if (key === "resume") return got.resume || "";
  const radio = f.querySelectorAll("input[type=radio]");
  if (radio.length) return Array.from(radio).find((r) => r.checked)?.value ?? "";
  const boxes = f.querySelectorAll("input[type=checkbox]");
  if (boxes.length) return Array.from(boxes).filter((b) => b.checked).map((b) => b.nextElementSibling?.textContent ?? "on").join("|");
  const btn = f.querySelector("button[aria-haspopup=listbox]");
  if (btn) return btn.value || "";
  if (f.querySelector("[data-automation-id=multiselectInputContainer]")) return f.querySelector("[data-automation-id=selectedItem]")?.firstChild?.textContent?.trim() ?? "";
  const parts = f.querySelectorAll("[data-automation-id^=dateSection]");
  if (parts.length) return Array.from(parts).map((p) => p.value).every(Boolean) ? Array.from(parts).map((p) => p.value).join("/") : "";
  const t = f.querySelector("input, textarea");
  return t ? t.value.trim() : "";
}

function labelOf(f) { return (f.querySelector("label, legend")?.textContent ?? f.dataset.key).replace(/\\*/g, "").trim(); }

document.getElementById("next").addEventListener("click", () => {
  const fields = Array.from(document.querySelectorAll("[data-required=true]"));
  const empty = fields.filter((f) => !value(f));
  // What every field of the screen holds, the ones that may be left empty too.
  for (const f of document.querySelectorAll("[data-key]")) got[f.dataset.key] = value(f);
  // Workday's own check of a role's dates: To after From.
  const late = [];
  for (const n of [1, 2]) {
    const from = document.querySelector('[data-key="wx' + n + 'from"]'), to = document.querySelector('[data-key="wx' + n + 'to"]');
    if (!from || !to || to.dataset.required !== "true") continue;
    const [fm, fy] = value(from).split("/").map(Number), [tm, ty] = value(to).split("/").map(Number);
    if (fy && ty && (ty * 12 + tm) < (fy * 12 + fm)) late.push(to);
  }
  if (late.length && !empty.length) {
    const banner = document.getElementById("errors");
    banner.innerHTML = '<button type="button" data-automation-id="errorHeading">Errors Found</button>' + late.map(() => '<div data-automation-id="errorMessage" role="button">Error-To Must end after start date</div>').join("");
    banner.classList.remove("hidden");
    fetch("/wd/refused", { method: "POST", body: JSON.stringify({ step: STEPS[at], empty: ["To (before From)"] }) }).catch(() => {});
    return;
  }
  if (empty.length) {
    // Refused as Workday refuses: the screen stays; each field is named "Error-<label>".
    const banner = document.getElementById("errors");
    banner.innerHTML = '<button type="button" data-automation-id="errorHeading">Errors Found</button>' +
      empty.map((f) => '<div data-automation-id="errorMessage" role="button">Error-' + labelOf(f) + '</div>').join("");
    banner.classList.remove("hidden");
    for (const f of empty) {
      const a = f.querySelector("[data-automation-id=inputAlert]"); if (a) { a.textContent = "The field " + labelOf(f) + " is required and must have a value."; a.classList.remove("hidden"); }
      const c = f.querySelector("input, button[aria-haspopup], textarea"); if (c) c.setAttribute("aria-invalid", "true");
    }
    fetch("/wd/refused", { method: "POST", body: JSON.stringify({ step: STEPS[at], empty: empty.map(labelOf), ...(MODE === "experience-location" ? { loc: [got.wx1loc, got.wx2loc] } : {}) }) }).catch(() => {});
    return;
  }
  if (at === STEPS.length - 1) {
    fetch("/wd/got", { method: "POST", body: JSON.stringify(got) }).catch(() => {});
    setTimeout(() => {
      document.body.innerHTML = '<div data-automation-id="applyFlowPage"><h2>Application Submitted</h2><p>Thanks for applying. You can track your application on your candidate home.</p></div>';
    }, 1200);
    return;
  }
  // The next screen is drawn a moment after the press, as Workday's are.
  document.getElementById("step").innerHTML = '<div data-automation-id="loadingSpinner" aria-busy="true">Loading</div>';
  setTimeout(() => { at++; screen(); }, 900);
});
document.getElementById("back").addEventListener("click", () => { if (at > 0) { at--; screen(); } });
screen();
// asr/exe: what the work-experience Location boxes hold whenever one changes (made-up data only), for the cases that stop.
if (MODE === "experience-location") document.addEventListener("input", (e) => {
  if (!/--location$/.test(e.target?.id ?? "")) return;
  const v = (n) => document.getElementById("workExperience-" + (40 + n) + "--location")?.value ?? "";
  fetch("/wd/loc", { method: "POST", body: JSON.stringify([v(1), v(2)]) }).catch(() => {});
}, true);
// closure REL: "late" is Workday's Apply Manually step as production met it (46763564700): one heading and nothing
// else, the document complete. Its first load never draws the step (a script that failed to start); loaded again,
// it draws it. Filed on fin/int as "No submit button found after filling 0 fields ... no buttons; 0 box(es)".
if (MODE === "late" || MODE === "latechrome") {
  let seen = false;
  try { seen = sessionStorage.getItem("wd-late-seen") === "1"; sessionStorage.setItem("wd-late-seen", "1"); } catch { seen = false; }
  if (seen) { document.getElementById("late-heading")?.remove(); document.querySelector('[data-automation-id="applyFlowPage"]').style.display = ""; }
}
</script></body></html>`;
}
