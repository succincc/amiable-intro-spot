# Genesis: Lovable consumer experience brief (design, navigation, branding, catalog, beta)

This is the frame for the whole redesign. The feature sections (Eligible Roles and onboarding, assessments, the Home data,
Connected Intelligence, Report a Problem) come from the agents' files and are pasted after this one. Every number shown
to members must come from a server function; never invent data.

## 1. Visual identity

> Redesign the consumer interface as an elegant, premium, iOS-inspired product.
> - Background: a deep gradient from midnight #07152F into deep blue #123C76, lightening toward ocean blue #397CC4 at the
>   lower edge. Accent light blue #8EBCEE; text and highlights on ice blue #EAF3FF. Treat the palette as guidance: meet
>   WCAG AA contrast everywhere (4.5:1 body text, 3:1 large text and controls).
> - Surfaces: refined glass cards (semi-transparent fill, subtle backdrop blur, 1px light border, soft shadow). No gradients
>   inside individual components.
> - Typography: one clean sans family, a clear scale (title, section, body, caption), generous line height.
> - Spacing: an 8px grid, generous and consistent padding.
> - Icons: Lucide only. No decorative emojis anywhere.
> - Motion: short, restrained transitions (150–250 ms); respect prefers-reduced-motion.
> - One component set for buttons, cards, dialogs, inputs, toggles and tabs, used everywhere.
> - Every screen has accessible loading, empty, error and success states, written in plain language.
> - Mobile first; excellent at 375px wide and on desktop; no horizontal scroll.
> - No admin-dashboard clutter on member pages.

## 2. Navigation

> Primary navigation (bottom bar on mobile, side rail on desktop): Home, Applications, Inbox, Interviews, Profile,
> Settings. Remove Questions and More from the primary bar.
> - "Needs your attention" lives on Home: one list combining open questions ("Confirm these once" first), assessments
>   that need the member personally, sign-ins, and interview replies. Each row says what to do and takes the member there.
> - The Questions page stays reachable from "Needs your attention" and from Profile → "Answers on file".
> - Owner-only administration (diagnostics, rounds, CI, queues, member approvals) moves to Settings → Administration,
>   visible only to the owner (use the existing owner check). Members never see engine terms (lanes, CI, resolver,
>   queue ids, adapters).
> - Every visible control leads somewhere real. Remove any button or integration that cannot be connected.

## 3. Home

> Home answers "what is ApplyNow doing for me?" within seconds:
> 1. A large START / STOP control with the status in words ("Running: applying for you" / "Stopped: nothing is being
>    sent"). Status shows only loaded data ("…" while loading; "Status unknown — Retry" on error).
> 2. Setup readiness (if onboarding or "Confirm these once" is incomplete): one line and a Continue button.
> 3. Needs your attention (count + the top three items).
> 4. Applications, Interviews and Offers as three summary tiles.
> 5. Charts (see the Home data section) with Today / Last 7 days / Last 30 days / All time filters.
> 6. Recent activity in plain sentences ("Applied to Data Analyst at employer — confirmed by e-mail").
> 7. Footer: "Powered by Powerhouse-grade technology." and a link to About ApplyNow.
> Never call an attempt or an unconfirmed submission an application; show "sent, awaiting confirmation" separately.

## 4. Branding: the Powerhouse signature

> Show exactly "Powered by Powerhouse-grade technology." in small, refined type on: the login screen, the welcome screen,
> the post-onboarding introduction, the dashboard footer and About ApplyNow. ApplyNow is the product name everywhere;
> Powerhouse-grade technology is its engineering signature.

## 5. Beta indicator

> Next to the ApplyNow wordmark, a small understated "Beta" pill. Tapping it opens a sheet: "This app is currently in
> beta testing. Some bugs may occur. If you experience an issue, please let us know." with a "Report a problem" button
> (the Report a Problem section defines the form).

## 6. Post-onboarding introduction (one time, skippable, re-openable from Settings → About)

> A short full-screen sequence of 6–8 cards, swipeable, with restrained animated Lucide illustrations, one idea per card:
> 1. ApplyNow applies for you: it finds roles, tailors your resume truthfully and submits applications.
> 2. It keeps working after you close the website: everything runs on ApplyNow's servers.
> 3. Eligible Roles: beyond the jobs you ask for, it finds the jobs your background qualifies you for (you approve them).
> 4. Resume Intelligence: one truthful resume tailored to each posting, never inventing experience.
> 5. Question Zero: answer common application questions once; ApplyNow reuses your answers and never guesses legal or
>    personal ones.
> 6. Employer messages and interviews: it reads replies, flags interview requests and keeps your calendar honest.
> 7. Connected Intelligence (optional): bring your own AI key for extra help, always within your limit.
> 8. "Press START when you are ready. You can stop at any time." Then a Start / Not yet choice.
> Mark the introduction seen through the onboarding functions; Settings → About → "Watch the introduction" replays it.

## 7. About ApplyNow / Under the hood

> A calm, premium page with a card per technology (title, one-sentence plain description, one measured fact where it
> exists, and a status chip: Live / Optional / Experimental / Waiting on a partner):
> - Autonomous Application Engine: applies on employers' own application systems, remotely. Live.
> - Eligible Roles Intelligence: finds careers your background qualifies you for. Live.
> - Question Zero: one answer, reused everywhere; 166 tested question cases, 0 wrong answers. Live.
> - Resume Intelligence: tailored, truthful resumes; in testing, unsupported claims went from 16 to 0 and the posting's
>   essential requirements placed in the resume's top third rose from 52% to 79% (internal benchmark, 68 fictional pairs); 12 of 12 tailored applications confirmed by the employer. Live.
> - Universal Form Intelligence: reads and fills unfamiliar application forms. Live.
> - NEXUS Connected Intelligence: optional bring-your-own AI, with spending limits and a free fallback. Optional.
> - Shared Employer Intelligence: learns each employer's official job board once, for everyone, with nothing personal.
>   Live.
> - Continuous Discovery: thousands of employer job boards read continuously (8,690 boards in its seed list). Live.
> - Assessment Intelligence: sorts assessments from simple questionnaires and handles what it may. Live.
> - Communications Intelligence: reads employer replies and coordinates interviews; phone calls optional. Optional.
> - ChatGPT plan connection: Waiting on a partner (OpenAI approval).
> Heritage section: "ApplyNow builds on Powerhouse and Advanced DM Bot, our earlier automation work. Where those systems
> automated conversations, ApplyNow automates the whole path to a job: discovery, applications, employer replies and
> interviews." Show only the measured facts above; do not show any multiplier against Advanced DM Bot (no comparable
> measurement exists yet). Footer: "Powered by Powerhouse-grade technology."

## 8. Older, non-technical users

> Large tap targets (44px+), plain words, one primary action per screen, no jargon, confirmations for anything that sends
> or deletes, and a visible way back on every screen. Test every page as someone who has never used ApplyNow.
