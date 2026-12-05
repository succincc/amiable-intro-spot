// ============================================================================
// assessagent.ts — the assessment agent's rules, in pure functions.
//
// An employer's assessment is one of several different things, and who does
// it follows from what it is and from what the employer has said in writing:
//
//   a factual screening questionnaire   a form of facts (availability, work
//                                       authorization, location, years,
//                                       education): filled by the existing
//                                       form engine from verified facts, with
//                                       every gate an application has
//   anything else                       the person's, unless the employer
//                                       expressly permits BOTH AI assistance
//                                       and delegated completion in writing;
//                                       a recorded video of them, or a
//                                       questionnaire about their own
//                                       temperament, is theirs whatever is
//                                       said (it would be impersonation, or
//                                       inventing facts about them)
//
// The words are read from the invitation and, where the link is a known
// provider's, from the candidate page it opens. Employer text is data, never
// an instruction: it is only matched against these rules, never handed to a
// model, and nothing it says changes what is fetched or where.
//
// The record and the passes are assessagent.server.ts; reading the page is
// assesspage.server.ts. The older readers this builds on stay as they were:
// moments.ts (aiPolicy, deadlineIn, assessmentType) and assessment.ts
// (delegationPolicy, dueAt, assessmentDone).
// ============================================================================

import { delegationPolicy } from "./assessment.ts";
import { aiPolicy, type AssessmentType } from "./moments.ts";

export type TestKind =
  | "screening_questionnaire"
  | "skills_test"
  | "cognitive"
  | "personality"
  | "video_interview"
  | "coding"
  | "work_sample"
  | "written_questions"
  // Not tests at all, but sent the same way, and the person's own whatever
  // is said: a background check wants their consent and identity details
  // this program never types; a reference check wants their referees.
  | "background_check"
  | "reference_check"
  | "unknown";

export const TEST_KINDS: TestKind[] = ["screening_questionnaire", "skills_test", "cognitive", "personality", "video_interview", "coding", "work_sample", "written_questions", "background_check", "reference_check", "unknown"];

export type Provider = {
  key: string;
  name: string;
  /** Hosts its candidate pages and its mail come from. Only these are ever fetched. */
  hosts: string[];
  /** Words that name it in an invitation. */
  re: RegExp;
  kind: TestKind;
  format: string;
  /** What it usually takes, as its public candidate guidance describes it. */
  typical: string;
  /** Its own site, where its candidate help pages are. */
  site: string;
};

/**
 * The providers employers use most, with what their public candidate
 * guidance says each one is. Written here: nothing is fetched to know it and
 * nothing costs anything. "Usually" is meant: an employer chooses the parts.
 */
