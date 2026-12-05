// The words ApplyNow says about itself, in one place, exactly as the owner
// approved them (docs/genesis/coord-lovable.md sections 4 to 7). Pages render
// these; brand.test.ts holds them to the approved text so a later edit cannot
// drift into a claim nobody measured.

/** The engineering signature, shown in small type on the login, welcome, introduction, footer and About. */
export const SIGNATURE = "Powered by Powerhouse-grade technology.";

/** The Beta sheet's words. */
export const BETA_TEXT =
  "This app is currently in beta testing. Some bugs may occur. If you experience an issue, please let us know.";

export type TechStatus = "Live" | "Optional" | "Experimental" | "Waiting on a partner";

export type Technology = {
  key: string;
  title: string;
  /** One plain sentence. */
  description: string;
  /** A measured fact where one exists; never an estimate. */
  fact?: string;
  status: TechStatus;
};

/** The technology catalog on About ApplyNow, in the brief's order. Measured facts only. */
export const TECHNOLOGIES: readonly Technology[] = [
  {
    key: "engine",
    title: "Autonomous Application Engine",
    description: "Applies on employers' own application systems, remotely.",
    status: "Live",
  },
  {
    key: "eligible",
    title: "Eligible Roles Intelligence",
    description: "Finds careers your background qualifies you for.",
    status: "Live",
  },
  {
    key: "qzero",
    title: "Question Zero",
    description: "One answer, reused everywhere.",
    fact: "166 tested question cases, 0 wrong answers.",
    status: "Live",
  },
  {
    key: "resume",
    title: "Resume Intelligence",
    description: "Tailored, truthful resumes.",
    fact: "In testing, unsupported claims went from 16 to 0 and the posting's essential requirements placed in the resume's top third rose from 52% to 79% (internal benchmark, 68 fictional pairs); 12 of 12 tailored applications confirmed by the employer.",
    status: "Live",
  },
  {
    key: "forms",
    title: "Universal Form Intelligence",
    description: "Reads and fills unfamiliar application forms.",
    status: "Live",
  },
  {
    key: "nexus",
    title: "NEXUS Connected Intelligence",
    description: "Optional bring-your-own AI, with spending limits and a free fallback.",
    status: "Optional",
  },
  {
    key: "shared",
    title: "Shared Employer Intelligence",
    description:
      "Learns each employer's official job board once, for everyone, with nothing personal.",
    status: "Live",
  },
  {
    key: "discovery",
    title: "Continuous Discovery",
    description: "Thousands of employer job boards read continuously.",
    fact: "8,690 boards in its seed list.",
    status: "Live",
  },
  {
    key: "assess",
    title: "Assessment Intelligence",
    description: "Sorts assessments from simple questionnaires and handles what it may.",
    status: "Live",
  },
  {
    key: "comms",
    title: "Communications Intelligence",
    description: "Reads employer replies and coordinates interviews; phone calls optional.",
    status: "Optional",
  },
  {
    key: "chatgpt",
    title: "ChatGPT plan connection",
    description: "Use your ChatGPT plan with ApplyNow, once OpenAI approves the connection.",
    status: "Waiting on a partner",
  },
];

/** The heritage paragraph on About ApplyNow. No comparison figure is shown: none was measured. */
export const HERITAGE =
  "ApplyNow builds on Powerhouse and Advanced DM Bot, our earlier automation work. Where those systems automated conversations, ApplyNow automates the whole path to a job: discovery, applications, employer replies and interviews.";

export type IntroCard = { key: string; title: string; body: string };

/**
 * The introduction's first card, shown before the sign-up form (the owner's
 * words, 5 Dec 2026): the welcome, what ApplyNow is, and a smaller credit line.
 */
export const INTRO_WELCOME = {
  key: "welcome",
  title: "Welcome to ApplyNow",
  body: "ApplyNow is an advanced bot that is designed to beat the job market, tailor your resume and submit applications for you",
  credit:
    "Designed and engineered entirely by Thomas DeLuca, Powered by Powerhouse-Grade technology",
} as const;

/** The post-onboarding introduction: one idea per card (brief section 6). */
export const INTRO_CARDS: readonly IntroCard[] = [
  {
    key: "applies",
    title: "ApplyNow applies for you",
    body: "It finds roles, tailors your resume truthfully and submits applications.",
  },
  {
    key: "servers",
    title: "It keeps working when you close the website",
    body: "Everything runs on ApplyNow's servers, so your search continues while you get on with your day.",
  },
  {
    key: "eligible",
    title: "Eligible Roles",
    body: "Beyond the jobs you ask for, it finds the jobs your background qualifies you for. You approve them first.",
  },
  {
    key: "resume",
    title: "Resume Intelligence",
    body: "One truthful resume, tailored to each posting. It never invents experience.",
  },
  {
    key: "qzero",
    title: "Question Zero",
    body: "Answer common application questions once. ApplyNow reuses your answers and never guesses legal or personal ones.",
  },
  {
    key: "messages",
    title: "Employer messages and interviews",
    body: "It reads replies, flags interview requests and keeps your calendar honest.",
  },
  {
    key: "connected",
    title: "Connected Intelligence (optional)",
    body: "Bring your own AI key for extra help, always within the limit you set.",
  },
  {
    key: "start",
    title: "Press START when you are ready",
    body: "You can stop at any time.",
  },
];
