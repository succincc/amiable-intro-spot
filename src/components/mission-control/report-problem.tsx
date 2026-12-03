import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { ImagePlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { submitReport } from "@/lib/support.functions";

// Beta "Report a Problem" (GENESIS, GEN-PANEL): the member's words, an
// optional screenshot (uploaded to their own folder of the private "support"
// bucket), and the page and build filled in. support.functions.ts submitReport
// cleans what is attached before it is kept and tells the owner.

const MAX_CHARS = 2000;
const MAX_BYTES = 2 * 1024 * 1024;
const TYPES: Record<string, "png" | "jpg" | "webp"> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

async function appVersion(): Promise<string> {
  try {
    const r = await fetch("/version.json", { cache: "no-store" });
    if (!r.ok) return "";
    const j = (await r.json()) as { release?: unknown };
    return typeof j.release === "string" ? j.release.slice(0, 80) : "";
  } catch {
    return "";
  }
}

export function ReportProblem(props: { open: boolean; onClose: () => void }) {
  const send = useServerFn(submitReport);
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [fileNote, setFileNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [page, setPage] = useState("");
  const [version, setVersion] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!props.open) return;
    setPage(window.location.pathname);
    setSent(false);
    setError(null);
    void appVersion().then(setVersion);
  }, [props.open]);

  function close() {
    if (busy) return;
    setText("");
    setFile(null);
    setFileNote(null);
    setError(null);
    props.onClose();
  }

  function pick(f: File | null) {
    setFileNote(null);
    if (!f) return setFile(null);
    if (!TYPES[f.type]) {
      setFile(null);
      setFileNote("Choose a PNG, JPG or WebP image.");
      return;
    }
    if (f.size > MAX_BYTES) {
      setFile(null);
      setFileNote("That image is over 2 MB. Choose a smaller one.");
      return;
    }
    setFile(f);
  }

  async function upload(f: File): Promise<string | null> {
    const me = (await supabase.auth.getUser()).data.user?.id;
    const ext = TYPES[f.type];
    if (!me || !ext) return null;
    const path = `${me}/${crypto.randomUUID()}.${ext}`;
    const { error: e } = await supabase.storage
      .from("support")
      .upload(path, f, { contentType: f.type, upsert: false });
    return e ? null : path;
  }

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      let screenshotPath: string | undefined;
      if (file) {
        const got = await upload(file).catch(() => null);
        if (!got) {
          setError(
            "The screenshot could not be uploaded. Remove it and send the report without it.",
          );
          return;
        }
        screenshotPath = got;
      }
      const diag = {
        route: window.location.pathname,
        userAgent: navigator.userAgent,
        viewport: `${window.innerWidth}x${window.innerHeight}`,
        language: navigator.language,
        online: navigator.onLine,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        reducedMotion: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false,
      };
      const r = await send({
        data: {
          page,
          appVersion: version,
          description: text,
          ...(screenshotPath ? { screenshotPath } : {}),
          diag,
        },
      });
      if (!r.ok) setError(r.message);
      else {
        setSent(true);
        setText("");
        setFile(null);
      }
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "The report could not be sent. Try again in a minute.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={props.open} onOpenChange={(o) => (o ? undefined : close())}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Report a problem</DialogTitle>
          <DialogDescription>
            This goes to the ApplyNow owner, who reads it to fix the problem.
          </DialogDescription>
        </DialogHeader>
        {sent ? (
          <div className="space-y-4">
            <p role="status" className="text-sm text-foreground">
              Thank you, it was sent.
            </p>
            <DialogFooter>
              <Button type="button" className="min-h-11" onClick={close}>
                Close
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (text.trim()) void submit();
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="report-text">What went wrong?</Label>
              <Textarea
                id="report-text"
                required
                rows={5}
                maxLength={MAX_CHARS}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="What you were doing, what you expected, and what happened instead."
              />
              <p className="text-right text-xs text-muted-foreground" aria-live="polite">
                {text.length} / {MAX_CHARS}
              </p>
            </div>
            <div className="space-y-1.5">
              <span className="text-sm font-medium text-foreground">Screenshot (optional)</span>
              <input
                ref={fileInput}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                id="report-file"
                onChange={(e) => pick(e.target.files?.[0] ?? null)}
              />
              {file ? (
                <div className="flex min-h-11 items-center justify-between gap-2 rounded-lg border bg-card px-3 text-sm">
                  <span className="min-w-0 truncate">{file.name}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-11"
                    aria-label="Remove the screenshot"
                    onClick={() => {
                      setFile(null);
                      if (fileInput.current) fileInput.current.value = "";
                    }}
                  >
                    <X className="size-4" aria-hidden="true" />
                  </Button>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  onClick={() => fileInput.current?.click()}
                >
                  <ImagePlus className="size-4" aria-hidden="true" /> Attach an image
                </Button>
              )}
              <p className="text-xs text-muted-foreground">PNG, JPG or WebP, up to 2 MB.</p>
              {fileNote ? (
                <p role="alert" className="text-sm text-destructive">
                  {fileNote}
                </p>
              ) : null}
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs text-muted-foreground">
              <dt>Page</dt>
              <dd className="min-w-0 truncate">{page || "—"}</dd>
              <dt>Version</dt>
              <dd className="min-w-0 truncate">{version || "—"}</dd>
            </dl>
            <p className="text-xs text-muted-foreground">
              Your browser and screen size are attached to help. Passwords, keys and sign-in details
              never are.
            </p>
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                onClick={close}
                disabled={busy}
              >
                Cancel
              </Button>
              <Button type="submit" className="min-h-11" disabled={busy || !text.trim()}>
                {busy ? "Sending…" : "Send"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
