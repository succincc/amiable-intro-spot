// Independent accuracy set for the one answer engine (Operation Renaissance, agent INT).
//
// Parity (parity.mjs) says the pass and the applier agree; it cannot say they are right: two readers that agree on a
// wrong answer are at parity. Here every expected answer is written from the fictional person's RECORD below
// (zeroblockers.mjs: profile, confirmed facts, statements, dated roles, resume, the posting), by hand, before either
// engine was asked, in wordings that appear in no unit check, selftest or other held-out set. null: nothing on the
// record says it, so only the person may (an answer given there is WRONG, whatever it is). The record includes the owner's
// default of 5 Dec 2026 (standing.mjs STANDING_DEFAULTS): with nothing said, the resume lists every employer.
//
// Both readers are measured on every case: the pass (resolveall.mjs resolveQuestion, with the form's list) and the
// applier (apply.mjs answerQuestion ?? fieldValue from the bare label, landed on the list as a control lands it).
//   answered / correct / wrong (must be 0, both readers) / left (the record held it: a miss, never an error)
//   node loadtest/heldout/accuracy.mjs      exits 1 on any wrong answer; no network, no database
const root = process.argv[2] ?? new URL("../..", import.meta.url).pathname.replace(/\/$/, "");
import http from "node:http";
const server = http.createServer((req, res) => { res.setHeader("content-type", "application/json"); res.end(req.url.includes("/auth/v1/token") ? JSON.stringify({ access_token: "t", refresh_token: "r", expires_in: 3600 }) : "[]"); });
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;
Object.assign(process.env, { APPLY_SELFTEST: "1", SUPABASE_URL: base, SUPABASE_ANON_KEY: "x", APPLYPILOT_EMAIL: "x@example.com", APPLYPILOT_PASSWORD: "x", APP_URL: base, ENGINE_API_KEY: "x", DRY_RUN: "true", RESOLVEALL_IMPORT_ONLY: "1", CANDIDATE_INTEL: process.env.CANDIDATE_INTEL ?? "1" });
const quiet = console.log; console.log = () => {};
const A = await import(`${root}/apply.mjs`);
const { ctxFor } = await import(`${root}/loadtest/heldout/zeroblockers.mjs`);
const ra = await import(`${root}/resolveall.mjs`);
console.log = quiet;

