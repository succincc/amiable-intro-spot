import { AiKey } from "./ai-key";
import { ResumesCard } from "./resumes-card";

// PLACEHOLDER (UI-SHELL, Genesis). PANEL owns this file and replaces its
// contents with Connected Intelligence. Until then it shows the existing
// controls it will absorb, so nothing is lost: your own AI key, and the
// resume mode with its optional premium keys (resumes-card.tsx).
export function ConnectedIntelligence() {
  return (
    <div className="space-y-4">
      <section className="glass space-y-2 rounded-2xl p-4">
        <h3 className="text-sm font-semibold">Your own AI key (optional)</h3>
        <p className="text-sm text-muted-foreground">
          Not needed. ApplyNow uses its shared free allowance for everyone; a key of your own only
          adds to your own allowance.
        </p>
        <AiKey />
      </section>
      <ResumesCard />
    </div>
  );
}
