// The ordinary application form of the end-to-end test, as production forms are (pre-flight P1-B): two pages,
// the profile's required fields, one job of work history, education, a react-select and a native dropdown, and
// the questions every Workday and Greenhouse form of round 46763564700 asked at least one of: sponsorship, work
// authorization, prior employment at this employer, age, relatives there, relocation; one conditional question
// (shown, and required, only after a Yes to sponsorship) and one compound question (two facts in one).
//
// Shared by the mock employers (portal.mjs) and the applier's fixture applications (selftest.mjs), so the form
// certified end to end is the form worked on locally. Pure: the page's own script is the only code that runs.

/**
 * The employer of posting `n` on the realistic form. Not "Synthetic Employer": every seeded person is named
 * "Person N Synthetic", and an employer whose name shares a word with the resume is rightly left to the person
 * (answerpath.mjs deducePrior: it may name them), which parked every confirmed person on prior employment (e2e 46946432847).
 */
export const realCompany = (n) => `Northfield Supply ${n}`;

/** The questions, by the name each is recorded under. `company` is the posting's employer. */
export const QUESTIONS = (company) => ({
  authorized: "Are you legally authorized to work in the United States?",
  sponsor: "Will you now or in the future require sponsorship for employment visa status?",
  prior: `Have you previously been employed or contracted by ${company}, or any of its affiliates?`,
  age: "Are you at least 18 years of age?",
  relatives: `Do you have any relatives currently employed by ${company}?`,
  relocate: "Are you willing to relocate for this position?",
  both: "Are you at least 18 years of age and legally authorized to work in the United States?",
  visa_status: "If you will require sponsorship, what is your current visa status?",
});

/** Every field a submission carries, as the employer's record keeps them. */
export const REAL_FIELDS = ["first_name", "middle_name", "last_name", "email", "phone", "street", "city", "state", "postal_code", "country",
  "employer", "job_title", "start_month", "start_year", "current_job", "school", "degree", "graduation_year",
  "authorized", "sponsor", "visa_status", "prior", "age", "relatives", "relocate", "both", "consent"];
/** The ones the form refuses to go on without (visa_status only after a Yes to sponsorship). */
export const REAL_REQUIRED = ["first_name", "last_name", "email", "phone", "street", "city", "state", "postal_code", "country", "employer", "job_title", "school", "degree",
  "authorized", "sponsor", "prior", "age", "relatives", "relocate", "both", "consent"];