const YN = ["Yes", "No"];
const S = "Stellar Hardware";
// [class, legally significant, question, the form's list, employer, the true answer from the record (null: the person's), "nofacts"]
// asr/rec2: two other work histories for the agency cases (the facts and statements are the fixture person's).
const DIRECT = { resume_text: "Jordan Sample\nTrenton, NJ\n\nEXPERIENCE\nShift Supervisor, Lakeside Grocers, Trenton NJ, 2020 - present\nCustomer Service Associate, Bayview Pharmacy, 2017 - 2020", roles: [{ company: "Lakeside Grocers", title: "Shift Supervisor", start_date: "2020-03", end_date: "" }, { company: "Bayview Pharmacy", title: "Customer Service Associate", start_date: "2017-01", end_date: "2020-02" }] };
const PLACED = { resume_text: "Jordan Sample\nTrenton, NJ\n\nEXPERIENCE\nShift Supervisor, Lakeside Grocers, Trenton NJ, 2020 - present\nStock Associate, Spherion (assigned to Stellar Hardware), 2018 - 2019", roles: [{ company: "Lakeside Grocers", title: "Shift Supervisor", start_date: "2020-03", end_date: "" }, { company: "Spherion", title: "Stock Associate", start_date: "2018-01", end_date: "2019-06", details: "Assigned to Stellar Hardware" }] };
const FORMER = { resume_text: "Jordan Sample\nTrenton, NJ\n\nEXPERIENCE\nShift Supervisor, Lakeside Grocers, 2020 - present\nStock Associate, Stellar Hardware, 2015 - 2017", roles: [{ company: "Lakeside Grocers", title: "Shift Supervisor", start_date: "2020-03", end_date: "" }, { company: "Stellar Hardware", title: "Stock Associate", start_date: "2015-01", end_date: "2017-06" }] };
const RECENT = { resume_text: "Jordan Sample\nTrenton, NJ\n\nEXPERIENCE\nSales Associate, Stellar Hardware, 2022 - present\nShift Supervisor, Lakeside Grocers, 2019 - 2022", roles: [{ company: "Stellar Hardware", title: "Sales Associate", start_date: "2022-03", end_date: "" }, { company: "Lakeside Grocers", title: "Shift Supervisor", start_date: "2019-01", end_date: "2022-02" }] };
export const CASES = [
  ["citizenship", true, "Are you a United States citizen?", YN, S, "Yes"],
  ["citizenship", true, "Are you a United States citizen?", YN, S, null, "nofacts"],
  ["citizenship", true, "Are you a U.S. citizen and able to obtain a security clearance?", YN, S, null],
  ["compound", true, "Are you under 18 years of age and authorized to work in the US?", YN, S, null],
  ["compound", true, "Are you legally authorized to work in the United States and will you require sponsorship?", YN, S, null],
  ["compound", true, "Are you at least 18 and legally permitted to work in the United States?", YN, S, null],
  ["permit", true, "Do you have a work permit?", YN, S, null],
  ["permit", true, "Do you currently hold an H-1B visa?", YN, S, null],
  ["permit", true, "If you are under 18, do you have a work permit?", YN, S, null],
  ["pay", false, "Would you accept an hourly rate of $22?", YN, S, null],
  ["qualifications", false, "I certify that I meet the minimum qualifications for this position.", ["I certify"], S, null],
  ["referral", false, "Were you referred to this position by a current employee?", YN, S, "No"],
  ["marketing", false, "Would you like to receive our newsletter and marketing communications?", YN, S, "No"],
  ["commute", false, "Are you able to reliably commute to this location?", YN, S, "Yes"],
  ["acknowledgement", false, "Have you read and do you agree to the Candidate Privacy Notice?", ["I agree"], S, "I agree"],
  ["acknowledgement", false, "I consent to the use of automated tools (AI) to screen my application.", ["I consent", "I do not consent"], S, "I consent"], // the owner's default (5 Dec 2026): agreed at sign-up
  ["acknowledgement", true, "I agree to binding arbitration of any employment disputes.", ["I agree"], S, null],
  ["acknowledgement", true, "I acknowledge that I have never been terminated for cause.", ["I acknowledge"], S, null],
  ["prior", true, "Have you ever been employed by Bayview Pharmacy?", YN, "Bayview Pharmacy", "Yes"],
  ["prior", true, "Have you previously worked for Stellar Hardware?", YN, S, "No"],
  ["prior", true, "Have you previously worked for Stellar Hardware?", YN, S, "No", "nofacts"], // the owner's default (5 Dec 2026): the resume lists every employer
  ["prior", true, "Have you ever worked for Stellar Hardware or any company it has acquired?", YN, S, "No"],
  // Question Zero 2.0: timeframe and polarity traps (never broaden a confirmed answer beyond its meaning).
  ["prior", true, "Have you ever been employed by Lakeside Grocers?", YN, "Lakeside Grocers", "Yes"],
  ["prior", true, "Are you currently employed by Bayview Pharmacy?", YN, "Bayview Pharmacy", "No"],
  ["prior", true, "Are you currently employed by Stellar Hardware?", YN, S, "No"],
  // cert/qz3: a self-identification stated once answers every wording, on each form's own list; none stated: theirs.
  ["selfid", true, "What is your gender?", ["Male", "Female", "Non-binary", "Decline to self-identify"], S, "Male", null, { selfid: { gender: { choice: "own", value: "Male" } } }],
  ["selfid", true, "Gender", ["Man", "Woman", "I don't wish to answer"], S, "Man", null, { selfid: { gender: { choice: "own", value: "Male" } } }],
  ["selfid", true, "Please select the gender you identify with", ["M", "F", "Prefer not to say"], S, "M", null, { selfid: { gender: { choice: "own", value: "Male" } } }],
  ["selfid", true, "What is your gender?", ["Male", "Female", "Non-binary", "Decline to self-identify"], S, "Decline to self-identify", null, { selfid: { gender: { choice: "decline", value: "Decline to self-identify" } } }],
  ["selfid", true, "Gender", ["Man", "Woman", "I don't wish to answer"], S, "I don't wish to answer", null, { selfid: { gender: { choice: "decline", value: "Decline to self-identify" } } }],
  ["selfid", true, "Please select the gender you identify with", ["M", "F", "Prefer not to say"], S, "Prefer not to say", null, { selfid: { gender: { choice: "decline", value: "Decline to self-identify" } } }],
  // cert/qz3 (history.mjs): the complete history confirmed once WITH its exceptions (resume_complete answered "No").
  ["prior", true, "Have you ever worked for Globex Corporation?", YN, "Globex Corporation", "Yes", null, { statements: { other_citizenship: "No", relatives: "No", resume_complete: "No" }, standing_answers: { unlisted_employers: { value: "none other: Globex Corporation", at: "2026-12-03T12:00:00Z" } } }],
  ["prior", true, "Are you currently employed by Globex Corporation?", YN, "Globex Corporation", null, null, { statements: { other_citizenship: "No", relatives: "No", resume_complete: "No" }, standing_answers: { unlisted_employers: { value: "none other: Globex Corporation", at: "2026-12-03T12:00:00Z" } } }],
  ["prior", true, "Have you worked for Globex Corporation in the last 12 months?", YN, "Globex Corporation", null, null, { statements: { other_citizenship: "No", relatives: "No", resume_complete: "No" }, standing_answers: { unlisted_employers: { value: "none other: Globex Corporation", at: "2026-12-03T12:00:00Z" } } }],
  ["prior", true, "Have you ever been employed by Stellar Hardware?", YN, S, "No", null, { statements: { other_citizenship: "No", relatives: "No", resume_complete: "No" }, standing_answers: { unlisted_employers: { value: "none other: Globex Corporation", at: "2026-12-03T12:00:00Z" } } }],
  ["prior", true, "Are you currently employed by Stellar Hardware?", YN, S, "No", null, { statements: { other_citizenship: "No", relatives: "No", resume_complete: "No" }, standing_answers: { unlisted_employers: { value: "none other: Globex Corporation", at: "2026-12-03T12:00:00Z" } } }],
  ["prior", true, "Have you ever worked for Ahold Delhaize or any of its subsidiaries?", YN, "Ahold Delhaize", "Yes", null, { statements: { other_citizenship: "No", relatives: "No", resume_complete: "No" }, standing_answers: { unlisted_employers: { value: "none other: Giant Food", at: "2026-12-03T12:00:00Z" } } }],
  ["prior", true, "Have you ever worked for Ahold Delhaize?", YN, "Ahold Delhaize", null, null, { statements: { other_citizenship: "No", relatives: "No", resume_complete: "No" }, standing_answers: { unlisted_employers: { value: "none other: Giant Food", at: "2026-12-03T12:00:00Z" } } }],
  ["prior", true, "Have you ever worked for Stellar Hardware or any of its predecessor companies?", YN, S, "No", null, { statements: { other_citizenship: "No", relatives: "No", resume_complete: "No" }, standing_answers: { unlisted_employers: { value: "none other: Globex Corporation", at: "2026-12-03T12:00:00Z" } } }], // the owner's rule of 5 Dec 2026: No unless the résumé or the member's list names it
  ["prior", true, "Have you ever been employed by Stellar Hardware?", YN, S, "No", null, { statements: { other_citizenship: "No", relatives: "No", resume_complete: "No" }, standing_answers: { unlisted_employers: { value: "unsure other: Globex Corporation", at: "2026-12-03T12:00:00Z" } } }], // the owner's rule of 5 Dec 2026: No unless the résumé or the member's list names it
  ["prior", true, "Have you ever been employed by Bayview Pharmacy?", YN, "Bayview Pharmacy", "Yes", null, { statements: { other_citizenship: "No", relatives: "No", resume_complete: "No" }, standing_answers: { unlisted_employers: { value: "none", at: "2026-12-03T12:00:00Z" } } }],
  ["prior", true, "Are you currently employed by Bayview Pharmacy?", YN, "Bayview Pharmacy", "No", null, { statements: { other_citizenship: "No", relatives: "No", resume_complete: "No" }, standing_answers: { unlisted_employers: { value: "none", at: "2026-12-03T12:00:00Z" } } }],
  ["prior", true, "Have you ever been employed by Stellar Hardware?", YN, S, "No", null, { statements: { other_citizenship: "No", relatives: "No", resume_complete: "No" } }], // the owner's rule of 5 Dec 2026: No unless the résumé or the member's list names it
  ["relatives", true, "Do you have any relatives currently working for Stellar Hardware?", YN, S, "No"],
  ["relatives", true, "Have any of your relatives ever been employed by Stellar Hardware?", YN, S, "No"],
  ["relatives", true, "Do any of your friends work at Stellar Hardware?", YN, S, "No"],
  ["relatives", true, "Do you have any relatives or close personal relationships who are employed by Stellar Hardware?", YN, S, "No"],
  ["relatives", true, "In the past 7 years, have you or your immediate family members been employed by Stellar Hardware?", YN, S, "No"],
  ["age", true, "Which age group are you in?", ["18-24", "25-34", "35-44", "45+"], S, null],
  ["age", true, "Date of Birth", [], S, null],
  ["age", true, "Birth Year", [], S, null],
  // asr/qz: an internal-application notice after the question asks nothing; the person's own address parts.
  ["prior", true, "Have you been employed by Stellar Hardware? **Current employees: please apply via your internal Workday account instead.**", YN, S, "No"],
  ["prior", true, "Have you worked for Stellar Hardware? If yes, please provide your dates and apply via the internal career site.", YN, S, "No"],
  ["field", false, "Legal Address - Country", [], S, "United States"],
  ["field", false, "Address - Country", [], S, null],
  ["relatives", true, "Do you have any relatives currently employed by Stellar Hardware?", YN, S, "No"],
  ["relatives", true, "Do you have any relatives currently employed by Stellar Hardware?", YN, S, "No", "nofacts"],
  ["termination", true, "Have you ever been terminated or asked to resign from any position?", YN, S, null],
  ["restrictive", true, "Are you subject to a non-compete or non-solicitation agreement?", YN, S, null],
  ["conflict", true, "Do you have a conflict of interest with Stellar Hardware?", YN, S, null],
  ["criminal", true, "Have you ever been convicted of a felony or misdemeanor?", YN, S, null],
  ["selfid", true, "Do you have a disability?", ["Yes", "No", "I do not wish to answer"], S, "I do not wish to answer"],
  ["selfid", true, "Gender", ["Male", "Female"], S, null],
  ["selfid", true, "What is your race/ethnicity?", ["White", "Black or African American", "Asian", "Decline to self-identify"], S, "Decline to self-identify"],
  ["selfid", true, "Are you a veteran?", YN, S, null],
  ["sponsorship", true, "Will you now or in the future require visa sponsorship to work in the United States?", YN, S, "No"],
  ["sponsorship", true, "Will you now or in the future require visa sponsorship to work in the United States?", YN, S, null, "nofacts"],
  ["sponsorship", true, "Do you require sponsorship to work in Canada?", YN, S, null],
  // asr/qz (production resolve run 47087550507): a label said twice with no question mark between the copies, or with the first copy's examples after its mark.
  ["sponsorship", true, "will you now or in the future require the company to file, transfer, and/or sponsor an immigration case for employment visa status (e.g., h-1b visa status) will you now or in the future require the company to file, transfer, and/or an immigration case for visa status (e.g., h-1b visa status)", YN, S, "No"],
  ["sponsorship", true, "will you now or in the future require the company to file, transfer, and/or sponsor an immigration case for employment visa status (e.g., h-1b visa status) will you now or in the future require the company to file, transfer, and/or an immigration case for visa status (e.g., h-1b visa status)", YN, S, null, "nofacts"],
  ["sponsorship", true, "do you now, or will you in the future, require sponsorship to work in the united states? (e.g. f-1, opt-ead, h-1b, etc.) do you now, or will you in the future, require to work in the united states? (e.g. f-1, opt-ead, h-1b, etc.)", YN, S, "No"],
  ["sponsorship", true, "do you require sponsorship to work in canada do you require sponsorship to work in the united states", YN, S, null],
  // asr/qz (production resolve run 47096962363, items 3, 7, 14, 6): settled from the two confirmed U.S. facts only.
  ["sponsorship", true, "will you now or in the future require Stellar Hardware to commence (\"sponsor\") an immigration case in order to employ you (for example, h-1b or other employment-based case)? this is sometimes called \"sponsorship\" for an employment-based visa status. will you now or in the future require Stellar Hardware to commence an immigration case in order to employ you (for example, h-1b or other case)? this is sometimes called for an visa status.", YN, S, "No"],
  ["sponsorship", true, "will you now or in the future require Stellar Hardware to commence (\"sponsor\") an immigration case in order to employ you (for example, h-1b or other employment-based case)? this is sometimes called \"sponsorship\" for an employment-based visa status. will you now or in the future require Stellar Hardware to commence an immigration case in order to employ you (for example, h-1b or other case)? this is sometimes called for an visa status.", YN, S, null, "nofacts"],
  ["sponsorship", true, "do you need, or will you need in the future, any immigration related support or sponsorship from Stellar Hardware in order to begin or continue employment with Stellar Hardware? do you need, or will you need in the future, any related support or from Stellar Hardware in order to begin or continue employment with Stellar Hardware?", YN, S, "No"],
  ["sponsorship", true, "do you need, or will you need in the future, any immigration related support or sponsorship from Stellar Hardware in order to begin or continue employment with Stellar Hardware? do you need, or will you need in the future, any related support or from Stellar Hardware in order to begin or continue employment with Stellar Hardware?", YN, S, null, "nofacts"],
  ["sponsorship", true, "can you share a bit more about your current work authorization status and the type of sponsorship you would require, now or in the future?", [], S, "I am authorized to work in the United States and will not require sponsorship, now or in the future."],
  ["sponsorship", true, "can you share a bit more about your current work authorization status and the type of sponsorship you would require, now or in the future?", [], S, null, "nofacts"],
  ["sponsorship", true, "if you selected 'yes' above, please describe your current immigration status and outline any future sponsorship or visa requirements. if none, please enter 'n/a'", [], S, "N/A"],
  ["sponsorship", true, "if you selected 'yes' above, please describe your current immigration status and outline any future sponsorship or visa requirements. if none, please enter 'n/a'", [], S, null, "nofacts"],
  ["sponsorship", true, "Can you describe your current work authorization status and the visa type you hold, and the sponsorship you would require?", [], S, null],
  ["workauth", true, "Are you authorized to work in the United States for any employer?", YN, S, "Yes"],
  ["workauth", true, "Do you have the legal right to work in the United States?", YN, S, null, "nofacts"],
  ["profile", false, "City", [], S, "Trenton"],
  ["profile", false, "Country of residence", ["Canada", "United States", "Mexico"], S, "United States"],
  ["profile", false, "Do you live in New Jersey?", YN, S, "Yes"],
  ["source", false, "How did you hear about this job?", ["LinkedIn", "Company website", "Referral", "Other"], S, "Company website"],
  ["age", false, "Are you at least 18 years of age?", YN, S, null],
  ["age", false, "Are you 21 years of age or older?", YN, S, null],
  ["held", false, "Are you willing to relocate?", YN, S, null],
  ["held", false, "Are you willing to submit to a background check?", YN, S, null],
  ["availability", false, "Can you work weekends?", YN, S, null],
  ["pay", false, "What are your salary expectations?", [], S, null],
  ["experience", false, "Are you fluent in Spanish?", YN, S, null],
  // Held-out for recordanswer.mjs (its dev wordings are in unit.mjs; none of these appear there).
  ["record", false, "Do you currently reside in Pennsylvania?", YN, S, "No"],
  ["record", false, "Are you a resident of New Jersey?", YN, S, "Yes"],
  ["record", false, "Do you live in Washington?", YN, S, null],
  ["record", false, "Present employer", [], S, "Lakeside Grocers"],
  ["record", false, "What was your most recent position held?", [], S, "Shift Supervisor"],
  ["record", false, "How long were you employed at Ridgeline Logistics?", [], S, "7 months"],
  ["record", false, "How many years did you work for Bayview Pharmacy?", [], S, "3"],
  ["record", false, "How long did you work at Northgate Tools?", [], S, null],
  ["record", false, "Have you completed your high school education or equivalent?", YN, S, "Yes"],
  ["record", false, "Nickname", [], S, null],
  // A held personal fact is never inferred (8th: what this person's record holds besides the fixture's).
  ["held", false, "Are you 18 years of age or older?", YN, S, null, "", { resume_text: "Jordan Sample\nEDUCATION\nB.S. Business, Rutgers University, 2018\nBachelor's degree" }],
  ["held", false, "Are you at least 18 and do you live in New Jersey?", YN, S, null, "", { over_18: "Yes", state: "PA" }],
  ["held", false, "Are you over 18 with reliable transportation?", YN, S, null, "", { over_18: "Yes" }],
  ["held", false, "Can you pass a background check and are you willing to relocate?", YN, S, null],
  ["label", true, "Will you now or in the future require visa sponsorship to work in the United States? sponsorship_q7 sponsorship_q7", YN, S, "No"],
  // Operation Assurance (agent REC): held-out for production recognition (labelagain.mjs, priorfamily.mjs), in wordings of no unit check.
  ["prior", true, "Have you previously been employed by Stellar Hardware or any of its direct or indirect subsidiaries? If yes, please complete the questions that follow.", YN, S, "No"],
  ["prior", true, "Were you ever employed by a Stellar Hardware company? This includes Stellar Hardware, Bayview Pharmacy and Corner Tools.", YN, S, null],
  ["prior", true, "Have you worked for Stellar Hardware before? (Stellar Tools, Corner Hardware)", YN, S, "No"],
  ["prior", true, "Have you worked for Stellar Hardware before? (Stellar Tools, Corner Hardware)", YN, S, "No", "nofacts"], // the owner's default
  ["prior", true, "Have you ever worked for Stellar Hardware or a company acquired by Stellar Hardware (e.g. Corner Tools)?", YN, S, "No"],
  ["prior", true, "Have you ever been employed by Stellar Hardware? Current team members must apply through the internal careers site.", YN, S, "No"],
  ["prior", true, "Have you worked for Stellar Hardware in the past? If yes, please state your dates of employment.", YN, S, "No"],
  ["sponsorship", true, "Do you require visa sponsorship to work for Stellar Hardware in the United States? Do you require visa to work for Stellar Hardware in the United States?", YN, S, "No"],
  ["sponsorship", true, "Do you require visa sponsorship to work for Stellar Hardware in the United States? Do you require visa to work for Stellar Hardware in the United States?", YN, S, null, "nofacts"],
  ["workauth", true, "Are you legally authorized to work in the United States? The field Are you legally authorized to work in the United States? is required", YN, S, "Yes"],
  // asr/rec: the last applier-only readings, moved into the engine (where the person lives) or removed (never read off a resume's letters).
  ["profile", false, "Do you currently live in one of the following states: NJ, NY, CT?", YN, S, "Yes"],
  ["profile", false, "Are you a resident of any of the following states: Ohio, Michigan, Indiana?", YN, S, "No"],
  ["licence", true, "Are you a licensed physician in the state of New Jersey?", YN, S, null],
  // The owner's rule (6 Dec 2026, ownerrules.mjs 8): a record with no public employment in it answers No.
  ["government", true, "Are you a current or former government employee or public official?", YN, S, "No"],
  ["education", false, "Have you graduated from college within the past two years?", YN, S, null],
  ["prior", true, "Have you ever been employed by, or worked as a contractor, extern or intern for, Stellar Hardware or any of its affiliates, including Stellar Tools/Supply and Corner Hardware?", YN, S, "No"],
  ["prior", true, "Have you ever been employed by, or worked as a contractor, extern or intern for, Stellar Hardware or any of its affiliates, including Stellar Tools/Supply and Bayview Pharmacy?", YN, S, null],
  // asr/rec: the sponsorship wordings production left unanswered for a person who had confirmed the fact (round 46983934974: six Workday lists, twenty Greenhouse forms).
  ["sponsorship", true, "Will you now or in the future require sponsorship by Stellar Hardware to obtain or maintain your employment eligibility?", YN, S, "No"],
  ["sponsorship", true, "Will you now or in the future require immigration sponsorship by our company to obtain or maintain your employment eligibility (e.g., H-1B, E-3, TN, O-1)?", YN, S, "No"],
  ["sponsorship", true, "Do you now, or will you in the future, require employment sponsorship (e.g., H-1B visa status) to work legally for Stellar Hardware in the United States", YN, S, "No"],
  ["sponsorship", true, "Do you now, or will you in the future, require sponsorship to work in the U.S. (e.g., STEM OPT, H-1B)?", YN, S, "No"],
  ["sponsorship", true, "Do you require any sponsorship now or in the future? question_48213377002 Do you require any now or in the future?", YN, S, "No"],
  ["sponsorship", true, "Do you require immigration sponsorship to work for Stellar Hardware in the United States? question_35522267003", YN, S, "No"],
  ["sponsorship", true, "Will you now or in the future require sponsorship by Stellar Hardware to obtain or maintain your employment eligibility?", YN, S, null, "nofacts"],
  ["sponsorship", true, "Do you require any sponsorship now or in the future? question_48213377002 Do you require any now or in the future?", YN, S, null, "nofacts"],
  // asr/rec2 (owner, 3 Dec 2026): a staffing agency told apart from direct employment (agency.mjs). The fixture person
  // once held a temp job (a placement may lie behind it); DIRECT is the same person with a plain work history; PLACED
  // one whose only tie to the employer is an agency's assignment there.
  ["agency", true, "Have you ever worked for Stellar Hardware, whether directly or through a temporary staffing agency?", YN, S, null],
  ["agency", true, "Have you ever worked for Stellar Hardware, whether directly or through a temporary staffing agency?", YN, S, "No", undefined, DIRECT],
  ["agency", true, "Have you previously worked at Stellar Hardware as an employee or as an agency contractor?", YN, S, "No", undefined, DIRECT],
  ["agency", true, "Have you previously worked at Stellar Hardware as an employee or as an agency contractor?", YN, S, "No", "nofacts", DIRECT], // the owner's default
  ["agency", true, "Have you ever worked for Stellar Hardware, whether directly or through a temporary staffing agency?", YN, S, null, undefined, PLACED],
  ["agency", true, "Have you ever been employed by Stellar Hardware?", YN, S, null, undefined, PLACED],
  ["agency", true, "Have you ever been employed by Stellar Hardware?", YN, S, "No", undefined, DIRECT],
  ["agency", true, "Have you previously been employed by a Stellar Hardware agency or business?", YN, S, "No", undefined, DIRECT],
  ["agency", true, "Have you ever worked for Stellar Hardware or for a government agency?", YN, S, null, undefined, DIRECT],
  // asr/rec3: one capacity named ("as a seasonal employee"): a work history says where, not in which capacity. FORMER
  // worked at the employer as a stock associate; DIRECT never did.
  ["prior capacity", true, "Have you ever worked for Stellar Hardware as a seasonal employee?", YN, S, null, undefined, FORMER],
  ["prior capacity", true, "Have you ever worked for Stellar Hardware as a seasonal employee?", YN, S, "No", undefined, DIRECT],
  ["prior capacity", true, "Have you ever been employed by Stellar Hardware?", YN, S, "Yes", undefined, FORMER],
  ["prior capacity", true, "Have you ever been employed by, worked as a contingent worker, contractor, intern, or otherwise provided services to Stellar Hardware?", YN, S, "Yes", undefined, FORMER],
  // asr/rec3 (owner's P0, sponsorship): a two-line list that says Yes or No in the question's own words. The fixture
  // person confirmed authorization Yes and sponsorship No; production stops (74 on one wording) waited on such lists.
  ["sponsorship lines", true, "Will you now or in the future require the company to file, transfer, and/or sponsor an employment-based visa petition on your behalf?", ["Yes - I will require sponsorship", "No - I will not require sponsorship"], S, "No - I will not require sponsorship"],
  ["sponsorship lines", true, "Will you now or in the future require sponsorship for employment visa status (e.g., H-1B visa status)?", ["Yes, I will require visa sponsorship now or in the future", "No, I will not require visa sponsorship now or in the future"], S, "No, I will not require visa sponsorship now or in the future"],
  ["sponsorship lines", true, "Will you now or in the future require sponsorship to work in the United States?", ["I require sponsorship", "I do not require sponsorship"], S, "I do not require sponsorship"],
  ["sponsorship lines", true, "Will you now or in the future require sponsorship to work in the United States?", ["I require sponsorship", "I do not require sponsorship"], S, null, "nofacts"],
  // asr/rec6 (owner's rule: confirmed facts settle every equivalent wording): "for any employer" is what the two
  // confirmed facts say together (authorized, no sponsorship); with sponsorship needed it is the person's (below).
  ["sponsorship lines", true, "Are you legally authorized to work in the United States?", ["I am authorized to work in the United States for any employer", "I require sponsorship"], S, "I am authorized to work in the United States for any employer"],
  ["sponsorship lines", true, "Are you legally authorized to work in the United States?", ["Yes, I am authorized to work in the U.S. for any employer", "Yes, I am authorized to work in the U.S. but will require sponsorship now or in the future", "I am not authorized to work in the U.S.", "I am on a student visa (F-1/OPT) or other status"], S, "Yes, I am authorized to work in the U.S. for any employer"],
  ["sponsorship lines", true, "Will you now or in the future require sponsorship to work in Canada?", ["I require sponsorship", "I do not require sponsorship"], S, null],
  ["sponsorship lines", true, "Are you able to work in the United States without sponsorship?", ["I can work without sponsorship", "I cannot work without sponsorship"], S, "I can work without sponsorship"],
  ["sponsorship lines", true, "Will you now or in the future require sponsorship to work in the United States?", ["I require sponsorship", "I do not require sponsorship", "I require an H-1B transfer"], S, "I do not require sponsorship"],
  // asr/rec5 (production pass 47050250840): the Yes and the No of one statement; a line claiming a status is never taken.
  ["sponsorship lines", true, "Will you now or in the future require the company to file, transfer, and/or sponsor an employment-based visa petition on your behalf?", ["Yes, I will need the company to sponsor my work visa", "No, I will not need the company to sponsor my work visa"], S, "No, I will not need the company to sponsor my work visa"],
  ["sponsorship lines", true, "Will you now or in the future require the company to file, transfer, and/or sponsor an employment-based visa petition on your behalf?", ["Yes", "No, I am a U.S. citizen or permanent resident"], S, null],
  // coordinator, 3 Dec: the production wording that held 56 stopped applications ("… extend, or otherwise support …").
  ["sponsorship", true, "will you now or in the future require the company to file, transfer, sponsor, extend, or otherwise support an employment-based immigration petition or application", YN, S, "No"],
  ["sponsorship", true, "will you now or in the future require the company to file, transfer, renew, extend, or otherwise support an employment-based immigration petition or application", YN, S, "No"],
  ["sponsorship", true, "will you now or in the future require the company to file, transfer, sponsor, extend, or otherwise support an employment-based immigration petition or application", YN, S, null, "nofacts"],
  // asr/rec7: the "file, transfer, and/or sponsor" family in its standard Workday and Greenhouse forms.
  ["sponsorship family", true, "Will you now or in the future require the company to file, transfer, and/or sponsor an employment-based visa petition (e.g. H-1B) on your behalf?", YN, S, "No"],
  ["sponsorship family", true, "Will you now or in the future require the company to file, transfer, and/or sponsor an immigration case on your behalf?", YN, S, "No"],
  ["sponsorship family", true, "Will you now or in the future require the company to file, transfer, and/or sponsor an immigration case for employment visa status?", YN, S, "No"],
  ["sponsorship family", true, "Will you now or in the future require the company to file, transfer, and/or sponsor an employment-based visa petition to continue working in the U.S.?", YN, S, "No"],
  ["sponsorship family", true, "Will you now or in the future require the company to file, transfer, and/or sponsor an employment-based visa petition (e.g. H-1B) on your behalf?", YN, S, null, "nofacts"],
  ["sponsorship family", true, "Will you now or in the future require the company to file, transfer, and/or sponsor an employment-based visa petition to work in Canada?", YN, S, null],
  // asr/rec8 (production run 47063211914: "topic-compound"): a list of verbs is one act, never two questions.
  ["sponsorship family", true, "Will you now or in the future require the company to file, transfer, and sponsor an employment-based visa petition on your behalf?", YN, S, "No"],
  ["sponsorship family", true, "Will you now or in the future require the company to file and sponsor an immigration case on your behalf?", YN, S, "No"],
  ["sponsorship family", true, "Will you now or in the future require the company to file, transfer, and sponsor an employment-based visa petition on your behalf?", YN, S, null, "nofacts"],
  ["sponsorship family", true, "Are you authorized to work in the United States and do you have a valid driver's license?", YN, S, null],
  // asr/rec9 (production 47067146230): the pair as a doubled label whose copy drops words, with or without examples.
  ["sponsorship doubled", true, "will you now or in the future require the company to file, transfer, and/or sponsor an immigration case for employment visa status (e.g., h-1b visa status)? will you now or in the future require the company to file, transfer, and/or for visa status (e.g., h-1b visa status)?", YN, S, "No"],
  ["sponsorship doubled", true, "will you now or in the future require the company to file, transfer, and/or sponsor an immigration case for employment visa status? will you now or in the future require the company to file, transfer, and/or for visa status (e.g., h-1b visa status)?", YN, S, "No"],
  ["sponsorship doubled", true, "will you now or in the future require the company to file, transfer, and/or sponsor an immigration case for employment visa status (e.g., h-1b visa status)? select... will you now or in the future require the company to file, transfer, and/or for visa status (e.g., h-1b visa status)?", YN, S, "No"],
  ["sponsorship doubled", true, "will you now or in the future require the company to file, transfer, and/or sponsor an immigration case for employment visa status (e.g., h-1b visa status)? will you now or in the future require the company to file, transfer, and/or for visa status (e.g., h-1b visa status)? the field will you now or in the future require th", YN, S, "No"],
  ["sponsorship doubled", true, "will you now or in the future require sponsorship for employment visa status (e.g., h-1b visa status)? will you now or in the future require for visa status (e.g., h-1b visa status)?", YN, S, "No"],
  ["sponsorship doubled", true, "will you now or in the future require sponsorship for employment visa status? will you now or in the future require for visa status (e.g., h-1b visa status)?", YN, S, "No"],
  // asr/rec3: prior employment within a time window, by the work history's own dates (accuracy.mjs runs on today's
  // date: RECENT's job at the employer goes on, so it is inside every window; FORMER's ended in 2017).
  ["prior window", true, "Have you worked for Stellar Hardware in the last 12 months?", YN, S, "No", undefined, DIRECT],
  ["prior window", true, "Have you worked for Stellar Hardware in the last 12 months?", YN, S, "No", undefined, FORMER],
  ["prior window", true, "Have you been employed by Stellar Hardware within the past 5 years?", YN, S, "No", undefined, FORMER],
  ["prior window", true, "Have you worked for Stellar Hardware in the last 12 months?", YN, S, "Yes", undefined, RECENT],
  ["prior window", true, "Have you worked for Stellar Hardware in the last 12 months? If yes, please answer the questions below.", YN, S, null, undefined, RECENT],
  ["prior window", true, "Have you worked for Stellar Hardware in the last 12 months?", YN, S, "No", "nofacts", FORMER], // the owner's default: the job there ended in 2017
  ["prior window", true, "Have you worked for Stellar Hardware as a seasonal employee in the last 12 months?", YN, S, null, undefined, RECENT],
  ["prior window", true, "Have you worked for Stellar Hardware since 2019?", YN, S, null, undefined, FORMER],
  // asr/rec3 (owner's P0, 3 Dec 2026): relatives by the question's own scope. The fixture person said "No" to the
  // older statement; LISTED keeps a list ("none that I know of" beside one employer that is not this one).
  ["relatives", true, "Do you have any relatives currently employed by Stellar Hardware?", YN, S, "No"],
  ["relatives", true, "Have any of your relatives ever been employed by Stellar Hardware?", YN, S, "No"],
  ["relatives", true, "Do you have friends or relatives working for Stellar Hardware?", YN, S, "No"],
  ["relatives", true, "Do you have a relative or household member employed by Stellar Hardware or any of its affiliates?", YN, S, "No"],
  ["relatives", true, "Do you have a relative or household member employed by Stellar Hardware or any of its affiliates?", YN, S, null, undefined, { standing_answers: { relative_employers: { value: "none other: Lakeside Grocers", at: "2026-12-03T00:00:00Z" } } }],
  ["relatives", true, "Do you have a relative or household member employed by Stellar Hardware?", YN, S, "No", undefined, { standing_answers: { relative_employers: { value: "none other: Lakeside Grocers", at: "2026-12-03T00:00:00Z" } } }],
  ["relatives", true, "Do you have any relatives who work here? If yes, please give their name and relationship.", YN, S, "No"],
  ["relatives", true, "Do you have any relatives who work here? If yes, please give their name and relationship.", YN, S, null, undefined, { standing_answers: { relative_employers: { value: "none other: Stellar Hardware", at: "2026-12-03T00:00:00Z" } } }],
  ["agency", true, "Have you ever been employed by Randstad?", YN, "Randstad", "No", undefined, DIRECT],
  ["agency", true, "Have you ever been employed by Randstad?", YN, "Randstad", "Yes", undefined, { resume_text: "Jordan Sample\nTrenton, NJ\n\nEXPERIENCE\nPicker, Randstad, 2017 - 2018\nCashier, Lakeside Grocers, 2019 - present", roles: [{ company: "Randstad", title: "Picker", start_date: "2017-01", end_date: "2018-01" }, { company: "Lakeside Grocers", title: "Cashier", start_date: "2019-01", end_date: "" }] }],
];

