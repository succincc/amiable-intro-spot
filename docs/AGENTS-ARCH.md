# Specialised agents on one engine (Workstream 8)

Design note. What is described as built is built and wired; what is
described as a rule for later work is marked **design**.

## The rule

An "agent" here is a role inside the one engine run, not a process, a
service or a session of its own. Every role:

- runs inside the run that already exists (`apply.yml` → `forusers.mjs` →
  `apply.mjs`, or the panel's server functions), in the same browser context
  and the same database client, under the same person's RLS;
- asks a model only through the one shared client (`answers.mjs`
  `gemini()`: Gemini on the person's or the shared free key, then Groq /
  OpenRouter free, or a local model; one allowance, one 429 pause, one
  count), each request tagged with its purpose so a round can say what the
  calls were for (`lanecount.mjs` `requestParts`: "model request for
  agent", "for pick", …);
- does the deterministic thing first, and asks the model last, for what is
  still unknown, batched per page or per screen;
- treats every employer page and every email as untrusted data
  (`untrusted.mjs`): fenced, orders to programs taken out, replies checked
  in code before use;
- leaves the decisions that send something to the gates that already exist:
  `submitgate.mjs` / `begin_submit` for a final Submit (STOP, the daily cap,
  pressed-before), `send_hold` for uncertain sends, `reply_switches` for
  replies.

No browser cloud, no second model account, no queue service. The zero-cost
rule holds because nothing here adds a paid call or a paid host; an
optional local model (`LOCAL_AI_URL`) stays optional.

## The roles, and where each already lives

| Role | Lives in | Asks the model for | Gate it cannot pass |
|---|---|---|---|
| Discovery | `feeds.mjs`, `boards.mjs`, `crawl.mjs`, `resolve.mjs`, `jobposting.mjs`, `boardpass.mjs` (routes board-found postings; opens no board page) | nothing (official feeds and the posting's own structured data) | the boards' terms: no account automation on LinkedIn/Indeed/ZipRecruiter/Glassdoor/Monster, no search-result scraping |
| Application | `apply.mjs` (general filler and adapters), **`agent.mjs`** (fall-back reader, new) | the fall-back reader: which control leads on and which contact fact belongs in a box with no readable name, one call a screen | `beforeFinalSubmit` → `begin_submit`; human checks, sign-ins, SSO never pressed |
| Candidate intelligence | `answers.mjs`, `options.mjs`, `screening.mjs`, `factgate.mjs`, `normalize.mjs`, `candidate.mjs`, `resumeread.mjs`, `tailor.mjs`, `quality.mjs` | a pick from an employer's list (batched per page: `chooseOptions`), an open answer, the latest job | the fact gate (unconfirmed defaults held), person-only topics never answered, `soundAnswer` |
| Communication | `outreach.mjs`, `conversations.mjs`, `src/lib/replykind.ts`, `gmail-bridge/` | a draft, always the person's to send where a model wrote it | `reply_switches`, `profile.autopilot`, `auto_reply` |
| Assessment | detection in `apply.mjs` and `agent.mjs` (`help_reason: assessment`) | nothing | never taken for the person without the employer's written permission for both AI help and delegated completion (recorded) |
| Recovery | `recovery.mjs`, `refixed.mjs`, `stuck.mjs`, `uncertain.mjs`, `submitgate.mjs` `leftInHand` | nothing | an uncertain send is never resent; a reset only through the portal's own mail |
| Verification | `submitgate.mjs` `settleAfterPress`, `evidence.mjs`, `samejob.mjs`, `confirm_state`, `agent.mjs` `pressOutcome` | nothing | "applied" only on the employer's confirmation or receipt |

The candidate-intelligence role is the only source of values. The
application role (engine and fall-back reader alike) asks it a question in
the employer's words and types what it answers, or leaves the box for the
person; the fall-back reader's model never supplies a value, only a fact key
from a fixed list of contact facts (`agent.mjs` `CONTACT_KEYS`), which the
stack then answers.

## The fall-back reader (built)

`agent.mjs`, wired into `apply.mjs` `applyToJobFree`, off unless
`AGENT_FALLBACK=1` (repository variable, plumbed in `apply.yml`) or the run
is a trial (`apply.yml`'s `agent_trial` input: this run only, at most five
postings, the owner's round, never a job board's posting;
`docs/AGENT-TRIAL.md`). It runs only where the engine's own filler stopped
with "Never reached an application form", "No submit button found after
filling N fields", or required boxes it could name only by machine names
(`fallbackFits`), and only after the engine's own second way in (the
Greenhouse-hosted form) where it has one; never after a press, a human
check, a sign-in, a held default, a job board.

**Its own window.** The reader does not work in the engine's browser
window. `sealedContext` opens one for the posting whose every connection
goes through a filter on the runner itself (`chainProxy`): a host off the
chain is refused at the socket, whatever asked for it: a redirect's next
address, a script, a beacon, a web socket, a pop-up, a worker. The chain is
the posting's own registrable domains and the known hiring systems; a job
board is never on it; under a shared host (a page builder's, a cloud's
storage) each site is its own party; a name that resolves to the runner or
a private network is refused. Service workers are blocked in that window,
peer connections and datagram transports taken away, and the runner's own
names go through the filter too. On top of it each request is read before
it is made (`guardContext`), refused there and counted by kind: document,
frame, form post, xhr/fetch, websocket, beacon, image, script, other. A
response from a host off the chain is counted as let through and ends the
reading (it is never expected). A request refused that was a human check's
own script (reCAPTCHA, hCaptcha, Turnstile and the like) makes the page a
stop for the person: never a check knocked out and pressed past.

Per screen: read every frame into one numbered table (inputs, the page's own
radio groups and lists, drop zones, controls with their words and links);
only what a person is shown (not text pushed off the screen, made
transparent, clipped to nothing or set in letters too small to read);
never more than 300 boxes or 1,500 controls (a page larger than that is not
an application, and the reader stops). Answer each named box from the
stack; tell the way on by its words (next, apply, final; a review screen's
one sending button; a link never sends). Only what is still open (a
required box with no readable name, or no control it can tell) goes to the
model, once a screen, batched, in this schema:

```
{"actions":[{"op":"fill","el":N,"key":"<contact fact>"},{"op":"upload","el":N},
            {"op":"click","el":N},{"op":"next","el":N},{"op":"submit","el":N},{"op":"stop"}]}
```

`validateActions` rebuilds each action from those fields only and refuses,
by kind: an element not on the screen, a box not asked about, a fact not on
the list, a fact the box's own kind or autofill hint speaks against, a box
for a private detail, any extra field (free text, a URL, a selector), a
sign-in or third party, a link off the chain, a control whose own handler
leaves for another site, an upload into anything but the resume's box, a
second press, a send press asked as "next", an opening click on a form
screen.

**Never typed** (`PRIVATE_BOX`, `privateBox`): a social security, insurance
or tax number, a date of birth, a bank or card detail, a passport or
licence number, a password, a code, a secret answer; known by the box's
name, placeholder, machine name or autofill hint, in look-alike letters
too. Such a box is not asked of the stack and not offered to the model; a
required one ends the reading as `private_detail`, the person's own. A box
that asks for a password, however drawn, is a sign-in (`login`). A box or
a button whose words are written to be shown one way and read another (a
direction override, one word in two alphabets) is never answered and
never pressed.

**The one file.** The resume goes into a box that says resume or CV, or a
screen's only file box where it names no other paper (`resumeBox`), through
the engine's own `attachResumeOnly`, which is shown that one box and no
other. Nothing else is ever attached; a file chooser a page opens is
counted and left unanswered; `agent.mjs` itself sets no file anywhere.

**The gate.** The first press that can send anything typed goes through
`beforeFinalSubmit`: the final press by its words, and, once anything is
typed, the form's own submit button whatever its words say ("Next",
"Continue"). Asked once; where the application then goes on to another
screen, the reading goes on (the gate has let this application go), the
final words pressed once at most. A form or a button whose own address is
another site's is not filled and not pressed. A run that is a rehearsal
never reaches the gate (`rehearsalGate`) and presses nothing at all once
anything is typed: on a page nobody knows, any press after typing may send.
Before a way on, once anything is typed, the run's own stop is asked (told
to stop, given up on, the switch off). A way on that turns out to have
sent the application (the employer's confirmation follows it) is filed as
sent, written on the record, and counted as what it is. "Applied" needs the
form gone with the confirmation address, or confirmation words or a receipt
number that were not there before.

**What the model is shown** (`agentPrompt`): the page's own words, fenced
(`untrusted.mjs`), cut to a length (a prompt is never longer than 14,000
characters whatever the page), and the names of twelve contact facts. Never
a value: everything of the person (`privatesOf`: names, email, phone
however punctuated, address, town, postcode, links, a date of birth) and
everything this run typed or attached is struck out of the page's words
first (`redact`), since a review screen or a file's name shows it back.
The stack's own calls are the engine's, unchanged: the latest job is read
from the resume by the model the person has configured, with no page text
beside it.

## What the engine counts about it

`agent.mjs` `COUNTED` and `agentCounters`, written to the lane record's
`parts` by `apply.mjs` `used()` and read back by `agenttrial.mjs` (last step
of `verify.yml`): postings taken (in a trial, and its places), the engine's
stop each was taken from, the kind of posting, the ending and why it
stopped, screens, boxes filled and from which part of the record, boxes
whose fact the model named, required items left for the person, private
boxes never typed into, boxes that did not hold their answer, model calls,
replies reused, choices refused by kind, requests refused by kind and let
through, file choosers, presses through the gate, held at the gate, sent by
a way on, the employer's confirmation by kind, seconds. And on every round,
reader or no reader, `OBSERVED`: on postings at an employer's own site, how
often the engine's own page left the posting's sites or sent a request with
a body to another site (counted, never refused). Counts only. On the
person's own posting, never in a log: which boxes were filled and where
each value came from (names of boxes and sources, never a value).

## Caching and batching

- One call a screen at most, and at most `AGENT_MAX_MODEL_CALLS` (default
  3) an application.
- A checked reply is kept for the screen's structure (`structureKey`: the
  host's registrable domain and each entry's kind, label, options and
  words; no values), and a learned way on by the employer's domain and the
  control's words (`learnedPress`): the wizard's next screen, the next
  posting of the same employer, the next person in the run, ask nothing
  again. Each reuse is validated against the screen again. The cache holds
  structure only, never anything of a person, so sharing it across the
  people of a run does not cross the per-person boundary.
