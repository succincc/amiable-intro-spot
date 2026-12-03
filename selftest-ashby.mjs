// An Ashby application, as jobs.ashbyhq.com draws one, for selftest.mjs.
//
// The shape of the six real forms of 30 Nov (apply.yml run 46350529657,
// job "ashby"): an "Autofill from resume" drop zone with a file box of its
// own above the form, then Name (_systemfield_name), Email
// (_systemfield_email), a LinkedIn box named by a question id, the resume
// (_systemfield_resume), Ashby's own hidden tick box and reCAPTCHA's answer
// field (g-recaptcha-response-100000), and "Submit Application". Its check
// is reCAPTCHA's invisible kind: the badge's anchor frame, and the picture
// challenge's frame loaded with the page and parked unseen above it
// (visibility hidden, top -10000px, opacity 0). On Submit the page asks the
// check for its token, and sends nothing until it has one. For this
// visitor the check answered each of the six with its picture challenge.
//
// `mode`:
//   "check"     — Submit brings up the picture challenge; nothing is sent.
//   "sentcheck" — the application is sent first, and the challenge then
//                 comes up (a portal that judges after taking it): what
//                 went must never be called not sent.
//   "pass"      — the check lets the visit through: sent, and Ashby's
//                 confirmation is drawn in place of the form.
//   "done"      — as "pass", the confirmation box in words of the
//                 employer's own that say nothing of thanks or receipt.
//   "questions" — as "pass", with a required Yes/No question drawn as
//                 Ashby draws them: two plain buttons and a hidden tick box
//                 (29 Nov: "Missing entry for required field: Do you have
//                 experience …").
//   "clean"     — asr/un: as "pass", with no reCAPTCHA of any kind on the
//                 page (no badge, no challenge frame, no answer field): an
//                 employer's form with no check (HANDOFF_MODE=employer).
//   "docx"      — as "pass", the resume box taking Word files only
//                 (accept ".doc,.docx"): the resume goes as a .docx.
//
// Made-up employer and person. Nothing leaves the machine.

export const ASHBY_PATH = "/ashby/fixture-co/3f9c2a10-7b1e-4c55-9d0e-ashbyfixture";

