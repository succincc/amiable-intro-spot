// A Pinpoint application, as production met it on 1 Dec 2026 (apply run
// 46729012098, the "other" lane, workers 19 and 23), for selftest.mjs.
// Made-up employer and person; nothing leaves the machine.
//
// The shape modelled, from that run's log (counts and control shapes only):
// boxes named application_form[application][…]; four pick-one boxes — the
// country, and under "Diversity and inclusion" gender, ethnicity and veteran
// status — each a react-select drawn over a hidden <select> ("skipped as
// invisible: SELECT … parent DIV"). The drawn list carries no roles: an open
// one read `"listboxes":0 … "options":0 … "expanded":"true",
// "controls":"react-select-5-listbox"`, a closed one `"expanded":"false",
// "controls":null`. The widget behaves as react-select 5 does: a press on
// its frame opens it, a press on an open frame anywhere but the box itself
// closes it, Down opens it, typing narrows it ("No options" when nothing
// matches), a pressed line is chosen, the list closes and the hidden list
// takes the value. The form refuses to send with a required list empty.
//
// `mode`: "pass" — every list as above; "gender" has the same lists (the
// case's profile carries the person's own answer for one of them).

export const SEEN = { got: null, submits: 0 };
export const resetSeen = () => { SEEN.got = null; SEEN.submits = 0; };
export const PINPOINT_PATH = "/pinpoint";

const LISTS = [
  { n: 2, id: "application_form[application][country]", label: "Country", required: true, section: 0, options: ["Afghanistan", "Canada", "United Kingdom", "United States", "United States Minor Outlying Islands", "Uruguay"] },
  { n: 3, id: "application_form_equality_monitoring_Gender", label: "Gender", section: 1, options: ["Female", "Male", "Non-binary", "Other", "Prefer not to say"] },
  { n: 4, id: "application_form_equality_monitoring_Ethnicity", label: "Ethnicity", section: 1, options: ["American Indian or Alaska Native", "Asian", "Black or African American", "Hispanic or Latino", "Native Hawaiian or Other Pacific Islander", "White", "Two or more races", "Prefer not to say"] },
  { n: 5, id: "application_form_equality_monitoring_Veteran Status", label: "Veteran Status", section: 1, options: ["I am a protected veteran", "I am a veteran, but not a protected one", "I am not a veteran", "I don't wish to answer"] },
];

const widget = (l) => `<div class="field"><label for="${l.id}-input">${l.label}${l.required ? " *" : ""}</label>
  <div class="css-b62m3t-container" data-rs="${l.n}">
    <div class="css-13cymwt-control">
      <div class="css-hlgwow"><div class="css-1jqq78o-placeholder">Select...</div>
        <div class="css-19bb58m"><input id="${l.id}-input" name="${l.id}" type="text" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-haspopup="true" autocomplete="off" autocapitalize="none" spellcheck="false" tabindex="0" value="" style="width:2px;border:0;outline:0;padding:0;min-width:2px"></div>
      </div>
      <div class="css-1wy0on6"><span class="css-1u9des2-indicatorSeparator"></span><div class="css-1xc3v61-indicatorContainer" aria-hidden="true">v</div></div>
    </div>
  </div>
  <select id="${l.id}" name="${l.id}_native" style="display:none"${l.required ? " required" : ""}><option value=""></option>${l.options.map((o, i) => `<option value="v${i}">${o}</option>`).join("")}</select>
</div>`;

