import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { relTime } from "@/hooks/use-mission-control";
import { getNotices, setNoticeHandled, setNoticePrefs } from "@/lib/notices.functions";
import { Cursor, ErrorLine, Section, inputCls } from "./async-state";

const REMINDER_OPTIONS: Array<{ value: 0 | 1 | 2; label: string }> = [
  { value: 0, label: "None" },
  { value: 1, label: "One, after 12 hours" },
  { value: 2, label: "Two: after 12 hours, then a day later" },
];

function minsToTime(mins: number): string {
  const clamped = Math.max(0, Math.min(1439, Math.round(mins)));
  const h = String(Math.floor(clamped / 60)).padStart(2, "0");
  const m = String(clamped % 60).padStart(2, "0");
  return `${h}:${m}`;
}

function timeToMins(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

export function NoticesCard() {
  const qc = useQueryClient();
  const load = useServerFn(getNotices);
  const savePrefs = useServerFn(setNoticePrefs);
  const handleNotice = useServerFn(setNoticeHandled);
  const q = useQuery({ queryKey: ["notices"], staleTime: 30_000, queryFn: () => load() });
  const [busy, setBusy] = useState(false);
  const [handlingId, setHandlingId] = useState<string | null>(null);

  async function updatePrefs(patch: { immediate?: boolean; reminders?: number; quiet_from?: number | null; quiet_to?: number | null; assessment_reminders?: boolean }) {
    setBusy(true);
    try {
      const res = await savePrefs({ data: patch });
      if (!res.ok) toast.error(res.error ?? "Could not save notice settings.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save notice settings.");
    } finally {
      await q.refetch();
      setBusy(false);
    }
  }

  async function act(id: string, how: "done" | "dismiss") {
    setHandlingId(id);
    try {
      const res = await handleNotice({ data: { id, how } });
      toast(res.said);
      await Promise.all([
        q.refetch(),
        qc.refetchQueries({ queryKey: ["activity"], type: "active" }),
      ]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update notice.");
    } finally {
      setHandlingId(null);
    }
  }

  return (
    <Section title="Immediate notices">
      {q.isPending ? (
        <Cursor />
      ) : q.error ? (
        <ErrorLine error={q.error} onRetry={() => void q.refetch()} />
      ) : !q.data.ready ? (
        <p className="text-xs text-muted-foreground">Immediate notices are not set up on this account yet.</p>
      ) : (
        <div className="space-y-4">
          <p className="break-words text-sm">{q.data.says.summary}</p>
          <div className="grid gap-3 text-xs sm:grid-cols-2">
            <div>
              <h4 className="font-medium">It will</h4>
              <ul className="list-disc space-y-1 pl-4">
                {q.data.says.will.map((line) => <li key={line} className="break-words">{line}</li>)}
              </ul>
            </div>
            <div>
              <h4 className="font-medium">It will never</h4>
              <ul className="list-disc space-y-1 pl-4">
                {q.data.says.never.map((line) => <li key={line} className="break-words">{line}</li>)}
              </ul>
            </div>
          </div>
          {!q.data.live ? (
            <p className="border border-border bg-muted/40 p-2 text-xs text-muted-foreground break-words">
              Not switched on yet: for now these are only being counted. Your settings are saved and apply the moment it is switched on.
            </p>
          ) : null}
          {!q.data.emails ? (
            <p className="text-xs text-warning break-words">
              All ApplyNow emails to you are switched off above, so notices only appear in your activity feed.
            </p>
          ) : null}

          <div className="space-y-4">
            <div className="space-y-1">
              <div className="flex min-h-11 items-center justify-between gap-3">
                <label htmlFor="notice-immediate" className="text-sm font-medium">Email me at once</label>
                <Switch id="notice-immediate" checked={q.data.prefs.immediate} disabled={busy}
                  onCheckedChange={(immediate) => void updatePrefs({ immediate })} />
              </div>
              <p className="break-words text-xs text-muted-foreground">
                An email from your own Gmail to yourself the moment an employer asks for an interview, sends a link to pick a time, or asks for something by a deadline. Nothing is ever sent to the employer.
              </p>
            </div>

            <div className="space-y-2">
              <div className="text-sm font-medium">Reminders if I have not answered</div>
              <div role="group" aria-label="Reminders if I have not answered" className="flex flex-wrap gap-2">
                {REMINDER_OPTIONS.map((opt) => (
                  <Button key={opt.value} type="button" variant={q.data.prefs.reminders === opt.value ? "default" : "outline"}
                    aria-pressed={q.data.prefs.reminders === opt.value} disabled={busy}
                    className="h-auto min-h-11 max-w-full whitespace-normal break-words text-left normal-case tracking-normal"
                    onClick={() => void updatePrefs({ reminders: opt.value })}>
                    {opt.label}
                  </Button>
                ))}
              </div>
              <p className="break-words text-xs text-muted-foreground">Never more than two reminders about one email.</p>
            </div>

            <div className="space-y-2">
              <div className="flex min-h-11 items-center justify-between gap-3">
                <label htmlFor="notice-quiet" className="text-sm font-medium">Quiet hours for reminders</label>
                <Switch id="notice-quiet" checked={q.data.prefs.quiet_from !== null && q.data.prefs.quiet_to !== null} disabled={busy}
                  onCheckedChange={(on) => void updatePrefs(on ? { quiet_from: 21 * 60, quiet_to: 8 * 60 } : { quiet_from: null, quiet_to: null })} />
              </div>
              {q.data.prefs.quiet_from !== null && q.data.prefs.quiet_to !== null ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block space-y-1 text-xs">
                    <span>From</span>
                    <input type="time" aria-label="Quiet hours from" className={`${inputCls} min-h-11`} disabled={busy}
                      value={minsToTime(q.data.prefs.quiet_from)}
                      onChange={(e) => {
                        const v = timeToMins(e.target.value);
                        if (v !== null && q.data.prefs.quiet_to !== null) void updatePrefs({ quiet_from: v, quiet_to: q.data.prefs.quiet_to });
                      }} />
                  </label>
                  <label className="block space-y-1 text-xs">
                    <span>To</span>
                    <input type="time" aria-label="Quiet hours to" className={`${inputCls} min-h-11`} disabled={busy}
                      value={minsToTime(q.data.prefs.quiet_to)}
                      onChange={(e) => {
                        const v = timeToMins(e.target.value);
                        if (v !== null && q.data.prefs.quiet_from !== null) void updatePrefs({ quiet_from: q.data.prefs.quiet_from, quiet_to: v });
                      }} />
                  </label>
                </div>
              ) : null}
              <p className="break-words text-xs text-muted-foreground">
                Reminders wait until quiet hours end. The first notice is still sent at once.
              </p>
            </div>

            <div className="space-y-1">
              <div className="flex min-h-11 items-center justify-between gap-3">
                <label htmlFor="notice-assessment-reminders" className="text-sm font-medium">Remind me about assessment deadlines</label>
                <Switch id="notice-assessment-reminders" checked={q.data.prefs.assessment_reminders} disabled={busy}
                  onCheckedChange={(assessment_reminders) => void updatePrefs({ assessment_reminders })} />
              </div>
              <p className="break-words text-xs text-muted-foreground">
                Three days before, the day before and three hours before an assessment is due; if the invitation gives no date, a note after two days and after five.
              </p>
            </div>
          </div>

          {q.data.open.length > 0 ? (
            <div className="space-y-3 border-t border-border pt-4">
              <h3 className="text-sm font-medium">Waiting on you now ({q.data.open.length})</h3>
              <div className="divide-y divide-border">
                {q.data.open.map((item) => {
                  const safeLink = item.link && /^https:\/\//i.test(item.link) ? item.link : null;
                  return (
                    <div key={item.id} className="min-w-0 space-y-2 py-3 text-sm">
                      <p className="break-words font-medium">{item.employer ?? "An employer"} {item.asked}</p>
                      <p className="break-words text-xs">
                        {item.action}{item.dueText ? ` · by ${item.dueText}` : ""}
                      </p>
                      <p className="break-words text-xs text-muted-foreground">
                        received {relTime(item.receivedAt)}{item.reminders > 0 ? ` · reminded ${item.reminders}×` : ""}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {safeLink ? (
                          <Button asChild className="h-auto min-h-11 max-w-full whitespace-normal">
                            <a href={safeLink} target="_blank" rel="noopener noreferrer">Open</a>
                          </Button>
                        ) : null}
                        <Button type="button" variant="outline" className="min-h-11" disabled={handlingId === item.id}
                          onClick={() => void act(item.id, "done")}>Done</Button>
                        <Button type="button" variant="outline" className="min-h-11" disabled={handlingId === item.id}
                          onClick={() => void act(item.id, "dismiss")}>Dismiss</Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      )}
    </Section>
  );
}