const STATES = ["Alabama", "Alaska", "Arizona", "Arkansas", "California", "Colorado", "Connecticut", "Delaware", "District of Columbia", "Florida", "Georgia", "Hawaii", "Idaho", "Illinois", "Indiana", "Iowa", "Kansas", "Kentucky", "Louisiana", "Maine", "Maryland", "Massachusetts", "Michigan", "Minnesota", "Mississippi", "Missouri", "Montana", "Nebraska", "Nevada", "New Hampshire", "New Jersey", "New Mexico", "New York", "North Carolina", "North Dakota", "Ohio", "Oklahoma", "Oregon", "Pennsylvania", "Rhode Island", "South Carolina", "South Dakota", "Tennessee", "Texas", "Utah", "Vermont", "Virginia", "Washington", "West Virginia", "Wisconsin", "Wyoming"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DEGREES = ["High School Diploma or GED", "Associate's Degree", "Bachelor's Degree", "Master's Degree", "Doctorate"];
const COUNTRIES = ["Canada", "Mexico", "United Kingdom", "United States", "United States Minor Outlying Islands"];
const yesNo = (id, label) => `  <p class="field"><label for="${id}">${label} *</label>
     <select id="${id}" name="${id}" required><option value="">Select...</option><option>Yes</option><option>No</option></select></p>`;

/**
 * The form's page. `action` is where the browser posts it (multipart, as an employer's form does); `hold` > 0
 * keeps Submit disabled that many ms after the page opens; `banner` is drawn above the form (an error, a check).
 */
export function realForm({ n = "", role = "Store Associate", company = realCompany(n), action = `/submit/${n}`, hold = 0, banner = "", about = "Retail experience preferred." } = {}) {
  const Q = QUESTIONS(company);
  return `<!doctype html><html><head><meta charset="utf-8"><title>${role} ${n}</title></head><body>
<h1>${role}</h1><p>${company} is hiring a ${role} in Remote. ${about}</p>
${banner}
<form id="application-form" method="post" action="${action}" enctype="multipart/form-data" novalidate>
<fieldset id="step-1"><legend>Step 1 of 2: My information</legend>
  <p class="field"><label for="first_name">First Name *</label><input id="first_name" name="first_name" required></p>
  <p class="field"><label for="middle_name">Middle Name</label><input id="middle_name" name="middle_name"></p>
  <p class="field"><label for="last_name">Last Name *</label><input id="last_name" name="last_name" required></p>
  <p class="field"><label for="email">Email *</label><input id="email" name="email" type="email" required></p>
  <p class="field"><label for="phone">Phone *</label><input id="phone" name="phone" type="tel" required></p>
  <p class="field"><label for="street">Street Address *</label><input id="street" name="street" required></p>
  <p class="field"><label for="city">City *</label><input id="city" name="city" required></p>
  <p class="field"><label for="state">State *</label>
     <select id="state" name="state" required><option value="">Select...</option>${STATES.map((s) => `<option>${s}</option>`).join("")}</select></p>
  <p class="field"><label for="postal_code">ZIP / Postal Code *</label><input id="postal_code" name="postal_code" required></p>
  <div class="field select"><div class="select__container">
    <label id="country-label" for="country" class="label select__label">Country *</label>
    <div class="select-shell"><div class="select__control"><div class="select__value-container"><div class="select__placeholder" id="country-shown">Select...</div>
      <div class="select__input-container"><input class="select__input" id="country" role="combobox" type="text" autocomplete="off" aria-expanded="false" aria-haspopup="true" aria-labelledby="country-label" aria-required="true" value=""></div></div></div>
    <div class="select__menu" id="country-menu" role="listbox" style="display:none"></div></div>
    <input type="hidden" name="country" id="country_value" value="">
  </div></div>
  <p class="field"><label for="resume">Resume/CV *</label><input id="resume" name="resume" type="file" required></p>
  <h2>Work experience</h2>
  <p class="field"><label for="employer">Most recent employer *</label><input id="employer" name="employer" required></p>
  <p class="field"><label for="job_title">Job title *</label><input id="job_title" name="job_title" required></p>
  <p class="field"><label for="start_month">Start month</label>
     <select id="start_month" name="start_month"><option value="">Select...</option>${MONTHS.map((s) => `<option>${s}</option>`).join("")}</select></p>
  <p class="field"><label for="start_year">Start year</label><input id="start_year" name="start_year" inputmode="numeric" maxlength="4"></p>
  <p class="field"><input type="checkbox" id="current_job" name="current_job" value="yes"> <label for="current_job">I currently work here</label></p>
  <h2>Education</h2>
  <p class="field"><label for="school">School or university *</label><input id="school" name="school" required></p>
  <p class="field"><label for="degree">Degree *</label>
     <select id="degree" name="degree" required><option value="">Select...</option>${DEGREES.map((s) => `<option>${s}</option>`).join("")}</select></p>
  <p class="field"><label for="graduation_year">Graduation year</label><input id="graduation_year" name="graduation_year" inputmode="numeric" maxlength="4"></p>
  <p id="errors-1" class="error" role="alert" style="display:none"></p>
  <p><button type="button" id="next">Next</button></p>
</fieldset>
<fieldset id="step-2" style="display:none"><legend>Step 2 of 2: Application questions</legend>
${yesNo("authorized", Q.authorized)}
${yesNo("sponsor", Q.sponsor)}
  <p class="field" id="visa-row" style="display:none"><label for="visa_status">${Q.visa_status} *</label><input id="visa_status" name="visa_status"></p>
${yesNo("prior", Q.prior)}
  <fieldset class="field" id="age-group"><legend>${Q.age} *</legend>
    <label><input type="radio" name="age" value="Yes" required> Yes</label> <label><input type="radio" name="age" value="No" required> No</label></fieldset>
${yesNo("relatives", Q.relatives)}
${yesNo("relocate", Q.relocate)}
${yesNo("both", Q.both)}
  <p class="field"><input type="checkbox" id="consent" name="consent" required> <label for="consent">I agree to the privacy notice *</label></p>
  <p id="errors-2" class="error" role="alert" style="display:none"></p>
  <p><button type="submit" id="submit"${hold > 0 ? " disabled" : ""}>Submit application</button></p>
</fieldset>
</form>
<script>
(() => {
  const $ = (id) => document.getElementById(id);
  const COUNTRIES = ${JSON.stringify(COUNTRIES)};
  const box = $("country"), menu = $("country-menu"), shown = $("country-shown");
  const pick = (c) => { $("country_value").value = c; shown.className = "select__single-value"; shown.textContent = c; box.value = ""; menu.style.display = "none"; box.setAttribute("aria-expanded", "false"); };
  const draw = () => {
    const q = box.value.trim().toLowerCase();
    menu.innerHTML = COUNTRIES.filter((c) => !q || c.toLowerCase().includes(q)).map((c) => '<div role="option" class="select__option">' + c + "</div>").join("");
    menu.style.display = "block"; box.setAttribute("aria-expanded", "true");
    for (const o of menu.querySelectorAll("[role=option]")) o.addEventListener("mousedown", (e) => { e.preventDefault(); pick(o.textContent); });
  };
  box.addEventListener("input", draw);
  box.addEventListener("focus", draw);
  box.addEventListener("blur", () => setTimeout(() => { menu.style.display = "none"; box.setAttribute("aria-expanded", "false"); }, 150));
  box.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); const o = menu.querySelector("[role=option]"); if (o && box.value.trim()) pick(o.textContent); } });
  // The conditional question: drawn, and required, only after a Yes to sponsorship.
  $("sponsor").addEventListener("change", () => { const on = $("sponsor").value === "Yes"; $("visa-row").style.display = on ? "" : "none"; $("visa_status").required = on; });
  const empty = (step) => {
    const out = [];
    for (const el of $(step).querySelectorAll("[required]")) {
      if (el.type === "radio") { if (!document.querySelector('input[name="' + el.name + '"]:checked') && !out.includes(el.name)) out.push(el.name); }
      else if (el.type === "checkbox") { if (!el.checked) out.push(el.name); }
      else if (!String(el.value).trim()) out.push(el.name);
    }
    if (step === "step-1" && !$("country_value").value) out.push("country");
    return out;
  };
  const say = (id, list) => { $(id).style.display = list.length ? "" : "none"; $(id).textContent = list.length ? "Please complete the required fields: " + list.join(", ") : ""; };
  $("next").addEventListener("click", () => {
    const miss = empty("step-1");
    say("errors-1", miss);
    if (miss.length) return;
    $("step-1").style.display = "none"; $("step-2").style.display = "";
  });
  $("application-form").addEventListener("submit", (e) => {
    const miss = [...empty("step-1"), ...empty("step-2")];
    say("errors-2", miss);
    if (miss.length) e.preventDefault();
  });
  ${hold > 0 ? `setTimeout(() => { $("submit").disabled = false; }, ${Number(hold)});` : ""}
})();
</script></body></html>`;
}

/** A multipart body's fields, as the employer's record keeps a submission. `raw` is the body read as latin1. */
export function readSubmission(raw) {
  const field = (name) => (raw.match(new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)`)) ?? [])[1] ?? null;
  const got = Object.fromEntries(REAL_FIELDS.map((f) => [f, field(f)]));
  const missing = REAL_REQUIRED.filter((f) => !String(got[f] ?? "").trim());
  if (got.sponsor === "Yes" && !String(got.visa_status ?? "").trim()) missing.push("visa_status");
  return { ...got, missing };
}
