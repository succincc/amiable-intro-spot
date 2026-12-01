# Breakthrough: THRU (1 Dec 2026)

Evidence: the public log of the "other" lane, apply run 46729012098 (24 postings tried, 0 sent).

## Stops in that run, by whose they are

| Stops | Class | Whose |
| --- | --- | --- |
| 7 | SmartRecruiters: a captcha-delivery (DataDome) frame on an otherwise empty page | external; left |
| 7 | UKG: the board takes applications only from a signed-in account | owner decision; left |
| 6 | iCIMS: the first step refused the email twice, an invisible hcaptcha answer field on the page | external; left |
| 2 | Pinpoint: pick-one boxes "offered no options"; one ended on a required item named only `application[process_information]`, the other on a question nothing on file answers ("how many year…") | internal (fixed below) + one item still internal (below) + one the person's |
| 2 | Paylocity: "Next Step" refused over `info.howDidYouHearAboutUs`, then a previous employer's street address | internal (fixed below), then the person's |

No other stop class is in the log (24 endings, all of the five above; no `-> error`).

## Requirements

| # | Requirement | Acceptance | Status | Evidence |
| --- | --- | --- | --- | --- |
| 1 | Pinpoint's pick-one boxes are operated: opened, their real lines read, chosen by meaning | a fixture with the log's shapes (react-select over a hidden `<select>`, no roles, `aria-controls` only while open, a press on an open frame closes it) completes and is sent once | tested (isolated) | `drawnpick.mjs`; `selftest-pinpoint.mjs`; selftest "pinpoint: pick-one boxes drawn over hidden lists…" PASS |
| 1a | Optional self-identification with no authorized answer takes the form's own decline; never a guess | gender, ethnicity, veteran each hold the list's own declining line | tested (isolated) | same case. It found a second defect: "I do not wish to answer" on file was read as a negative and chose "I am not a veteran" beside "I don't wish to answer"; fixed in `bestOption` (a declining answer is no polarity; a declining line is never counted as a negative one) |
| 1c | An opened list none of whose lines is the answer is never answered by the keyboard | a country on file that is not on the list: the list closed, nothing chosen, nothing sent | tested (isolated) | apply.mjs `drawnUnmatched` (Down and Enter are not pressed at a list this code opened unfiltered); selftest "pinpoint: a country on file that is none of the list's lines…" PASS |
| 1b | Pinpoint's required item `application[process_information]` | named, read and answered by rule | NOT done | its markup is not in the log (only its name). Continuation below |
| 2 | Paylocity's "how did you hear" is answered with the posting's actual discovery source | the box named only `info.howDidYouHearAboutUs` is found, its list opened, the one line that says the source chosen; unknown source is the person's | tested (isolated) | `paylocity.mjs` (`isHowHeardBox`, `howHeardLine`, `fillHowHeard`); three selftest cases "paylocity how heard: …" (own board → Company Website; Indeed → Indeed; unknown → left, nothing sent); unit block |
| 3 | Other internal stop classes in the log | listed | done | table above |

Not proven in production: nothing here has run against a real Pinpoint or Paylocity page.

## Continuation

- `application[process_information]` (Pinpoint): the required-item check names it by its machine name alone, so no words were read for it and nothing was ticked (an agreement is ticked only when recognised: `formintel.mjs` `termsAuthorized`). It is most likely the form's consent to process the application's data, drawn with its words outside the control's own label. Next step: one `sysprobe.mjs` reading of a queued Pinpoint posting's application page (shape only, no values), then read the words beside the control and pass them through `termsAuthorized`; add the control to `selftest-pinpoint.mjs`.
- The real react-select on Pinpoint was modelled from the log's counts, not from its markup; the first production round on Pinpoint should be read for the line `is a drawn list with no roles: N line(s) read`.