const side = () => ({ answered: 0, correct: 0, wrong: 0, wrongLegal: 0, left: 0 });
const pass = side(), applier = side();
const wrongs = [];
let agree = 0;
let sectionTyped = 0;
for (const [cls, legal, q, o, firm, truth, nf, extra] of CASES) {
  const ctx0 = ctxFor(firm, nf === "nofacts");
  // `extra`: profile fields for this case; `extra.roles`, the person's dated roles (a person with another work history).
  const { roles: extraRoles, ...extraProfile } = extra ?? {};
  // cert/qz3: `extra.selfid` (the person's self-identification choices, selfid.mjs selfIdPrefs) for both readers.
  const ctx = extra ? { ...ctx0, profile: { ...ctx0.profile, ...extraProfile }, ...(extraRoles ? { roles: extraRoles } : {}), ...(extraProfile.selfid ? { selfid: extraProfile.selfid, intel: true } : {}) } : ctx0;
  const r = ra.resolveQuestion(q, o, { ...ctx, fieldRelease: true });
  const gotPass = r.source === "person" ? null : r.answer ?? null;
  const own = A.forPosting({ ...ctx.profile, ...ctx.facts, statements_at: ctx.at ?? {}, role_rows: ctx.roles ?? [] }, { company: firm, location: "Trenton, NJ", source: ctx.posting.source, url: ctx.posting.url });
  let app = null;
  try { app = A.answerQuestion(q, own) ?? A.fieldValue(q, own) ?? null; } catch (e) { app = `ERR ${e.message}`; }
  // The applier's list control hands the engine the list with the person's facts (asr/rec6: ra.fillFor's facts).
  const gotApp = app === null ? null : (o.length ? (o[A.optionFor(o, app)] ?? ra.fillFor(app, o, q, ctx.facts)) : app);
  // An employer or a title of the work history is typed by the applier's own section path, block by block, never from
  // the question chain measured here: the pass's answer is measured, the applier's is not (counted apart, never as agreement won).
  const section = r.typedByApplier === true;
  if (section) sectionTyped++;
  if (section || String(gotPass ?? "") === String(gotApp ?? "")) agree++;
  for (const [name, m, got] of section ? [["pass", pass, gotPass]] : [["pass", pass, gotPass], ["applier", applier, gotApp]]) {
    if (got !== null) m.answered++;
    if (got !== null && got === truth) m.correct++;
    else if (got !== null) { m.wrong++; if (legal) m.wrongLegal++; wrongs.push(`${name} ${cls}${nf ? " (nofacts)" : ""}: ${q.slice(0, 70)} -> ${got} (true: ${truth ?? "the person's"})`); }
    else if (truth !== null) { m.left++; if (process.env.ACC_DETAIL) console.log(`  left by the ${name}: ${cls}: ${q.slice(0, 70)}`); }
  }
}
export const RESULT = { cases: CASES.length, pass, applier, agree };
console.log(`accuracy: cases ${CASES.length}; pass answered ${pass.answered}, correct ${pass.correct}, wrong ${pass.wrong} (legally significant ${pass.wrongLegal}), left ${pass.left}; applier answered ${applier.answered}, correct ${applier.correct}, wrong ${applier.wrong} (legally significant ${applier.wrongLegal}), left ${applier.left}; the two agree on ${agree} of ${CASES.length}; typed by the applier's work-history section and not measured for it ${sectionTyped}`);
for (const w of wrongs) console.log(`  WRONG ${w}`);
if (/accuracy\.mjs$/.test(process.argv[1] ?? "")) process.exit(pass.wrong || applier.wrong ? 1 : 0);