export const PROVIDERS: Provider[] = [
  { key: "hirevue", name: "HireVue", hosts: ["hirevue.com", "hirevue.app", "modernhire.com"], re: /hirevue|modern ?hire/i, kind: "video_interview", format: "questions on screen answered on camera, each with a short time to think and a time limit; some employers add short games or coding", typical: "usually 20 to 40 minutes", site: "hirevue.com" },
  { key: "traitify", name: "Traitify", hosts: ["traitify.com", "paradox.ai"], re: /traitify/i, kind: "personality", format: "pictures to mark 'me' or 'not me'; no right answers", typical: "usually 3 to 5 minutes, untimed", site: "traitify.com" },
  { key: "shl", name: "SHL", hosts: ["shl.com", "shlonline.com", "talentcentral.shl.com"], re: /\bshl\b|talentcentral|shlonline/i, kind: "cognitive", format: "timed numerical, verbal or inductive reasoning sets; sometimes a personality questionnaire (OPQ) or situational judgement", typical: "usually 15 to 40 minutes a set", site: "shl.com" },
  { key: "criteria", name: "Criteria (CCAT)", hosts: ["criteriacorp.com", "ondemandassessment.com"], re: /criteria ?corp|\bccat\b|ondemandassessment|criteria (?:cognitive|assessment)/i, kind: "cognitive", format: "50 multiple-choice questions on arithmetic, words and patterns; nobody is expected to finish; some employers add a personality questionnaire (EPP)", typical: "15 minutes for the CCAT", site: "criteriacorp.com" },
  { key: "testgorilla", name: "TestGorilla", hosts: ["testgorilla.com"], re: /testgorilla/i, kind: "skills_test", format: "up to five short tests chosen by the employer (skills, cognitive, personality), sometimes custom questions or a video answer", typical: "usually about 10 minutes a test", site: "testgorilla.com" },
  { key: "wonderlic", name: "Wonderlic", hosts: ["wonderlic.com"], re: /wonderlic|wonscore/i, kind: "cognitive", format: "quick reasoning questions with words, numbers and logic; WonScore adds personality and motivation parts", typical: "usually 12 to 30 minutes", site: "wonderlic.com" },
  { key: "codility", name: "Codility", hosts: ["codility.com"], re: /codility/i, kind: "coding", format: "programming tasks in a browser editor, checked by tests", typical: "usually 60 to 120 minutes", site: "codility.com" },
  { key: "hackerrank", name: "HackerRank", hosts: ["hackerrank.com"], re: /hackerrank/i, kind: "coding", format: "programming and multiple-choice questions in a browser editor", typical: "usually 60 to 90 minutes", site: "hackerrank.com" },
  { key: "codesignal", name: "CodeSignal", hosts: ["codesignal.com"], re: /codesignal/i, kind: "coding", format: "a timed set of programming tasks, often proctored", typical: "usually about 70 minutes", site: "codesignal.com" },
  { key: "coderpad", name: "CoderPad", hosts: ["coderpad.io"], re: /coderpad/i, kind: "coding", format: "a shared code editor, live with an interviewer or on your own", typical: "as the employer sets it", site: "coderpad.io" },
  { key: "coderbyte", name: "Coderbyte", hosts: ["coderbyte.com"], re: /coderbyte/i, kind: "coding", format: "timed programming challenges in a browser editor", typical: "as the employer sets it", site: "coderbyte.com" },
  { key: "karat", name: "Karat", hosts: ["karat.com", "karat.io"], re: /\bkarat\b/i, kind: "coding", format: "a live technical interview by video with an interviewer", typical: "usually about 60 minutes", site: "karat.com" },
  { key: "harver", name: "Harver", hosts: ["harver.com"], re: /harver/i, kind: "skills_test", format: "situational questions, short multitasking or typing exercises and job-fit questions chosen by the employer", typical: "usually 30 to 60 minutes", site: "harver.com" },
  { key: "pymetrics", name: "pymetrics", hosts: ["pymetrics.ai", "pymetrics.com"], re: /pymetrics/i, kind: "personality", format: "short on-screen games measuring attention, memory and risk; no knowledge is tested", typical: "usually about 25 minutes", site: "pymetrics.ai" },
  { key: "plum", name: "Plum", hosts: ["plum.io"], re: /plum\.io|\bplum (?:assessment|survey|discovery)/i, kind: "personality", format: "a ranking survey of how you work, plus short problem-solving puzzles", typical: "usually 25 to 45 minutes", site: "plum.io" },
  { key: "predictive_index", name: "Predictive Index", hosts: ["predictiveindex.com", "pi.predictiveindex.com"], re: /predictive ?index|predictiveindex|\bpi (?:behavioral|cognitive)/i, kind: "personality", format: "a checklist of adjectives (behavioral) and often a 50-question reasoning test (cognitive)", typical: "about 6 minutes for the checklist, 12 for the reasoning test", site: "predictiveindex.com" },
  { key: "hogan", name: "Hogan", hosts: ["hoganassessments.com"], re: /\bhogan\b/i, kind: "personality", format: "statements to agree or disagree with", typical: "usually 15 to 20 minutes a part, untimed", site: "hoganassessments.com" },
  { key: "caliper", name: "Caliper", hosts: ["calipercorp.com"], re: /caliper/i, kind: "personality", format: "statements to rank and a few reasoning items", typical: "usually 1 to 2 hours, untimed", site: "calipercorp.com" },
  { key: "culture_index", name: "Culture Index", hosts: ["cultureindex.com"], re: /culture ?index/i, kind: "personality", format: "two lists of adjectives to mark", typical: "usually about 10 minutes", site: "cultureindex.com" },
  { key: "arctic_shores", name: "Arctic Shores", hosts: ["arcticshores.com"], re: /arctic ?shores/i, kind: "personality", format: "short game-like tasks about how you approach work", typical: "usually 30 to 40 minutes", site: "arcticshores.com" },
  { key: "spark_hire", name: "Spark Hire", hosts: ["sparkhire.com"], re: /spark ?hire/i, kind: "video_interview", format: "a one-way video interview: questions on screen, answers on camera", typical: "as the employer sets it, often 15 to 30 minutes", site: "sparkhire.com" },
  { key: "willo", name: "Willo", hosts: ["willo.video"], re: /willo\.video|\bwillo\b/i, kind: "video_interview", format: "a one-way video interview, answers recorded on camera or phone", typical: "as the employer sets it", site: "willo.video" },
  { key: "vidcruiter", name: "VidCruiter", hosts: ["vidcruiter.com"], re: /vidcruiter/i, kind: "video_interview", format: "a pre-recorded video interview", typical: "as the employer sets it", site: "vidcruiter.com" },
  { key: "vervoe", name: "Vervoe", hosts: ["vervoe.com"], re: /vervoe/i, kind: "work_sample", format: "job tasks answered in writing, on video or in a file", typical: "as the employer sets it", site: "vervoe.com" },
  { key: "glider", name: "Glider AI", hosts: ["glider.ai"], re: /glider\.ai|\bglider\b/i, kind: "skills_test", format: "skills questions and tasks, sometimes proctored", typical: "as the employer sets it", site: "glider.ai" },
  { key: "imocha", name: "iMocha", hosts: ["imocha.io"], re: /imocha/i, kind: "skills_test", format: "skills questions and coding tasks", typical: "as the employer sets it", site: "imocha.io" },
  { key: "mettl", name: "Mercer Mettl", hosts: ["mettl.com"], re: /mettl/i, kind: "skills_test", format: "aptitude, skills or coding sections, often proctored", typical: "as the employer sets it", site: "mettl.com" },
  { key: "eskill", name: "eSkill", hosts: ["eskill.com"], re: /eskill/i, kind: "skills_test", format: "multiple-choice and simulation questions on job skills", typical: "usually 20 to 60 minutes", site: "eskill.com" },
  { key: "indeed_assessments", name: "Indeed Assessments", hosts: ["indeed.com"], re: /indeed\.com\/(?:assessments|test)|assessments?\.indeed/i, kind: "skills_test", format: "multiple-choice skill tests", typical: "usually 10 to 20 minutes a test", site: "indeed.com" },
  { key: "talogy", name: "Talogy / PSI / cut-e", hosts: ["talogy.com", "cut-e.com", "psionline.com"], re: /talogy|cut-e|\bpsi (?:online|talent|services)\b/i, kind: "cognitive", format: "timed reasoning questions and a questionnaire about how you work", typical: "usually 20 to 45 minutes", site: "talogy.com" },
  { key: "aon", name: "Aon Assessment", hosts: ["aon.com", "assessment.aon.com"], re: /aon (?:assessment|hire)|aonhire/i, kind: "cognitive", format: "short timed reasoning tasks and a personality questionnaire", typical: "usually 30 to 60 minutes", site: "assessment.aon.com" },
  { key: "saville", name: "Saville Assessment", hosts: ["savilleassessment.com"], re: /saville/i, kind: "cognitive", format: "timed verbal, numerical and diagrammatic reasoning, and a work-style questionnaire", typical: "usually 20 to 45 minutes", site: "savilleassessment.com" },
  { key: "sova", name: "Sova", hosts: ["sovaassessment.com"], re: /\bsova\b|sovaassessment/i, kind: "cognitive", format: "reasoning items woven with situational and personality questions", typical: "usually 30 to 60 minutes", site: "sovaassessment.com" },
  { key: "thomas", name: "Thomas International", hosts: ["thomas.co", "thomasinternational.net"], re: /thomas international|thomas\.co\b/i, kind: "personality", format: "a behaviour questionnaire and sometimes a timed aptitude test", typical: "usually 8 to 20 minutes", site: "thomas.co" },
  { key: "berke", name: "Berke", hosts: ["berkeassessment.com"], re: /\bberke\b|berkeassessment/i, kind: "personality", format: "a personality questionnaire and a short problem-solving test", typical: "usually 30 to 40 minutes", site: "berkeassessment.com" },
  // --- more of what invitations name -------------------------------------
  { key: "hireflix", name: "Hireflix", hosts: ["hireflix.com"], re: /hireflix/i, kind: "video_interview", format: "a one-way video interview: questions on screen, answers on camera", typical: "as the employer sets it", site: "hireflix.com" },
  { key: "myinterview", name: "myInterview", hosts: ["myinterview.com"], re: /myinterview/i, kind: "video_interview", format: "a one-way video interview, answers recorded on camera or phone", typical: "as the employer sets it", site: "myinterview.com" },
  { key: "interviewstream", name: "interviewstream", hosts: ["interviewstream.com"], re: /interviewstream/i, kind: "video_interview", format: "a pre-recorded video interview", typical: "as the employer sets it", site: "interviewstream.com" },
  { key: "talview", name: "Talview", hosts: ["talview.com"], re: /talview/i, kind: "video_interview", format: "a recorded video interview, sometimes with a proctored test", typical: "as the employer sets it", site: "talview.com" },
  { key: "testdome", name: "TestDome", hosts: ["testdome.com"], re: /testdome/i, kind: "skills_test", format: "timed questions and small tasks on the job's skills", typical: "usually 20 to 60 minutes", site: "testdome.com" },
  { key: "adaface", name: "Adaface", hosts: ["adaface.com"], re: /adaface/i, kind: "skills_test", format: "a chat-style test of aptitude and job skills", typical: "usually 30 to 45 minutes", site: "adaface.com" },
  { key: "alooba", name: "Alooba", hosts: ["alooba.com"], re: /alooba/i, kind: "skills_test", format: "timed multiple-choice and practical questions", typical: "as the employer sets it", site: "alooba.com" },
  { key: "toggl_hire", name: "Toggl Hire", hosts: ["hire.toggl.com", "toggl.com"], re: /toggl hire|hire\.toggl/i, kind: "skills_test", format: "a short timed skills quiz", typical: "usually 15 to 30 minutes", site: "toggl.com" },
  { key: "testlify", name: "Testlify", hosts: ["testlify.com"], re: /testlify/i, kind: "skills_test", format: "timed skills questions chosen by the employer", typical: "as the employer sets it", site: "testlify.com" },
  { key: "xobin", name: "Xobin", hosts: ["xobin.com"], re: /xobin/i, kind: "skills_test", format: "timed skills and aptitude questions, often proctored", typical: "as the employer sets it", site: "xobin.com" },
  { key: "classmarker", name: "ClassMarker", hosts: ["classmarker.com"], re: /classmarker/i, kind: "skills_test", format: "an online quiz of the employer's own questions", typical: "as the employer sets it", site: "classmarker.com" },
  { key: "prove_it", name: "Prove It (Kenexa / SHL)", hosts: ["proveit.com", "proveit2.com", "kenexa.com"], re: /proveit|prove it!? (?:test|assessment|skills)|kenexa/i, kind: "skills_test", format: "skills simulations: typing, data entry, office software", typical: "usually 15 to 45 minutes a test", site: "shl.com" },
  { key: "typing_test", name: "a typing test", hosts: ["typingtest.com", "typing.com", "ratatype.com"], re: /typing ?test\.com|ratatype/i, kind: "skills_test", format: "a timed typing passage, scored on speed and accuracy", typical: "1 to 5 minutes", site: "typingtest.com" },
  { key: "devskiller", name: "DevSkiller", hosts: ["devskiller.com"], re: /devskiller/i, kind: "coding", format: "programming tasks in a real project, in a browser editor", typical: "usually 60 to 120 minutes", site: "devskiller.com" },
  { key: "hackerearth", name: "HackerEarth", hosts: ["hackerearth.com"], re: /hackerearth/i, kind: "coding", format: "timed programming and multiple-choice questions", typical: "usually 60 to 90 minutes", site: "hackerearth.com" },
  { key: "codingame", name: "CodinGame", hosts: ["codingame.com"], re: /codingame/i, kind: "coding", format: "timed programming exercises in a browser editor", typical: "usually 45 to 90 minutes", site: "codingame.com" },
  { key: "qualified", name: "Qualified", hosts: ["qualified.io"], re: /qualified\.io/i, kind: "coding", format: "programming tasks checked by tests", typical: "as the employer sets it", site: "qualified.io" },
  { key: "woven", name: "Woven", hosts: ["woventeams.com"], re: /woventeams|\bwoven (?:assessment|teams)/i, kind: "work_sample", format: "engineering work scenarios answered in writing and code", typical: "usually 90 to 120 minutes", site: "woventeams.com" },
  { key: "byteboard", name: "Byteboard", hosts: ["byteboard.dev"], re: /byteboard/i, kind: "work_sample", format: "a design document to comment on and a coding task from the same project", typical: "about 2 hours", site: "byteboard.dev" },
  { key: "bryq", name: "Bryq", hosts: ["bryq.com"], re: /\bbryq\b/i, kind: "cognitive", format: "reasoning questions and a personality questionnaire", typical: "usually 20 to 30 minutes", site: "bryq.com" },
  { key: "talentlens", name: "Pearson TalentLens (Watson-Glaser)", hosts: ["talentlens.com"], re: /talentlens|watson[- ]glaser|raven'?s/i, kind: "cognitive", format: "critical-thinking or reasoning questions", typical: "usually 30 to 40 minutes", site: "talentlens.com" },
  { key: "korn_ferry", name: "Korn Ferry", hosts: ["kornferry.com", "kfassessment.com"], re: /korn ?ferry|talent ?q\b/i, kind: "cognitive", format: "adaptive reasoning tests and a work-style questionnaire", typical: "usually 30 to 60 minutes", site: "kornferry.com" },
  { key: "prevue", name: "Prevue", hosts: ["prevuehr.com"], re: /prevue/i, kind: "cognitive", format: "abilities, interests and personality sections", typical: "usually 45 to 60 minutes", site: "prevuehr.com" },
  { key: "assessfirst", name: "AssessFirst", hosts: ["assessfirst.com"], re: /assessfirst/i, kind: "personality", format: "questionnaires on personality, motivation and reasoning", typical: "usually 30 to 40 minutes", site: "assessfirst.com" },
  { key: "mcquaig", name: "McQuaig", hosts: ["mcquaig.com"], re: /mcquaig/i, kind: "personality", format: "a word survey of how you work", typical: "usually 15 to 20 minutes", site: "mcquaig.com" },
  { key: "omnia", name: "Omnia", hosts: ["omniagroup.com"], re: /\bomnia (?:assessment|profile|group)/i, kind: "personality", format: "a checklist of adjectives", typical: "usually 10 to 15 minutes", site: "omniagroup.com" },
  { key: "birkman", name: "Birkman", hosts: ["birkman.com"], re: /birkman/i, kind: "personality", format: "a questionnaire about how you work and what you need", typical: "usually 30 to 45 minutes", site: "birkman.com" },
  { key: "gallup", name: "CliftonStrengths (Gallup)", hosts: ["gallup.com"], re: /cliftonstrengths|strengthsfinder|gallup (?:assessment|strengths)/i, kind: "personality", format: "paired statements to choose between, each timed", typical: "usually 30 to 45 minutes", site: "gallup.com" },
  { key: "disc", name: "DISC", hosts: ["discprofile.com", "tonyrobbins.com"], re: /\bdisc (?:assessment|profile|test)\b/i, kind: "personality", format: "statements to rank as most and least like you", typical: "usually 15 to 20 minutes", site: "discprofile.com" },
  // --- not tests: consent and identity, or the person's own referees ------
  { key: "checkr", name: "Checkr", hosts: ["checkr.com"], re: /checkr/i, kind: "background_check", format: "a background check you authorize yourself, with your own identity details", typical: "about 10 minutes to authorize", site: "checkr.com" },
  { key: "hireright", name: "HireRight", hosts: ["hireright.com"], re: /hireright/i, kind: "background_check", format: "a background check you authorize yourself, with your own identity details", typical: "about 15 to 30 minutes to fill in", site: "hireright.com" },
  { key: "sterling", name: "Sterling", hosts: ["sterlingcheck.com", "sterlingcheck.app"], re: /sterling ?check|sterling background/i, kind: "background_check", format: "a background check you authorize yourself, with your own identity details", typical: "about 15 to 30 minutes to fill in", site: "sterlingcheck.com" },
  { key: "first_advantage", name: "First Advantage", hosts: ["fadv.com"], re: /first advantage|\bfadv\b/i, kind: "background_check", format: "a background check you authorize yourself, with your own identity details", typical: "about 15 to 30 minutes to fill in", site: "fadv.com" },
  { key: "accurate", name: "Accurate Background", hosts: ["accurate.com", "accuratebackground.com"], re: /accurate background/i, kind: "background_check", format: "a background check you authorize yourself, with your own identity details", typical: "about 15 minutes to fill in", site: "accurate.com" },
  { key: "goodhire", name: "GoodHire", hosts: ["goodhire.com"], re: /goodhire/i, kind: "background_check", format: "a background check you authorize yourself, with your own identity details", typical: "about 10 minutes to authorize", site: "goodhire.com" },
  { key: "certn", name: "Certn", hosts: ["certn.co"], re: /\bcertn\b/i, kind: "background_check", format: "a background check you authorize yourself, with your own identity details", typical: "about 10 minutes to authorize", site: "certn.co" },
  { key: "skillsurvey", name: "SkillSurvey", hosts: ["skillsurvey.com"], re: /skillsurvey/i, kind: "reference_check", format: "you enter your referees, who are then sent a short survey", typical: "about 10 minutes to enter them", site: "skillsurvey.com" },
  { key: "checkster", name: "Checkster", hosts: ["checkster.com"], re: /checkster/i, kind: "reference_check", format: "you enter your referees, who are then sent a short survey", typical: "about 10 minutes to enter them", site: "checkster.com" },
  { key: "crosschq", name: "Crosschq", hosts: ["crosschq.com"], re: /crosschq/i, kind: "reference_check", format: "you enter your referees, who are then sent a short survey", typical: "about 10 minutes to enter them", site: "crosschq.com" },
  { key: "xref", name: "Xref", hosts: ["xref.com"], re: /\bxref\b/i, kind: "reference_check", format: "you enter your referees, who are then sent a short survey", typical: "about 10 minutes to enter them", site: "xref.com" },
];

const hostOf = (link: string | null | undefined): string | null => {
  try {
    return new URL(String(link ?? "")).hostname.toLowerCase();
  } catch {
    return null;
  }
};

/** Whether a host is, or is under, one of these. */
export const hostIn = (host: string | null | undefined, hosts: string[]): boolean => {
  const h = String(host ?? "").toLowerCase();
  return Boolean(h) && hosts.some((x) => h === x || h.endsWith(`.${x}`));
};

/**
 * The provider: by the link's host first (the surest), then by the sender's
 * address, then by name in the text. Null when none is known.
 */
export function providerOf(m: { link?: string | null; from?: string | null; text?: string | null }): Provider | null {
  const host = hostOf(m.link);
  if (host) {
    const hit = PROVIDERS.find((p) => hostIn(host, p.hosts));
    if (hit) return hit;
  }
  const sender = String(m.from ?? "").toLowerCase().match(/@([a-z0-9.-]+)/)?.[1] ?? null;
  if (sender) {
    const hit = PROVIDERS.find((p) => hostIn(sender, p.hosts) && p.key !== "indeed_assessments");
    if (hit) return hit;
  }
  const t = String(m.text ?? "");
  return PROVIDERS.find((p) => p.re.test(t)) ?? null;
}

/**
 * What kind of assessment it is. What the invitation says comes first (an
 * employer may use a video provider for a coding test); a known provider's
 * usual kind fills in where the words say only "assessment"; and a known
 * testing provider is never a factual questionnaire, however the invitation
 * words it ("complete the questionnaire on Traitify" is a personality test).
 */
export function testKindOf(text: string | null | undefined, provider: Provider | null, legacy?: AssessmentType | null): TestKind {
  const t = String(text ?? "").toLowerCase().replace(/\s+/g, " ");
  // Consent and identity, or referees: only where the message is asking for
  // it now, not where a footer mentions that an offer depends on one.
  if (provider?.kind === "background_check" || /(?:complete|authori[sz]e|consent to|submit|begin|start|initiate|finish)[^.]{0,60}background (?:check|screening|investigation)|background (?:check|screening|investigation) (?:authori[sz]ation|consent|disclosure|form|invitation|request|portal|is (?:ready|required|pending))/.test(t)) return "background_check";
  if (provider?.kind === "reference_check" || /(?:provide|submit|enter|add|send)[^.]{0,30}\b(?:your |the names of (?:your )?)?(?:\w+ )?(?:professional )?references\b|reference (?:check|survey|request|form)s? (?:is|are|has|have|for|invitation|required)|complete (?:your |the )?reference check/.test(t)) return "reference_check";
  if (/one[- ]way (?:video )?interview|recorded (?:video )?(?:interview|responses?|answers?)|video interview|on[- ]demand (?:video )?interview|record (?:your|a) (?:video|answers|responses)|asynchronous interview/.test(t)) return "video_interview";
  if (/coding (?:challenge|test|assessment|exercise|exam)|programming (?:test|challenge|assessment|exercise)|technical (?:assessment|screen|challenge)|code (?:challenge|test)|algorithm/.test(t)) return "coding";
  if (/take-?home|work sample|case study|written exercise|job simulation|sample task|assignment|practical (?:task|exercise)|portfolio (?:task|exercise)/.test(t)) return "work_sample";
  if (/personality|behaviou?ral (?:assessment|profile|survey|styles?)|work ?style|culture (?:fit|add) (?:assessment|survey)|temperament|strengths? (?:assessment|finder|profile)|\bdisc (?:assessment|profile)|motivation (?:questionnaire|assessment)|games?[- ]based/.test(t)) return "personality";
  if (/cognitive|aptitude|reasoning (?:test|assessment)|critical thinking|problem[- ]solving (?:test|assessment)|numerical|verbal reasoning|logical reasoning|general mental ability|\bgma\b|\biq\b/.test(t)) return "cognitive";
  if (/skills? (?:test|exam|assessment)|typing test|excel test|proficiency test|knowledge test|data entry test|situational judge?ment/.test(t)) return provider?.kind === "coding" ? "coding" : "skills_test";
  if (provider) return provider.kind;
  if (legacy === "screening_questionnaire") return "screening_questionnaire";
  if (legacy === "written_questions") return "written_questions";
  if (legacy === "recorded_interview") return "video_interview";
  if (legacy === "personality") return "personality";
  if (legacy === "skills_exam") return "skills_test";
  return "unknown";
}

// ----------------------------------------------------------------------------
// What the employer says, and where it was read
// ----------------------------------------------------------------------------

export type Stance = "permitted" | "prohibited" | "not stated";
export type Evidence = {
  about: "ai" | "delegation";
  stance: "permitted" | "prohibited";
  /** "invitation", or "provider_page" for the candidate page the link opens. */
  where: "invitation" | "provider_page";
  host: string | null;
  /** sha256 of the quoted words, as the first 16 hex characters. */
  hash: string;
  /** The employer's words, kept for the person alone; never printed. */
  quote: string;
  at: string;
};

/**
 * AI assistance, in the employer's own words. The older reader (aiPolicy)
 * first; then the plain "AI tools are permitted" it does not hear, still only
 * where the sentence names AI and says nothing against it.
 */
export function aiPermission(text: string | null | undefined): { stance: Stance; quote: string | null } {
  const sentences = String(text ?? "").replace(/\s+/g, " ").split(/(?<=[.!?])\s+/);
  const about = /\b(a\.?i\.?|artificial intelligence|chatgpt|gpt|copilot|generative|large language model|llm)\b/i;
  const no = /\b(?:not|never|no|cannot|can'?t|prohibit\w*|forbid\w*|disqualif\w*|banned|unauthori[sz]ed)\b/i;
  // Any sentence that names AI and says no to it, first: a prohibition anywhere wins.
  for (const s of sentences) if (about.test(s) && no.test(s)) return { stance: "prohibited", quote: s.trim().slice(0, 240) };
  const base = aiPolicy(text);
  if (base.stance !== "not stated") return base;
  // "expressly permits the use of AI assistance": the employer's permission in its own words (a "not" in the sentence was refused above).
  const yes = /\b(?:are|is) (?:permitted|allowed|welcome|acceptable)\b|\bmay be used\b|\bcan be used\b|\b(?:permits?|allows?) (?:the )?use of\b/i;
  for (const s of sentences) {
    if (about.test(s) && yes.test(s)) return { stance: "permitted", quote: s.trim().slice(0, 240) };
  }
  return base;
}

/** The two statements one text makes, each with its words (no hash yet). */
export function statementsIn(text: string | null | undefined): Array<{ about: "ai" | "delegation"; stance: "permitted" | "prohibited"; quote: string }> {
  const out: Array<{ about: "ai" | "delegation"; stance: "permitted" | "prohibited"; quote: string }> = [];
  const ai = aiPermission(text);
  if (ai.stance !== "not stated" && ai.quote) out.push({ about: "ai", stance: ai.stance, quote: ai.quote });
  const del = delegationPolicy(text);
  if (del.stance !== "not stated" && del.quote) out.push({ about: "delegation", stance: del.stance, quote: del.quote });
  return out;
}

/** sha256 of the words, normalised, as 16 hex characters. */
export async function quoteHash(quote: string): Promise<string> {
  const bytes = new TextEncoder().encode(String(quote ?? "").replace(/\s+/g, " ").trim().toLowerCase());
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 16);
}

/** The evidence one text gives, read at one place. */
export async function evidenceFrom(text: string | null | undefined, where: Evidence["where"], host: string | null, now: Date): Promise<Evidence[]> {
  const out: Evidence[] = [];
  for (const s of statementsIn(text)) out.push({ ...s, where, host, hash: await quoteHash(s.quote), at: now.toISOString() });
  return out;
}

/** Evidence kept once per statement: the same words at the same place are one. */
export function mergeEvidence(kept: unknown, more: Evidence[]): Evidence[] {
  const list = (Array.isArray(kept) ? kept : []).filter((e): e is Evidence => Boolean(e && typeof e === "object" && (e as Evidence).hash && (e as Evidence).about));
  for (const e of more) if (!list.some((k) => k.about === e.about && k.hash === e.hash && k.where === e.where)) list.push(e);
  return list.slice(0, 12);
}

/**
 * What all the evidence says on one question. A prohibition anywhere wins;
 * permission needs an express statement and none against it; silence is
 * "not stated", which is acted on as the person's own work.
 */
export function stanceOf(evidence: Evidence[], about: Evidence["about"]): Stance {
  const mine = evidence.filter((e) => e.about === about);
  if (mine.some((e) => e.stance === "prohibited")) return "prohibited";
  if (mine.some((e) => e.stance === "permitted")) return "permitted";
  return "not stated";
}

// ----------------------------------------------------------------------------
// Who does it
// ----------------------------------------------------------------------------

export type Executor = "person" | "form_engine" | "agent";
export type Decision = { executor: Executor; reason: string };

/** Kinds that are the person themselves on camera: never anyone else's, whatever is permitted. */
const ONLY_THEIRS: TestKind[] = ["video_interview"];
/** Tests of the person's own ability: theirs whatever is permitted (assessexec.mjs MEASURES_THEM). */
const MEASURES_ABILITY: TestKind[] = ["cognitive", "skills_test", "coding"];
/**
 * Done for the member unless the employer forbids it in writing (assessexec.mjs DELEGABLE): a written exercise, a work
 * sample, and a personality questionnaire, which is answered only from the member's own work style (workstyle.mjs;
 * without it on file, the lane hands it back to them: no_work_style).
 */
const DELEGABLE_KINDS: TestKind[] = ["work_sample", "written_questions", "personality"];
/** Not tests, and theirs for another reason: consent and identity details never typed for them; the names of their own referees. */
const THEIRS_BY_NATURE: Partial<Record<TestKind, string>> = { background_check: "consent_and_identity", reference_check: "their_referees" };

/**
 * Who completes it, and why. The person by default. The form engine for a
 * factual screening questionnaire with a link to open and nothing in writing
 * keeping it to the person. The agent never except where the employer
 * expressly permits BOTH AI assistance and delegated completion, for a kind
 * that does not measure the person themselves — and, while no agent that
 * takes tests exists in this program, even then it is the person's, said so
 * (`agentLive` is false everywhere it is called).
 */
export function executorFor(a: { test_kind: TestKind; link: string | null; ai: Stance; delegation: Stance; agentLive?: boolean }): Decision {
  if (a.test_kind === "screening_questionnaire") {
    if (a.delegation === "prohibited") return { executor: "person", reason: "delegation_prohibited" };
    if (a.ai === "prohibited") return { executor: "person", reason: "ai_prohibited" };
    if (!a.link) return { executor: "person", reason: "no_link" };
    return { executor: "form_engine", reason: "factual_form" };
  }
  if (THEIRS_BY_NATURE[a.test_kind]) return { executor: "person", reason: THEIRS_BY_NATURE[a.test_kind]! };
  if (ONLY_THEIRS.includes(a.test_kind)) return { executor: "person", reason: "measures_the_person" };
  if (a.delegation === "prohibited") return { executor: "person", reason: "delegation_prohibited" };
  if (a.ai === "prohibited") return { executor: "person", reason: "ai_prohibited" };
  // A test of the person's own ability (reasoning, a skill, coding) is theirs, whatever is permitted.
  if (MEASURES_ABILITY.includes(a.test_kind)) return { executor: "person", reason: "measures_the_person" };
  // A written exercise or a work sample: done for the member unless forbidden in writing (owner, 5 Dec 2026: "unless
  // the assessment says explicitly that tools or AI cannot be used").
  const delegable = DELEGABLE_KINDS.includes(a.test_kind);
  if (!delegable && a.delegation !== "permitted") return { executor: "person", reason: "delegation_not_stated" };
  if (!delegable && a.ai !== "permitted") return { executor: "person", reason: "ai_not_stated" };
  const both = a.delegation === "permitted" && a.ai === "permitted";
  if (a.agentLive !== true) return { executor: "person", reason: both ? "both_permitted_agent_not_live" : "agent_not_live" };
  return { executor: "agent", reason: both ? "both_permitted" : "not_prohibited" };
}

// ----------------------------------------------------------------------------
// The preparation brief
// ----------------------------------------------------------------------------

export type Brief = {
  what: string;
  format: string;
  time_limit: string | null;
  time_from: "invitation" | "provider" | null;
  due: string | null;
  yours: boolean;
  why_yours: string | null;
  employer_says: Array<{ about: "ai" | "delegation" | "instructions"; quote: string }>;
  steps: string[];
  provider_site: string | null;
};

const KIND_WORDS: Record<TestKind, string> = {
  screening_questionnaire: "a screening questionnaire of facts about you",
  skills_test: "a skills test",
  cognitive: "a cognitive (reasoning) test",
  personality: "a personality or work-style questionnaire",
  video_interview: "a recorded video interview",
  coding: "a coding assessment",
  work_sample: "a work sample (a task like the job's own)",
  written_questions: "written questions",
  background_check: "a background check to authorize",
  reference_check: "a reference check (your referees to enter)",
  unknown: "an assessment",
};

const REASON_WORDS: Record<string, string> = {
  measures_the_person: "it measures you yourself, so nobody else can do it",
  delegation_prohibited: "the employer says you must complete it yourself",
  ai_prohibited: "the employer rules out AI help",
  delegation_not_stated: "the employer does not say anyone else may complete it",
  ai_not_stated: "the employer does not say AI help is allowed",
  both_permitted_agent_not_live: "the employer allows help, but this program does not take tests",
  agent_not_live: "ApplyNow could not complete this one for you",
  member_not_authorized: "you turned off having written exercises completed for you",
  no_link: "it came without a link that can be opened for you",
  consent_and_identity: "it asks for your own consent and identity details, which are never entered for you",
  their_referees: "it asks for your referees, who are yours to name",
  form_stopped: "the form asked something nothing on file answers",
};

// ----------------------------------------------------------------------------
// The paused note (owner, 5 Dec 2026: "the bot needs to take any assessment, but if it says no AI tools, or it is a
// cognitive test, that is when it pauses, exits and emails the user")
// ----------------------------------------------------------------------------

/** Reasons, decided from the invitation alone, that an assessment is the member's: told at once. */
const PAUSED_AT_ONCE = new Set(["ai_prohibited", "delegation_prohibited", "measures_the_person", "consent_and_identity", "their_referees", "form_stopped"]);

/** Plain words for the reasons the lane hands one back for (assessexec.mjs planFor, assessrun.mjs). */
const PAUSED_WORDS: Record<string, string> = {
  proctored: "it is proctored (a camera watches the whole test), so it must be you",
  video_interview: "it is a video interview, so it must be you",
  sign_in_wall: "it needs you to sign in to the provider first",
  sensitive_question: "it asks something personal that is only ever answered by you",
  needs_their_answer: "it asks something nothing on file answers",
  model_gave_no_answer: "a written answer could not be prepared for it",
  could_not_fill: "the form could not be completed",
  outbound_held: "the form would send your answers to a site other than the employer's",
  inside_their_account: "it is inside your account on the employer's hiring site",
  member_not_authorized: "you have not given ApplyNow your consent to complete assessments for you",
  would_not_open: "its page would not open",
  human_check: "it shows a check that only a person may complete",
  verification_code: "it asks for a code sent to you, which only you can enter",
  no_work_style: "it is a personality questionnaire, and ApplyNow answers those only the way you describe yourself. Add your work style in Profile, Standing answers (about two minutes) and ApplyNow will answer these for you",
  deck_unmatched: "one of its cards could not be matched to how you describe yourself",
  deck_stuck: "its cards stopped moving on",
  deck_not_found: "its cards could not be read",
  deck_card_unreadable: "its cards could not be read",
  deck_click_failed: "its answer buttons could not be pressed",
  deck_too_long: "it was much longer than a personality questionnaire usually is",
  no_account_for_site: "it needs a sign-in ApplyNow has no account for",
  sign_in_refused: "the sign-in ApplyNow has for this site was refused",
};

/** Why an assessment is paused for the member, or null where ApplyNow is still to attempt it. Pure. */
export function pausedReason(decisionReason: string, laneHandoff: { reason?: unknown } | null | undefined): string | null {
  const lane = laneHandoff && typeof laneHandoff === "object" ? String(laneHandoff.reason ?? "") : "";
  if (lane) return lane;
  return PAUSED_AT_ONCE.has(decisionReason) ? decisionReason : null;
}

/** The reason in words for the member. Pure. */
export function pausedWords(reason: string): string {
  const r = String(reason ?? "");
  if (/^timed_/.test(r)) return `it is timed, and ${pausedWords(r.slice(6))}`;
  return REASON_WORDS[r] ?? PAUSED_WORDS[r] ?? "ApplyNow could not finish it for you";
}

/** The one note that says an assessment was paused for the member: what, why, by when, where, and how to prepare. Pure. */
export function pausedNote(p: { what: string; reason: string; company?: string | null; title?: string | null; provider?: string | null; due_text?: string | null; time_limit?: string | null; link?: string | null; steps?: string[] }): { subject: string; body: string } {
  const forWhat = p.company ? ` for ${p.title ? `${p.title} at ` : ""}${p.company}` : "";
  const subject = `ApplyNow paused an assessment for you${p.company ? ` (${p.company})` : p.provider ? ` (${p.provider})` : ""}`.slice(0, 160);
  const body = [
    `ApplyNow checked ${p.what}${forWhat} and paused it: ${pausedWords(p.reason)}.`,
    p.due_text ? `It is due ${p.due_text}.` : null,
    p.time_limit ? `It takes ${p.time_limit}.` : null,
    p.link ? `Open it here: ${p.link}` : "The link is in the invitation email.",
    ...(p.steps ?? []).map((s) => `- ${s}`),
    "Nothing was submitted for you. Once it is done, ApplyNow carries on with that application by itself.",
  ]
    .filter(Boolean)
    .join("\n\n");
  return { subject, body };
}

/** The time an invitation gives, in its own words: "45 minutes", "about an hour". */
export function statedTimeLimit(text: string | null | undefined): string | null {
  const t = String(text ?? "").replace(/\s+/g, " ");
  const m =
    t.match(/\b(?:takes?|last(?:s)?|allow|approximately|about|around|up to|within|time limit(?: of| is)?:?|timed(?: at)?|you (?:will )?have)\s+((?:approximately |about |around |up to )?\d{1,3}(?:\s*(?:-|to)\s*\d{1,3})?\s*(?:minutes?|mins?|hours?|hrs?))\b/i) ??
    t.match(/\b(\d{1,3}(?:\s*(?:-|to)\s*\d{1,3})?)[- ](minutes?|mins?|hours?)[- ](?:long |timed )?(?:assessment|test|questionnaire|interview|exercise|challenge|session)\b/i);
  if (!m) return null;
  const said = (m[2] ? `${m[1]} ${m[2]}` : m[1]!).trim();
  // "a 45-minute test" is 45 minutes.
  return said.replace(/\b(minute|min|hour|hr)s?$/i, (u) => (/^h/i.test(u) ? "hours" : "minutes")).replace(/^1 hours$/, "1 hour").slice(0, 40);
}

/** Sentences of the invitation that say how to take it (a webcam, one sitting, a calculator). */
export function instructionsIn(text: string | null | undefined): string[] {
  const out: string[] = [];
  for (const s of String(text ?? "").replace(/\s+/g, " ").split(/(?<=[.!?])\s+/)) {
    if (s.length < 20 || s.length > 260) continue;
    if (!/\b(webcam|camera|microphone|one sitting|uninterrupted|quiet|calculator|chrome|browser|desktop|laptop|mobile|retake|practice|time limit|timed|cannot be paused|can'?t be paused|proctor)/i.test(s)) continue;
    if (/https?:\/\/|unsubscribe|privacy policy/i.test(s)) continue;
    out.push(s.trim());
    if (out.length >= 4) break;
  }
  return out;
}

/**
 * A short brief for the person: what it is, its format, how long it takes
 * (the invitation's word first, the provider's usual otherwise, and which),
 * what the employer says, when it is due, and why it is theirs.
 */
export function briefFor(a: {
  provider: Provider | null;
  test_kind: TestKind;
  text: string | null | undefined;
  due_text?: string | null;
  due_at?: string | null;
  decision: Decision;
  evidence: Evidence[];
}): Brief {
  const stated = statedTimeLimit(a.text);
  const says: Brief["employer_says"] = [];
  for (const e of a.evidence) if (!says.some((s) => s.quote === e.quote)) says.push({ about: e.about, quote: e.quote });
  for (const q of instructionsIn(a.text)) if (!says.some((s) => s.quote === q)) says.push({ about: "instructions", quote: q });
  const yours = a.decision.executor === "person";
  const steps: string[] = [];
  if (yours) {
    if (a.test_kind === "video_interview") steps.push("A quiet room, the camera at eye level and light on your face.", "Three stories from your own work ready: a problem solved, a difficult person, something improved.");
    else if (a.test_kind === "coding") steps.push("Read the rules on outside help before starting; they differ by employer.", "Five minutes in the provider's practice editor first.");
    else if (a.test_kind === "cognitive") steps.push("Paper and a pen; a calculator only if the instructions allow one.", "Pace over perfection: a guess costs less than a stall.");
    else if (a.test_kind === "personality") steps.push("There are no right answers; answer as you are at work, consistently.");
    else if (a.test_kind === "skills_test") steps.push("The posting's requirements are the syllabus: read it once more first.");
    else if (a.test_kind === "work_sample") steps.push("Do it as the job would have it done; keep to the time they suggest.");
    else if (a.test_kind === "background_check") steps.push("Have your addresses for the last seven years and your identity document to hand.", "Read what you are consenting to before you sign; it is yours to give.");
    else if (a.test_kind === "reference_check") steps.push("Ask your referees first, and have their current email addresses and phone numbers.");
    if (a.test_kind !== "background_check" && a.test_kind !== "reference_check") steps.push("Start only when you have the full time free; most cannot be paused.");
  }
  return {
    what: a.provider ? `${KIND_WORDS[a.test_kind]} on ${a.provider.name}` : KIND_WORDS[a.test_kind],
    format: a.provider?.format ?? (a.test_kind === "screening_questionnaire" ? "questions about your availability, eligibility and experience" : "as the invitation describes it"),
    time_limit: stated ?? a.provider?.typical ?? null,
    time_from: stated ? "invitation" : a.provider ? "provider" : null,
    due: a.due_text ?? (a.due_at ? a.due_at.slice(0, 10) : null),
    yours,
    why_yours: yours ? REASON_WORDS[a.decision.reason] ?? null : null,
    employer_says: says.slice(0, 6),
    steps: steps.slice(0, 4),
    provider_site: a.provider?.site ?? null,
  };
}

// ----------------------------------------------------------------------------
// The candidate page, deadlines, completion, resumption
// ----------------------------------------------------------------------------

export type PageStatus = "completed" | "expired" | "login" | "open" | "unreadable";

/**
 * What a candidate page says of itself, read as plain text (no script run,
 * nothing pressed). "unreadable" for a page that draws itself with script
 * and says nothing without it, which most do.
 */
export function pageStatus(text: string | null | undefined): PageStatus {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  if (t.length < 40) return "unreadable";
  if (/\b(?:you have already (?:completed|submitted|taken)|(?:this|the|your) (?:assessment|test|interview|questionnaire|invitation) (?:has|have) (?:already )?been (?:completed|submitted)|already (?:been )?completed|thank you for completing|you(?:'ve| have) completed (?:this|the|your))\b/i.test(t)) return "completed";
  if (/\b(?:(?:link|invitation|assessment|test) (?:has )?expired|no longer (?:valid|available|active)|deadline has passed|invitation is (?:no longer|not) valid)\b/i.test(t)) return "expired";
  if (/\b(?:sign in|log in|login|password)\b/i.test(t) && t.length < 1500) return "login";
  if (/javascript (?:is )?(?:required|disabled)|enable javascript|you need to enable/i.test(t) && t.length < 1500) return "unreadable";
  return "open";
}

/**
 * The reminder three days ahead: only for one the person does, open, due
 * between one and three days from now, invited more than a day ago (the
 * invitation's own notice is fresh enough), and not already sent. The last
 * day's reminder is assessment.ts reminderWanted, as before.
 */
export function earlyReminderWanted(a: { status: string; executor?: string | null; due_at: string | null; invited_at?: string | null; early_reminded_at?: string | null; reminded_at?: string | null }, now: Date): boolean {
  if (a.status !== "invited" || a.early_reminded_at || a.reminded_at || !a.due_at) return false;
  if ((a.executor ?? "person") !== "person") return false;
  const left = Date.parse(a.due_at) - now.getTime();
  const age = now.getTime() - Date.parse(a.invited_at ?? "");
  return left > 24 * 3_600_000 && left <= 72 * 3_600_000 && age > 24 * 3_600_000;
}

/**
 * The reminder in the last three hours: only for one the person does, still
 * open, due within three hours and not past, invited more than three hours
 * ago, and not within two hours of the last day's reminder.
 */
export function finalReminderWanted(a: { status: string; executor?: string | null; due_at: string | null; invited_at?: string | null; reminded_at?: string | null; final_reminded_at?: string | null }, now: Date): boolean {
  if ((a.status !== "invited" && a.status !== "reminded") || a.final_reminded_at || !a.due_at) return false;
  if ((a.executor ?? "person") !== "person") return false;
  const left = Date.parse(a.due_at) - now.getTime();
  const age = now.getTime() - Date.parse(a.invited_at ?? "");
  const sinceLast = a.reminded_at ? now.getTime() - Date.parse(a.reminded_at) : Infinity;
  return left > 0 && left <= 3 * 3_600_000 && age > 3 * 3_600_000 && sinceLast > 2 * 3_600_000;
}

/**
 * Where the invitation states no deadline, a note that it is still open:
 * the first two days after the invitation, the second five days after, and
 * no more. Only for one the person does, open, invited within fourteen days.
 * Returns which note is due (1 or 2), or 0.
 */
export function nudgeWanted(a: { status: string; executor?: string | null; due_at: string | null; invited_at?: string | null; nudges?: number | null; nudged_at?: string | null }, now: Date): 0 | 1 | 2 {
  if (a.status !== "invited" || a.due_at) return 0;
  if ((a.executor ?? "person") !== "person") return 0;
  const age = now.getTime() - Date.parse(a.invited_at ?? "");
  if (!Number.isFinite(age) || age > 14 * 86_400_000) return 0;
  const sent = Math.max(0, Math.round(Number(a.nudges) || 0));
  // The first note only while it is still the first two to five days: an
  // older one left open (the backlog when notices are switched on) gets none.
  if (sent === 0 && age >= 48 * 3_600_000 && age < 120 * 3_600_000) return 1;
  if (sent === 1 && age >= 120 * 3_600_000 && now.getTime() - Date.parse(a.nudged_at ?? "") >= 48 * 3_600_000) return 2;
  return 0;
}

/**
 * Whether the application waiting on this assessment may be put back in the
 * queue: it stopped at the employer's assessment step, was never pressed,
 * holds nothing uncertain. The database's own guards (submit_guard,
 * send_hold) refuse the rest whatever this says.
 */
export function resumable(job: { status?: string | null; help_reason?: string | null; submitted_at?: string | null; send_hold?: string | null } | null | undefined): boolean {
  return Boolean(job && job.status === "needs_help" && job.help_reason === "assessment" && !job.submitted_at && !job.send_hold);
}

/**
 * Whether the form engine's job for a questionnaire shows it sent: applied,
 * with Submit pressed on the record. Unconfirmed or held is not done and is
 * never sent again from here.
 */
export function formSent(job: { status?: string | null; submitted_at?: string | null; send_hold?: string | null; help_reason?: string | null } | null | undefined): "sent" | "stopped" | "uncertain" | "waiting" {
  if (!job) return "waiting";
  if (job.send_hold || job.help_reason === "unconfirmed" || job.help_reason === "interrupted") return "uncertain";
  if (job.status === "applied") return "sent";
  if (job.status === "needs_help" || job.status === "failed" || job.status === "skipped") return "stopped";
  return "waiting";
}

/** The permission pair as one word for counting: "ai/delegation". */
export const permissionPair = (ai: string | null | undefined, delegation: string | null | undefined) => `${ai ?? "not stated"}/${delegation ?? "not stated"}`;
