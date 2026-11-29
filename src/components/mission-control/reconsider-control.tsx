import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Btn } from "./async-state";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { reconsiderPosting } from "@/lib/reconsider.functions";
import type { ReconsiderResult } from "@/lib/reconsider";

export function ReconsiderControl({ jobId, label = "queue" }: { jobId: string; label?: string }) {
  const call = useServerFn(reconsiderPosting);
  const qc = useQueryClient();
  const [warning, setWarning] = useState<ReconsiderResult | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  async function offer(confirm = false) {
    setBusy(true);
    try {
      const result = await call({ data: confirm ? { jobId, confirm: true } : { jobId } });
      if (result.state === "warning") { setWarning(result); setConfirmed(false); }
      else { setWarning(null); toast(result.message); }
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not offer this posting again."); }
    finally {
      setBusy(false);
      void qc.invalidateQueries({ queryKey: ["jobs"] });
      void qc.invalidateQueries({ queryKey: ["activity"] });
    }
  }
  return <>
    <Btn className="h-auto min-h-11 max-w-full whitespace-normal break-words py-2 text-left" disabled={busy} onClick={() => void offer()}>{label}</Btn>
    <Dialog open={warning !== null} onOpenChange={(open) => { if (!open) setWarning(null); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogTitle>This may already have been sent</DialogTitle>
        <DialogDescription className="break-words">{warning?.warning}</DialogDescription>
        <label className="flex min-h-11 items-start gap-2 text-sm">
          <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
          I understand this may send a second application
        </label>
        <div className="flex flex-wrap gap-2">
          <Btn disabled={busy} onClick={() => setWarning(null)}>Cancel</Btn>
          <Btn variant="primary" disabled={!confirmed || busy} onClick={() => void offer(true)}>Offer it again</Btn>
        </div>
      </DialogContent>
    </Dialog>
  </>;
}