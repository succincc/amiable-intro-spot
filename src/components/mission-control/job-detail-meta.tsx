import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { applicationEvidence } from "@/lib/appevidence.functions";
import { getApplicationStage } from "@/lib/lifecycle-stage.functions";
import { resumeSent } from "@/lib/resumesent.functions";
import { submittedResumeFile } from "@/lib/sentfile.functions";
import type { StageName } from "@/lib/mailstage";

const STAGE_LABELS: Record<StageName, string> = {
  sent: "sent",
  confirmed: "confirmed",
  in_review: "in review",
  assessment: "assessment",
  interview_requested: "interview requested",
  interview_scheduled: "interview scheduled",
  offer: "offer",
  rejected: "rejected",
  closed: "position closed",
};

const HANDOFF_WHAT: Record<string, string> = {
  choose_time: "choose a time",
  attend_interview: "attend the interview",
  complete_assessment: "complete the assessment",
  decide_offer: "decide on the offer",
  reply: "reply",
};

export function JobDetailMeta({ jobId }: { jobId: string }) {
  const loadStage = useServerFn(getApplicationStage);
  const loadResume = useServerFn(resumeSent);
  const loadEvidence = useServerFn(applicationEvidence);
  const loadFile = useServerFn(submittedResumeFile);
  const [showText, setShowText] = useState(false);
  const [fileSaid, setFileSaid] = useState<string | null>(null);
  const [fileBusy, setFileBusy] = useState(false);

  const stageQ = useQuery({
    queryKey: ["stage", jobId],
    queryFn: () => loadStage({ data: { jobId } }),
    refetchOnWindowFocus: false,
  });

  const resumeQ = useQuery({
    queryKey: ["resume-sent", jobId],
    queryFn: () => loadResume({ data: { jobId } }),
    refetchOnWindowFocus: false,
  });

  const evidenceQ = useQuery({
    queryKey: ["app-evidence", jobId],
    queryFn: () => loadEvidence({ data: { jobId } }),
    refetchOnWindowFocus: false,
  });

  const stage = stageQ.data?.ok ? stageQ.data.stage : null;
  const resumeData = resumeQ.data && resumeQ.data.ok && resumeQ.data.recorded ? resumeQ.data : null;
  const lastVersion = resumeData ? resumeData.versions[resumeData.versions.length - 1] : null;

  // The exact file that went (sentfile.server.ts): whether it was kept; a link only when asked, made then.
  const fileQ = useQuery({
    queryKey: ["resume-file", jobId],
    queryFn: () => loadFile({ data: { jobId, open: "check" } }),
    enabled: Boolean(lastVersion),
    refetchOnWindowFocus: false,
  });
  const kept = fileQ.data && fileQ.data.ok && fileQ.data.available ? fileQ.data : null;
  const notKept = fileQ.data && fileQ.data.ok && !fileQ.data.available;

  async function openFile(how: "view" | "download") {
    setFileSaid(null);
    setFileBusy(true);
    // Opened now, while the click still counts, so the browser does not block it; pointed at the file once the link is made.
    const tab = how === "view" ? window.open("", "_blank") : null;
    try {
      const r = await loadFile({ data: { jobId, open: how } });
      if (r.ok && r.available && r.url) {
        if (tab) {
          tab.opener = null;
          tab.location.href = r.url;
        } else window.location.assign(r.url);
        return;
      }
      tab?.close();
      setFileSaid(
        !r.ok
          ? r.message
          : !r.available && r.reason === "not_matching"
            ? "The file kept for this application does not match the one recorded when it was sent, so it is not offered."
            : "The exact file was not kept for this application.",
      );
    } catch {
      tab?.close();
      setFileSaid("The file could not be opened just now. Try again.");
    } finally {
      setFileBusy(false);
    }
  }
  const evidence = evidenceQ.data && (!evidenceQ.data.ok || evidenceQ.data.recorded) ? evidenceQ.data : null;
  const presses = evidence && evidence.ok && evidence.recorded ? [...evidence.presses].reverse() : [];

  const resumeParts: string[] = [];
  if (lastVersion) {
    resumeParts.push(lastVersion.fileKind.toUpperCase());
    if (lastVersion.mode === "smart-inhouse") resumeParts.push("made in-house");
    else if (lastVersion.mode === "smart-written") resumeParts.push("written by AI");
    else if (lastVersion.mode === "smart-arranged") resumeParts.push("arranged from your resume");
    else if (lastVersion.mode === "smart-pretailored") resumeParts.push("prepared ahead");
    else if (lastVersion.mode?.startsWith("premium")) resumeParts.push("written by your connected AI");
    else if (lastVersion.mode === "original" || lastVersion.fileKind === "own") resumeParts.push("your own resume");
  }

  if (!stage && !lastVersion && !evidence) return null;

  return (
    <div className="space-y-1.5 border-y border-border py-2 text-xs">
      {stage ? (
        <div className="space-y-1">
          <div>
            <span className="text-muted-foreground">Stage: </span>
            <span className="font-medium">{STAGE_LABELS[stage.stage] ?? stage.stage}</span>
          </div>
          {stage.next.kind === "handoff" ? (
            <div className="flex flex-wrap items-center gap-2 border-l-2 border-l-primary bg-primary/5 px-2 py-1">
              <span>
                Your turn: {HANDOFF_WHAT[stage.next.what] ?? stage.next.what}
                {stage.next.due ? ` by ${new Date(stage.next.due).toLocaleString()}` : ""}
              </span>
              {stage.next.link && /^https:\/\//i.test(stage.next.link) ? (
                <a href={stage.next.link} target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline">
                  Open
                </a>
              ) : null}
            </div>
          ) : stage.next.kind === "wait" ? (
            <div className="text-muted-foreground">Waiting on the employer</div>
          ) : stage.next.kind === "follow_up_eligible" ? (
            <div className="text-muted-foreground">No word for a while; a polite check-in is possible if your follow-up emails are on</div>
          ) : null}
        </div>
      ) : null}

      {lastVersion ? (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground">Resume sent:</span>
            <span>
              {resumeParts.join(" · ")}
            </span>
            {resumeData?.text != null ? (
              <Button type="button" size="sm" variant="outline" className="min-h-11 px-3 text-xs md:min-h-8" onClick={() => setShowText((v) => !v)}>
                {showText ? "Hide text" : "View text"}
              </Button>
            ) : null}
            {kept && kept.ext === "pdf" ? (
              <Button type="button" size="sm" variant="outline" className="min-h-11 px-3 text-xs md:min-h-8" disabled={fileBusy} onClick={() => void openFile("view")}>
                View submitted file
              </Button>
            ) : null}
            {kept ? (
              <Button type="button" size="sm" variant="outline" className="min-h-11 px-3 text-xs md:min-h-8" disabled={fileBusy} onClick={() => void openFile("download")}>
                Download{kept.ext === "docx" ? " (.docx)" : ""}
              </Button>
            ) : null}
          </div>
          {notKept ? (
            <p className="text-muted-foreground">
              The exact file was not kept for this application{resumeData?.text != null ? "; View text shows exactly what it said" : ""}.
            </p>
          ) : null}
          {fileSaid ? <p className="text-muted-foreground" role="status">{fileSaid}</p> : null}
          {showText && resumeData?.text != null ? (
            <pre className="max-h-64 overflow-auto whitespace-pre-wrap border border-border bg-background p-2 font-mono text-[11px]">
              {resumeData.text}
            </pre>
          ) : null}
        </div>
      ) : null}

      {evidence && !evidence.ok ? (
        <p className="text-muted-foreground">The submission evidence could not be read.</p>
      ) : evidence && evidence.ok && evidence.recorded ? (
        <details className="space-y-2">
          <summary className="cursor-pointer font-medium text-foreground">
            What the form held when Submit was pressed
          </summary>
          <div className="mt-2 space-y-3 border border-border bg-background p-2">
            {presses.map((press, idx) => (
              <div key={`${press.at}-${idx}`} className="space-y-2 border-b border-border pb-2 last:border-b-0 last:pb-0">
                {press.at ? (
                  <div className="text-muted-foreground">{new Date(press.at).toLocaleString()}</div>
                ) : null}
                <dl className="space-y-2">
                  {press.fields.map((field, fIdx) => (
                    <div key={`${field.label}-${fIdx}`} className="space-y-0.5">
                      <dt className="flex flex-wrap items-center gap-1.5 font-medium">
                        <span className="break-words">{field.label}</span>
                        <span className="border border-border px-1 py-0.5 text-[10px] font-normal text-muted-foreground">
                          {field.kind}
                        </span>
                      </dt>
                      <dd className="whitespace-pre-wrap break-words text-muted-foreground">
                        {field.value ? field.value : "(left empty)"}
                      </dd>
                    </div>
                  ))}
                </dl>
                {press.withheld > 0 ? (
                  <p className="text-muted-foreground">
                    {press.withheld} field(s) not kept: passwords, files and identity or bank numbers are never stored.
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        </details>
      ) : null}
    </div>
  );
}