// ============================================================================
// schedlink.ts — an employer's scheduling link: whose page it opens, and
// what kind of page that is.
//
// An invitation that says "pick a time here" is answered by picking one, and
// only on the page the link opens. Which page that is decides what can be
// done about it:
//
//   public_form        a plain booking page anyone holding the link can use:
//                      choose a time, give a name and an email address,
//                      confirm. No account, nothing to sign in to.
//   candidate_token    a page made for this one candidate by the employer's
//                      hiring system: the link itself is the key.
//   candidate_account  a task inside the candidate's own account on the
//                      employer's hiring system: it needs their sign-in.
//   conversation       not a page at all: a chat or text exchange with the
//                      employer's assistant.
//
// What this program does with each is fixed here and nowhere else:
//
//   design "form_engine"  the booking flow (booklink.mjs) is designed for
//                         this kind of page. It is OFF as shipped and no
//                         provider is on the runner's allow-list: the person
//                         is told at once and picks themselves, exactly as
//                         for the rest.
//   design "notice_only"  never opened for the person. The immediate notice
//                         carries the link; they pick.
//
// A sign-in is never made for the person, a human check is never got round,
// and a chat is never held in their name: those kinds are notice_only
// whatever is switched on. The notes say what public sources say of each
// provider (docs/COMMS.md has the references); each is to be confirmed by
// the owner before its provider goes on the allow-list.
//
// Pure, and importable by the reporters as it is (relative imports only).
// ============================================================================

export type SchedFlow = "public_form" | "candidate_token" | "candidate_account" | "conversation";

export type SchedProvider = {
  key: string;
  name: string;
  flow: SchedFlow;
  design: "form_engine" | "notice_only";
  /** Why, in one line the settings page can show. */
  note: string;
};

type Rule = SchedProvider & {
  /** The host is, or is under, one of these. */
  hosts: string[];
  /** And, where given, the path reads like a scheduling page (the host too, with `hostToo`). */
  path?: RegExp;
  hostToo?: boolean;
};

// A path that reads like a scheduling page on a hiring system's own host.
const SCHED_PATH = /\b(?:schedul|book|interview-?slot|self-?schedule)/i;

