// The owner's visual standard (3 Dec 2026) for the onboarding and Eligible
// Roles screens: a deep diagonal gradient, frosted glass cards (translucent,
// blurred, thin light border, ~24px radius), a bold tight headline, and large
// gradient primary buttons. Semantic tokens only (UI-SHELL's theme supplies the
// navy-to-ocean colours); when UI-SHELL's shared glass classes land these are
// the one place to swap them in.

/** The full-screen backdrop: background into a wash of the primary colour, diagonally. */
export const BACKDROP = "bg-gradient-to-br from-background via-background to-primary/25";

/** A frosted glass card. */
export const GLASS =
  "rounded-[24px] border border-foreground/10 bg-card/55 shadow-lg shadow-background/40 backdrop-blur-xl supports-[backdrop-filter]:bg-card/40";

/** The large primary action. */
export const PRIMARY =
  "h-14 w-full rounded-2xl bg-gradient-to-b from-primary to-primary/80 text-base font-semibold text-primary-foreground shadow-lg shadow-primary/25 transition-[transform,opacity] hover:opacity-95 active:scale-[0.99] disabled:opacity-50 motion-reduce:transition-none motion-reduce:active:scale-100";

/** The step's headline. */
export const HEADLINE =
  "text-[2rem] font-bold leading-[1.1] tracking-tight text-foreground sm:text-[2.5rem]";

/** A selectable tile (education, kinds of work). */
export const TILE =
  "min-h-14 rounded-2xl border px-4 text-left text-base transition-colors motion-reduce:transition-none";
export const TILE_ON = "border-primary/70 bg-primary/15 text-foreground";
export const TILE_OFF = "border-foreground/10 bg-card/40 text-foreground hover:bg-card/70";

/** The step change: a short slide and fade, none where motion is reduced. */
export const STEP_IN =
  "animate-in fade-in slide-in-from-right-6 duration-300 ease-out motion-reduce:animate-none";