export function ashbyPage(mode = "check") {
  return `<!doctype html><html><head><title>Compliance Analyst</title>
<style>
  body { font-family: sans-serif; margin: 0; }
  .ashby-job-posting-heading { padding: 16px; }
  .ashby-application-form-field-entry { margin: 12px 16px; }
  ._autofill { border: 1px dashed #999; margin: 16px; padding: 12px; }
  .grecaptcha-badge { position: fixed; bottom: 14px; right: 0; width: 256px; height: 60px; box-shadow: 0 0 5px gray; }
</style></head><body>
<div id="root">
  <div class="ashby-job-posting-heading"><h1>Compliance Analyst</h1><p>Fixture Co · Remote</p></div>
  <div role="tablist"><a role="tab" href="#overview">Overview</a> <a role="tab" aria-selected="true" href="#application">Application</a></div>
  <div class="_autofill"><p><strong>Autofill from resume</strong></p><p>Upload your resume here to autofill key application fields.</p>
    <label><input type="file" id="autofill-resume" accept=".pdf,.doc,.docx"> Upload file</label></div>
  <form class="ashby-application-form-container" id="f" novalidate>
    <div class="ashby-application-form-field-entry"><label for="_systemfield_name" class="ashby-application-form-question-title">Name<span>*</span></label>
      <input id="_systemfield_name" name="_systemfield_name" type="text" placeholder="Type here..." required></div>
    <div class="ashby-application-form-field-entry"><label for="_systemfield_email" class="ashby-application-form-question-title">Email<span>*</span></label>
      <input id="_systemfield_email" name="_systemfield_email" type="email" placeholder="hello@example.com..." required></div>
    <div class="ashby-application-form-field-entry"><label for="69b84b61-6c7b-4e2d-9a1f-0c1d2e3f4a5b" class="ashby-application-form-question-title">LinkedIn</label>
      <input id="69b84b61-6c7b-4e2d-9a1f-0c1d2e3f4a5b" name="69b84b61-6c7b-4e2d-9a1f-0c1d2e3f4a5b" type="url" placeholder="linkedin.com/in/..."></div>
${mode === "asks" ? `    <div class="ashby-application-form-field-entry"><label class="ashby-application-form-question-title">Do you have experience leading distributed compliance teams across time zones?<span>*</span></label>
      <div class="_yesno_f1"><button type="button" class="_option_f1" data-q="lead" data-v="Yes">Yes</button><button type="button" class="_option_f1" data-q="lead" data-v="No">No</button></div>
      <input type="checkbox" name="b1d2c3e4-lead" tabindex="-1" style="display:none"></div>
` : ""}${mode === "questions" ? `    <div class="ashby-application-form-field-entry"><label class="ashby-application-form-question-title">Are you legally authorized to work in the United States?<span>*</span></label>
      <div class="_yesno_f1"><button type="button" class="_option_f1" data-q="auth" data-v="Yes">Yes</button><button type="button" class="_option_f1" data-q="auth" data-v="No">No</button></div>
      <input type="checkbox" name="b1d2c3e4-auth" tabindex="-1" style="display:none"></div>
` : ""}    <div class="ashby-application-form-field-entry"><label for="_systemfield_resume" class="ashby-application-form-question-title">Resume<span>*</span></label>
      <input id="_systemfield_resume" name="_systemfield_resume" type="file" accept="${mode === "docx" ? ".doc,.docx" : ".pdf,.doc,.docx"}" required></div>
    <div style="position:absolute;left:-9999px"><input type="checkbox" tabindex="-1" aria-hidden="true"></div>
    <div id="err" role="alert" style="display:none;color:#b00;margin:12px 16px"></div>
    <div style="margin:16px"><button type="submit" class="ashby-application-form-submit-button">Submit Application</button></div>
  </form>
</div>
${mode === "clean" ? "" : `<div class="grecaptcha-badge" data-style="bottomright"><iframe title="reCAPTCHA" width="256" height="60" src="/recaptcha/api2/anchor?ar=1&k=fixture&size=invisible" frameborder="0"></iframe>
  <textarea id="g-recaptcha-response-100000" name="g-recaptcha-response" class="g-recaptcha-response" style="width:250px;height:40px;display:none"></textarea></div>
<div id="rc-holder" style="visibility:hidden;position:absolute;width:100%;top:-10000px;left:0;right:0;transition:visibility 0s linear 0.3s, opacity 0.3s linear;opacity:0">
  <div style="width:100%;height:100%;position:fixed;top:0;left:0;z-index:2000000000;background-color:#fff;opacity:0.05"></div>
  <div style="z-index:2000000000;position:relative;width:400px;height:580px;margin:0 auto"><iframe title="recaptcha challenge expires in two minutes" name="c-fixture" src="/recaptcha/api2/bframe?hl=en&k=fixture" style="width:400px;height:580px" frameborder="0"></iframe></div>
</div>
`}<script>
  const MODE = ${JSON.stringify(mode)};
  const v = (id) => document.getElementById(id).value.trim();
  const yesno = {};
  for (const b of document.querySelectorAll("button[data-q]")) b.addEventListener("click", () => {
    yesno[b.dataset.q] = b.dataset.v;
    for (const o of b.parentElement.querySelectorAll("button")) o.className = o === b ? "_option_f1 _active_f1" : "_option_f1";
    b.parentElement.parentElement.querySelector("input[type=checkbox]").checked = b.dataset.v === "Yes";
  });
  const sendIt = (got) => fetch("/ashby/got", { method: "POST", body: JSON.stringify(got) }).catch(() => {});
  const challenge = () => {
    const h = document.getElementById("rc-holder");
    h.style.transition = "visibility 0s linear 0s, opacity 0.3s linear";
    h.style.visibility = "visible"; h.style.top = "10px"; h.style.opacity = "1";
  };
  document.getElementById("f").addEventListener("submit", async (e) => {
    e.preventDefault();
    const got = { mode: MODE, name: v("_systemfield_name"), email: v("_systemfield_email"), linkedin: v("69b84b61-6c7b-4e2d-9a1f-0c1d2e3f4a5b"),
      resume: document.getElementById("_systemfield_resume").files[0]?.name ?? null, autofill: document.getElementById("autofill-resume").files[0]?.name ?? null };
    const rf = document.getElementById("_systemfield_resume").files[0];
    if (rf) { const head = new Uint8Array(await rf.slice(0, 4).arrayBuffer()); got.resumeZip = head[0] === 0x50 && head[1] === 0x4b && head[2] === 3 && head[3] === 4; got.resumeBytes = rf.size; }
    got.auth = yesno.auth ?? null;
    got.lead = yesno.lead ?? null;
    const empty = [["Name", got.name], ["Email", got.email], ["Resume", got.resume], ...(MODE === "questions" ? [["Are you legally authorized to work in the United States?", got.auth]] : []), ...(MODE === "asks" ? [["Do you have experience leading distributed compliance teams across time zones?", got.lead]] : [])].filter(([, x]) => !x).map(([k]) => k);
    if (empty.length) { const er = document.getElementById("err"); er.textContent = empty.map((k) => "Missing entry for required field: " + k).join(" | "); er.style.display = "block"; return; }
    if (MODE === "check") { challenge(); return; }
    await sendIt(got);
    if (MODE === "sentcheck") { challenge(); return; }
    setTimeout(() => {
      document.getElementById("root").innerHTML = MODE === "done"
        ? '<div class="ashby-application-form-success-container"><h2>All set</h2><p>Your details are with the hiring team.</p></div>'
        : '<div class="ashby-application-form-success-container"><h2>Thank you for applying</h2><p>Your application was successfully submitted. We will contact you if there are next steps.</p></div>';
    }, 1200);
  });
</script>
</body></html>`;
}

/** reCAPTCHA's own two frames, as plain stand-ins: the badge's anchor and the picture challenge. */
export const RECAPTCHA_ANCHOR = `<!doctype html><html><body style="margin:0"><div style="width:256px;height:60px;background:#f9f9f9">protected by reCAPTCHA</div></body></html>`;
export const RECAPTCHA_BFRAME = `<!doctype html><html><body style="margin:0"><div style="width:400px;height:580px;background:#fff"><p>Select all images with traffic lights</p><button type="button">Verify</button></div></body></html>`;