const RULES: Rule[] = [
  // --- plain public booking pages -----------------------------------------
  { key: "calendly", name: "Calendly", hosts: ["calendly.com"], flow: "public_form", design: "form_engine",
    note: "A public booking page: a time, a name and an email. Its acceptable-use policy limits automated access, so it stays off the allow-list until the owner decides." },
  { key: "cal_com", name: "Cal.com", hosts: ["cal.com"], flow: "public_form", design: "form_engine",
    note: "A public booking page: a time, a name and an email." },
  { key: "ms_bookings", name: "Microsoft Bookings", hosts: ["bookings.cloud.microsoft", "book.ms"], flow: "public_form", design: "form_engine",
    note: "A shared booking page is public; a personal one may ask for a Microsoft sign-in, where the flow stops for the person." },
  { key: "ms_bookings", name: "Microsoft Bookings", hosts: ["outlook.office365.com", "outlook.office.com"], path: /\/(?:book|bookings|bookwithme|owa\/calendar\/[^/]+\/bookings)\b/i, flow: "public_form", design: "form_engine",
    note: "A shared booking page is public; a personal one may ask for a Microsoft sign-in, where the flow stops for the person." },
  { key: "google_appointments", name: "Google Calendar appointment schedule", hosts: ["calendar.app.google"], flow: "public_form", design: "form_engine",
    note: "A public booking page. Where the owner of the page requires email verification, the flow stops for the person." },
  { key: "google_appointments", name: "Google Calendar appointment schedule", hosts: ["calendar.google.com"], path: /\/appointments\b/i, flow: "public_form", design: "form_engine",
    note: "A public booking page. Where the owner of the page requires email verification, the flow stops for the person." },
  { key: "savvycal", name: "SavvyCal", hosts: ["savvycal.com"], flow: "public_form", design: "notice_only", note: "A public booking page; its layout is not one the booking flow is designed for." },
  { key: "youcanbookme", name: "YouCanBookMe", hosts: ["youcanbook.me"], flow: "public_form", design: "notice_only", note: "A public booking page; its layout is not one the booking flow is designed for." },
  { key: "hubspot_meetings", name: "HubSpot Meetings", hosts: ["hubspot.com"], path: /meetings/i, hostToo: true, flow: "public_form", design: "notice_only", note: "A public booking page; its layout is not one the booking flow is designed for." },
  { key: "acuity", name: "Acuity Scheduling", hosts: ["acuityscheduling.com", "as.me"], flow: "public_form", design: "notice_only", note: "A public booking page; its layout is not one the booking flow is designed for." },
  { key: "oncehub", name: "OnceHub", hosts: ["oncehub.com", "scheduleonce.com"], flow: "public_form", design: "notice_only", note: "A public booking page; its layout is not one the booking flow is designed for." },
  { key: "chilipiper", name: "Chili Piper", hosts: ["chilipiper.com"], flow: "public_form", design: "notice_only", note: "A public booking page; its layout is not one the booking flow is designed for." },
  { key: "zcal", name: "zcal", hosts: ["zcal.co"], flow: "public_form", design: "notice_only", note: "A public booking page; its layout is not one the booking flow is designed for." },
  { key: "tidycal", name: "TidyCal", hosts: ["tidycal.com"], flow: "public_form", design: "notice_only", note: "A public booking page; its layout is not one the booking flow is designed for." },
  { key: "zoho_bookings", name: "Zoho Bookings", hosts: ["zohobookings.com", "zohobookings.eu"], flow: "public_form", design: "notice_only", note: "A public booking page; its layout is not one the booking flow is designed for." },
  { key: "doodle", name: "Doodle", hosts: ["doodle.com"], path: /\/(?:bp|meeting|booking|mm)\b/i, flow: "public_form", design: "notice_only", note: "A booking or poll page; its layout is not one the booking flow is designed for." },
  { key: "setmore", name: "Setmore", hosts: ["setmore.com"], flow: "public_form", design: "notice_only", note: "A public booking page; its layout is not one the booking flow is designed for." },
  { key: "koalendar", name: "Koalendar", hosts: ["koalendar.com"], flow: "public_form", design: "notice_only", note: "A public booking page; its layout is not one the booking flow is designed for." },
  // --- a page made for this one candidate ---------------------------------
  { key: "goodtime", name: "GoodTime", hosts: ["goodtime.io"], flow: "candidate_token", design: "notice_only", note: "A page the employer's scheduling system made for you alone; you pick on it." },
  { key: "modernloop", name: "ModernLoop", hosts: ["modernloop.io"], flow: "candidate_token", design: "notice_only", note: "A page the employer's scheduling system made for you alone; you pick on it." },
  { key: "hirevue_scheduling", name: "HireVue scheduling", hosts: ["hirevue.com", "hirevue.app"], path: SCHED_PATH, flow: "candidate_token", design: "notice_only", note: "A page the employer's interview system made for you alone; you pick on it." },
  { key: "greenhouse", name: "Greenhouse", hosts: ["greenhouse.io"], path: /\b(?:schedul|book|availability|interview-?slot|self-?schedule)/i, flow: "candidate_token", design: "notice_only", note: "A page the employer's hiring system made for you alone; you pick on it." },
  { key: "lever", name: "Lever", hosts: ["lever.co"], path: SCHED_PATH, flow: "candidate_token", design: "notice_only", note: "A page the employer's hiring system made for you alone; you pick on it." },
  { key: "ashby", name: "Ashby", hosts: ["ashbyhq.com"], path: SCHED_PATH, flow: "candidate_token", design: "notice_only", note: "A page the employer's hiring system made for you alone; you pick on it." },
  { key: "smartrecruiters", name: "SmartRecruiters", hosts: ["smartrecruiters.com"], path: SCHED_PATH, flow: "candidate_token", design: "notice_only", note: "A page the employer's hiring system made for you alone; you pick on it." },
  { key: "icims", name: "iCIMS self-scheduling", hosts: ["icims.com"], path: SCHED_PATH, flow: "candidate_token", design: "notice_only", note: "The employer's hiring system; whether it asks you to sign in differs by employer, so you pick on it." },
  { key: "workable", name: "Workable", hosts: ["workable.com"], path: SCHED_PATH, flow: "candidate_token", design: "notice_only", note: "A page the employer's hiring system made for you alone; you pick on it." },
  { key: "jobvite", name: "Jobvite", hosts: ["jobvite.com"], path: SCHED_PATH, flow: "candidate_token", design: "notice_only", note: "A page the employer's hiring system made for you alone; you pick on it." },
  { key: "bamboohr", name: "BambooHR", hosts: ["bamboohr.com"], path: SCHED_PATH, flow: "candidate_token", design: "notice_only", note: "A page the employer's hiring system made for you alone; you pick on it." },
  // --- inside the candidate's own account ---------------------------------
  { key: "workday", name: "Workday self-scheduling", hosts: ["myworkdayjobs.com", "myworkday.com", "myworkdaysite.com"], path: SCHED_PATH, flow: "candidate_account", design: "notice_only", note: "A task in your own candidate account: it needs your sign-in, which is never made for you." },
  // --- a conversation ------------------------------------------------------
  { key: "paradox", name: "Paradox (Olivia)", hosts: ["paradox.ai"], flow: "conversation", design: "notice_only", note: "A chat with the employer's assistant: nobody chats in your name; you answer it." },
];

/** The providers, one entry a key, for a settings page to list. */
export const SCHED_PROVIDERS: SchedProvider[] = RULES.filter((r, i) => RULES.findIndex((x) => x.key === r.key) === i).map(({ key, name, flow, design, note }) => ({ key, name, flow, design, note }));

const URL_RE = /https?:\/\/[^\s<>"')\]]+/gi;
const under = (host: string, base: string) => host === base || host.endsWith(`.${base}`);

/** The provider a link belongs to, or null where it is not a scheduling page this knows. */
export function schedProviderOf(link: string | null | undefined): SchedProvider | null {
  let u: URL;
  try {
    u = new URL(String(link ?? ""));
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol)) return null;
  const host = u.hostname.toLowerCase();
  for (const r of RULES) {
    if (!r.hosts.some((h) => under(host, h))) continue;
    if (r.path && !r.path.test(r.hostToo ? host + u.pathname : u.pathname)) continue;
    return { key: r.key, name: r.name, flow: r.flow, design: r.design, note: r.note };
  }
  return null;
}

export type SchedLink = { url: string; provider: SchedProvider };

/** The first scheduling link in a text, with whose page it is; null where there is none. */
export function schedulingLink(text: string | null | undefined): SchedLink | null {
  for (const raw of String(text ?? "").match(URL_RE) ?? []) {
    const url = raw.replace(/[.,;:!?]+$/, "");
    const provider = schedProviderOf(url);
    if (provider) return { url, provider };
  }
  return null;
}

/**
 * Whether the booking flow is designed for this provider at all. This is
 * the design's own limit; whether anything runs is the runner's allow-list
 * and the person's two switches (booklink.mjs), all off as shipped.
 */
export const designedFor = (p: SchedProvider | null | undefined): boolean => Boolean(p && p.flow === "public_form" && p.design === "form_engine");
