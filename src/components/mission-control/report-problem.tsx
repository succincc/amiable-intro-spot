import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

// PLACEHOLDER (UI-SHELL, Genesis). PANEL owns this file and replaces its
// contents with the Report a Problem form; the export below is the binding
// contract the Beta sheet opens. Until then it says plainly that the form is
// not here yet (docs/UI-OVERHAUL.md, Genesis section).
export function ReportProblem({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent>
        <DialogTitle>Report a problem</DialogTitle>
        <DialogDescription className="text-base text-foreground">
          Coming soon. The form to report a problem is not available in this version yet.
        </DialogDescription>
        <Button type="button" variant="outline" onClick={onClose}>
          Close
        </Button>
      </DialogContent>
    </Dialog>
  );
}
