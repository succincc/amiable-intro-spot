import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Send, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cancelOneApplication, sendOneApplication } from "@/lib/sendone.functions";
import { isPending, sendOneVerdict, type SendOneRow } from "@/lib/sendone";

/**
 * "Send this application": the person authorizes this one application to go out in the next round, even while
 * ApplyNow is stopped. Nothing else is sent, and STOP withdraws it (sendone.ts). Shown only where it applies.
 */
export function SendOneControl({ jobId, row }: { jobId: string; row: SendOneRow }) {
  const qc = useQueryClient();
  const send = useServerFn(sendOneApplication);
  const cancel = useServerFn(cancelOneApplication);
  const [busy, setBusy] = useState(false);
  const verdict = sendOneVerdict(row);
  if (!verdict.may) return null;
  const pending = isPending(row);
  async function run(fn: typeof send) {
    setBusy(true);
    try {
      const r = await fn({ data: { jobId } });
      (r.ok ? toast.success : toast.error)(r.said);
      await qc.invalidateQueries({ queryKey: ["jobs"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That did not go through. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return pending ? (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm text-muted-foreground">Authorized: goes out in the next round.</span>
      <Button
        type="button"
        variant="outline"
        className="min-h-11"
        disabled={busy}
        onClick={() => void run(cancel)}
      >
        <X className="size-4" aria-hidden="true" /> Cancel
      </Button>
    </div>
  ) : (
    <Button
      type="button"
      className="min-h-11"
      disabled={busy}
      title="Sends only this application, in the next round, even while ApplyNow is stopped. STOP cancels it."
      onClick={() => void run(send)}
    >
      <Send className="size-4" aria-hidden="true" /> Send this application
    </Button>
  );
}