- **Design:** persist the structural cache across runs in a table keyed by
  `structureKey` (no person columns), read with `allRows()`; only after the
  live round shows the in-run hit rate is worth it.
- Already in place for the other roles: list picks batched per page
  (`chooseOptions`), a pick kept for the same question and list
  (`keepPick`), the person's answers reused by meaning (`answerIndex`,
  `memoryIndex`), the 429 pause shared by every caller.

## Model calls per application, measured on the fixtures

Synthetic only (`node agentbench.mjs`, stand-in model; production numbers
come from the lane records once the reader is switched on):

| Fixture | Engine's own model calls | Fall-back model calls | Reused instead of asked |
|---|---|---|---|
| alder (posting card, then a one-page form) | 0 | 1 (which control opens the application) | 0 |
| birch (four-screen wizard) | 0 | 1 (the way on, "Onward") | 2 (screens 2 and 3 by the learned words; the review screen's "Send it" by rule) |
| cedar (table labels, unanswerable question) | 0 | 0 | 0 |
| dune (injection page) | 0 | 1 (the final control, "Deliver") | 0 |
| elm (no confirmation) | 0 | 0 | 0 |
| engine's own 7 pages, reader alone | 0 | 0 | 0 |

Per application on the new forms: 0.6 (3 calls over 5); 1.0 where a call
was needed; none for a page the engine or the deterministic reading
settles. The engine's own calls are 0 here because the sandbox has no key
(the engine's model-free writer answers); on production the existing
per-question calls (picks batched a page, open answers) come on top, and
the lane records already count them by purpose.

For comparison on the same injection form: Stagehand, scripted the way its
documentation shows, made 5 model calls of 22,288 prompt characters in
total; a playwright-mcp host model would carry a 21,199-character tool list
on each of at least 5 calls (4 fills and a click).

## What is not done, on purpose

- No agent framework, no planner model, no second session, no browser
  cloud. The roles are modules of one run.
- No model decides a value, a destination outside the chain, or a press of
  a final Submit without the gate.
- The assessment role takes nothing for the person.
