// Mock employers for the end-to-end test: every posting is a page on this
// local server, never a real employer. Kinds, by the posting's address:
//   /apply/<n>          an ordinary application form, confirmed on submit
//   /apply/<n>?captcha  the same form behind a visible human check
//   /apply/<n>?broken   a page with no way to submit
// Every submission is kept (posting, applicant's email, answers) so the test
// can check who applied where, that nobody's details reached another's
// application, and that nothing went twice.
import http from "node:http";

const PORT = Number(process.env.PORTAL_PORT || 4010);
const submissions = [];
const refused = [];

const form = (n, extra = "") => `<!doctype html><html><head><title>Store Associate ${n}</title></head><body>
<h1>Store Associate</h1><p>Synthetic Employer ${n} is hiring a Store Associate in Remote. Retail experience preferred.</p>
${extra}
<form id="application-form" method="post" action="/submit/${n}${extra ? "?captcha" : ""}" enctype="multipart/form-data">
  <p><label for="first_name">First Name *</label><input id="first_name" name="first_name" required></p>
  <p><label for="last_name">Last Name *</label><input id="last_name" name="last_name" required></p>
  <p><label for="email">Email *</label><input id="email" name="email" type="email" required></p>
  <p><label for="phone">Phone *</label><input id="phone" name="phone" type="tel" required></p>
  <p><label for="resume">Resume/CV *</label><input id="resume" name="resume" type="file" required></p>
  <p><label for="authorized">Are you legally authorized to work in the United States? *</label>
     <select id="authorized" name="authorized" required><option value="">Select...</option><option>Yes</option><option>No</option></select></p>
  <p><input type="checkbox" id="consent" name="consent" required> <label for="consent">I agree to the privacy notice *</label></p>
  <p><button type="submit">Submit application</button></p>
</form></body></html>`;

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
    const m = url.pathname.match(/^\/(apply|submit)\/(\d+)$/);
    if (url.pathname === "/_stats") return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(submissions));
    if (url.pathname === "/_refused") return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(refused));
    if (!m) return res.writeHead(404).end("not found");
    const n = m[2];
    if (m[1] === "apply") {
      if (url.searchParams.has("broken")) return res.writeHead(200, { "content-type": "text/html" }).end(`<!doctype html><html><body><h1>Store Associate</h1><p>Applications are handled elsewhere.</p></body></html>`);
      const extra = url.searchParams.has("captcha") ? `<div class="g-recaptcha" data-sitekey="test"></div><iframe title="reCAPTCHA" src="about:blank" style="width:300px;height:80px"></iframe>` : "";
      return res.writeHead(200, { "content-type": "text/html" }).end(form(n, extra));
    }
    const chunks = [];
    // A browser stopped mid-send (the interrupted-round test) is not an
    // application: nothing recorded, and the server carries on.
    try {
      for await (const c of req) chunks.push(c);
    } catch {
      return;
    }
    // Behind a human check, as a real one does: no answer to it, no
    // application. The page comes back asking, and nothing is recorded.
    if (url.searchParams.has("captcha")) {
      refused.push(n);
      return res.writeHead(200, { "content-type": "text/html" }).end(form(n, `<p class="error">Please verify that you are not a robot.</p><div class="g-recaptcha" data-sitekey="test"></div><iframe title="reCAPTCHA" src="about:blank" style="width:300px;height:80px"></iframe>`));
    }
    const raw = Buffer.concat(chunks).toString("latin1");
    const field = (name) => (raw.match(new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)`)) ?? [])[1] ?? null;
    submissions.push({ posting: n, email: field("email"), first: field("first_name"), authorized: field("authorized"), resume: /filename="[^"]+"/.test(raw), at: Date.now() });
    res.writeHead(200, { "content-type": "text/html" }).end(`<!doctype html><html><body><h1>Thank you for applying!</h1><p>We have received your application for Store Associate. Our team will review it and be in touch.</p></body></html>`);
  })
  .on("clientError", (_e, socket) => socket.destroy())
  .listen(PORT, () => console.log(`portal on ${PORT}`));