const FORM = (consent = null) => `<!doctype html><html><head><meta charset="utf-8"><title>Claims Team Lead - Fixture Mutual</title>
<style>.field{margin:10px 0}.css-13cymwt-control{display:flex;border:1px solid #888;width:320px;min-height:34px;align-items:center}.css-hlgwow{flex:1;display:grid;padding:2px 8px}.css-1jqq78o-placeholder,.css-1dimb5e-singleValue{grid-area:1/1/2/3}.css-19bb58m{grid-area:1/1/2/3}.css-1nmdiq5-menu{border:1px solid #888;width:320px;background:#fff}.css-10wo9uf-option{padding:6px 8px;cursor:default}</style></head><body>
<h1>Claims Team Lead</h1>
<form id="f" novalidate>
  <div class="field"><label for="application_form[application][first_name]">First name *</label><input id="application_form[application][first_name]" name="application_form[application][first_name]" required></div>
  <div class="field"><label for="application_form[application][last_name]">Last name *</label><input id="application_form[application][last_name]" name="application_form[application][last_name]" required></div>
  <div class="field"><label for="application_form[application][email]">Email address *</label><input type="email" id="application_form[application][email]" name="application_form[application][email]" required></div>
  <div class="field"><label for="application_form[application][phone]">Phone *</label><input type="tel" id="application_form[application][phone]" name="application_form[application][phone]" required></div>
  ${widget(LISTS[0])}
  <div class="field"><label for="application_form[application][address_line_1]">Address line 1</label><input id="application_form[application][address_line_1]" name="application_form[application][address_line_1]"></div>
  <div class="field"><label for="application_form[application][town]">Town</label><input id="application_form[application][town]" name="application_form[application][town]"></div>
  <div class="field"><label for="application_form[application][postcode]">Postcode</label><input id="application_form[application][postcode]" name="application_form[application][postcode]"></div>
  <div class="field"><label for="application_form[application][cv]">CV / Resume *</label><input type="file" id="application_form[application][cv]" name="application_form[application][cv]" required></div>
  <fieldset><legend>US; Are you legally authorized to work in the United States? *</legend>
    <label><input type="radio" name="application_form[application][answers_1]" value="Yes"> Yes</label>
    <label><input type="radio" name="application_form[application][answers_1]" value="No"> No</label>
  </fieldset>
  <fieldset><legend>Diversity and inclusion</legend><p>In an effort to build a fair process we ask the following. Answering is voluntary.</p>
    ${LISTS.slice(1).map(widget).join("\n")}
  </fieldset>
  ${consent ? `<div class="field"><input type="checkbox" id="application[process_information]" name="application[process_information]" required> ${consent} *</div>` : ""}
  <p id="err" role="alert" style="display:none"></p>
  <p><button type="submit" name="application[process_information]">Submit application</button></p>
</form>
<script>
(() => {
  const LISTS = ${JSON.stringify(LISTS)};
  for (const l of LISTS) {
    const root = document.querySelector('[data-rs="' + l.n + '"]');
    const control = root.querySelector(".css-13cymwt-control");
    const input = root.querySelector("input");
    const native = document.getElementById(l.id);
    const st = { open: false, focused: false, typed: "", at: 0, value: null };
    const lines = () => l.options.map((o, i) => ({ o, i })).filter((x) => x.o.toLowerCase().includes(st.typed.toLowerCase()));
    const draw = () => {
      root.querySelector(".css-1nmdiq5-menu")?.remove();
      input.setAttribute("aria-expanded", String(st.open));
      if (st.open) input.setAttribute("aria-controls", "react-select-" + l.n + "-listbox"); else input.removeAttribute("aria-controls");
      const ph = root.querySelector(".css-1jqq78o-placeholder, .css-1dimb5e-singleValue");
      ph.className = st.value === null ? "css-1jqq78o-placeholder" : "css-1dimb5e-singleValue";
      ph.textContent = st.typed ? "" : st.value === null ? "Select..." : l.options[st.value];
      if (!st.open) return;
      const menu = document.createElement("div");
      menu.className = "css-1nmdiq5-menu";
      menu.addEventListener("mousedown", (e) => e.preventDefault());
      const list = document.createElement("div");
      list.className = "css-qr46ko";
      const shown = lines();
      if (!shown.length) { const no = document.createElement("div"); no.className = "css-1wlit7h-NoOptionsMessage"; no.textContent = "No options"; list.appendChild(no); }
      shown.forEach((x, k) => {
        const d = document.createElement("div");
        d.className = "css-10wo9uf-option";
        d.id = "react-select-" + l.n + "-option-" + x.i;
        d.tabIndex = -1;
        d.textContent = x.o;
        if (k === st.at) d.style.background = "#def";
        d.addEventListener("click", () => choose(x.i));
        list.appendChild(d);
      });
      menu.appendChild(list);
      root.appendChild(menu);
    };
    const choose = (i) => { st.value = i; native.value = "v" + i; st.typed = ""; input.value = ""; st.open = false; draw(); };
    control.addEventListener("mousedown", (e) => {
      if (!st.focused) { st.open = true; input.focus(); }
      else if (!st.open) st.open = true;
      else if (e.target.tagName !== "INPUT") st.open = false;
      if (e.target.tagName !== "INPUT") e.preventDefault();
      draw();
    });
    input.addEventListener("focus", () => { st.focused = true; });
    input.addEventListener("blur", () => { st.focused = false; st.open = false; st.typed = ""; input.value = ""; draw(); });
    input.addEventListener("input", () => { st.typed = input.value; st.open = true; st.at = 0; draw(); });
    input.addEventListener("keydown", (e) => {
      const shown = lines();
      if (e.key === "ArrowDown") { if (!st.open) { st.open = true; st.at = 0; } else st.at = Math.min(st.at + 1, shown.length - 1); e.preventDefault(); draw(); }
      else if (e.key === "ArrowUp") { if (st.open) st.at = Math.max(st.at - 1, 0); e.preventDefault(); draw(); }
      else if (e.key === "Enter" || e.key === "Tab") { if (st.open && shown[st.at]) { if (e.key === "Enter") e.preventDefault(); choose(shown[st.at].i); } else if (e.key === "Enter") e.preventDefault(); }
      else if (e.key === "Escape") { st.open = false; st.typed = ""; input.value = ""; draw(); }
      else if (e.key === " ") { if (st.typed) return; if (!st.open) { st.open = true; e.preventDefault(); draw(); return; } if (shown[st.at]) { e.preventDefault(); choose(shown[st.at].i); } }
    });
  }
  document.getElementById("f").addEventListener("submit", (e) => {
    e.preventDefault();
    const val = (id) => document.getElementById(id)?.value ?? "";
    const text = (id) => { const s = document.getElementById(id); return s.selectedIndex > 0 ? s.options[s.selectedIndex].text : ""; };
    const got = {
      first: val("application_form[application][first_name]"), last: val("application_form[application][last_name]"),
      email: val("application_form[application][email]"), phone: val("application_form[application][phone]"),
      resume: (document.getElementById("application_form[application][cv]").files[0] || {}).name || "",
      authorized: (document.querySelector('input[name="application_form[application][answers_1]"]:checked') || {}).value || "",
      country: text(LISTS[0].id), gender: text(LISTS[1].id), ethnicity: text(LISTS[2].id), veteran: text(LISTS[3].id),
      consent: document.getElementById("application[process_information]")?.checked ?? null,
    };
    const missing = [];
    if (!got.first || !got.last || !got.email || !got.phone) missing.push("your details");
    if (!got.resume) missing.push("CV / Resume");
    if (!got.authorized) missing.push("Are you legally authorized");
    if (!got.country) missing.push("Country");
    if (got.consent === false) missing.push("application[process_information]");
    if (missing.length) { const er = document.getElementById("err"); er.textContent = "Please complete the required fields: " + missing.join("; "); er.style.display = "block"; return; }
    fetch("${PINPOINT_PATH}/got", { method: "POST", body: JSON.stringify(got) }).catch(() => {});
    setTimeout(() => { document.body.innerHTML = "<h2>Application submitted</h2><p>Thank you. Your application was successfully submitted.</p>"; }, 800);
  });
})();
</script>
</body></html>`;

export const CONSENT_ROUTINE = "I agree to Fixture Mutual processing my information for the purposes of this application, as set out in its privacy notice.";
export const CONSENT_MARKETING = "I agree to receive marketing text messages (SMS) and newsletters from Fixture Mutual.";

/** Serves the fixture's pages; true when the request was its own. */
export function servePinpoint(url, req, res) {
  if (!url.pathname.startsWith(PINPOINT_PATH)) return false;
  if (url.pathname === `${PINPOINT_PATH}/got`) {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      try { SEEN.got = JSON.parse(body); } catch { SEEN.got = {}; }
      SEEN.submits++;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end("{}");
    });
    return true;
  }
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  // fin/run: Pinpoint's "application[process_information]" box, by its words: /job5 a routine privacy acknowledgment
  // (within applying, owner rule 7); /job6 the same box asking for marketing texts (never ticked for the person).
  res.end(FORM(url.pathname.endsWith("/job5") ? CONSENT_ROUTINE : url.pathname.endsWith("/job6") ? CONSENT_MARKETING : null));
  return true;
}
