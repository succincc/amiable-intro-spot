import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { afterResume } from "@/lib/setup.functions";
import { cleanResumeText, extractResumeText, looksScanned } from "@/lib/resume-parse";
import { supabase } from "@/integrations/supabase/client";
import type { Profile } from "@/hooks/use-mission-control";
import { Btn, inputCls } from "./async-state";
import { Block, SaveLine } from "./settings-primitives";

// Loaded only for someone who asks to build a resume (it carries the work-history editor).
const ResumeBuilder = lazy(() => import("./resume-builder").then((m) => ({ default: m.ResumeBuilder })));

export function ResumeUpload({
  initial,
  open = false,
  onUploaded,
  saveRef,
}: {
  initial: Profile;
  open?: boolean;
  onUploaded?: () => void;
  /** Set to the save of pasted text not yet saved (null when there is none), so a step's Continue can save it first. */
  saveRef?: { current: (() => Promise<void>) | null };
}) {
  const needsResumeText = initial.resume_text === undefined;
  const resumeTextQ = useQuery({
    queryKey: ["resume-text"],
    queryFn: async () => {
      const { data, error } = await supabase.from("profile").select("resume_text").eq("id", 1).maybeSingle();
      if (error) throw error;
      return data?.resume_text ?? "";
    },
    enabled: needsResumeText,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
  const [dirty, setDirty] = useState(false);
  const [text, setText] = useState(initial.resume_text ?? "");
  const [filePath, setFilePath] = useState<string | null>(initial.resume_file_path ?? null);
  const [fileText, setFileText] = useState<string | null>(initial.resume_file_path ? (initial.resume_text ?? "") : null);
  useEffect(() => {
    if (!needsResumeText || dirty || resumeTextQ.data === undefined) return;
    setText(resumeTextQ.data);
    if (initial.resume_file_path) setFileText(resumeTextQ.data);
  }, [needsResumeText, dirty, resumeTextQ.data, initial.resume_file_path]);
  const [file, setFile] = useState<{ k: "ok" | "err" | "busy"; t: string } | null>(
    initial.resume_file_name ? { k: "ok", t: `on file: ${initial.resume_file_name}` } : null,
  );
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  // "I don't have a resume — build one for me" (resume-builder.tsx).
  const [building, setBuilding] = useState(false);
  const [built, setBuilt] = useState(false);
  useEffect(() => {
    if (!saveRef) return;
    saveRef.current = dirty && text.trim() ? savePasted : null;
    return () => {
      saveRef.current = null;
    };
  });
  const qc = useQueryClient();
  const read = useServerFn(afterResume);
  const picker = useRef<HTMLInputElement>(null);
  const [learned, setLearned] = useState<string | null>(null);
  const [ownOnly, setOwnOnly] = useState((initial as unknown as { tailor_resumes?: boolean }).tailor_resumes === false);

  // Once a resume is saved, what it says is read off it: the titles to
  // search for and the jobs held, where those are still empty.
  async function learn() {
    try {
      const r = await read();
      if (r.titles || r.roles) {
        setLearned(`read from your resume: ${[r.titles ? `${r.titles} job titles to search for` : "", r.roles ? `${r.roles} past jobs for your experience` : ""].filter(Boolean).join(" and ")}. check them below.`);
        void qc.invalidateQueries({ queryKey: ["settings"] });
        void qc.invalidateQueries({ queryKey: ["experience"] });
        void qc.invalidateQueries({ queryKey: ["start"] });
        void qc.invalidateQueries({ queryKey: ["journey"] });
      }
    } catch {
      /* reading it is a convenience; the resume is saved either way */
    }
  }

  async function upload(f: File) {
    setFile({ k: "busy", t: `reading ${f.name}…` });
    try {
      const extracted = await extractResumeText(f);
      if (looksScanned(extracted)) {
        setFile({ k: "err", t: "Almost no text came out of this file — it is probably a scan. Export a text PDF from Word or Google Docs, or upload a .docx." });
        return;
      }
      // In the person's own folder of the private store: nobody else can open it.
      const me = (await supabase.auth.getUser()).data.user?.id;
      if (!me) throw new Error("Sign in again to upload a resume.");
      const digest = await crypto.subtle.digest("SHA-256", await f.arrayBuffer());
      const sha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
      const ext = f.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "txt";
      const path = `u/${me}/resume/${sha256}.${ext}`;
      const up = await supabase.storage.from("artifacts").upload(path, f, f.type ? { upsert: false, contentType: f.type } : { upsert: false });
      if (up.error && !/already exists/i.test(up.error.message)) throw up.error;
      const wc = extracted.split(/\s+/).filter(Boolean).length;
      const { error } = await supabase.from("profile").update({
        resume_text: extracted, resume_word_count: wc, resume_file_path: path, resume_file_name: f.name, resume_error: null,
      }).eq("id", 1);
      if (error) throw error;
      setText(extracted);
      setFilePath(path);
      setFileText(extracted);
      setFile({ k: "ok", t: `saved ${f.name} · ${wc} words` });
      onUploaded?.();
      void learn();
    } catch (e) {
      setFile({ k: "err", t: (e as Error).message });
    }
  }

  // Pasted text is saved by its Save button, or by a step's Continue (saveRef).
  async function savePasted() {
    // Pasted text is tidied the same way an uploaded file's is.
    const tidy = cleanResumeText(text);
    const replacesFile = Boolean(filePath) && tidy !== cleanResumeText(fileText ?? "");
    const patch = replacesFile
      ? { resume_text: tidy, resume_word_count: tidy.split(/\s+/).filter(Boolean).length, resume_file_path: null, resume_file_name: null }
      : { resume_text: tidy, resume_word_count: tidy.split(/\s+/).filter(Boolean).length };
    const { error } = await supabase.from("profile").update(patch).eq("id", 1);
    if (error) throw error;
    setText(tidy);
    if (replacesFile) {
      setFilePath(null);
      setFileText(null);
      setFile({ k: "ok", t: "Your pasted text now replaces the uploaded file." });
    }
    setDirty(false);
    onUploaded?.();
    void learn();
  }

  // A resume written by the builder: saved as pasted text is, and shown in the box to read and change.
  async function takeBuilt(t: string) {
    const tidy = cleanResumeText(t);
    const { error } = await supabase.from("profile").update({ resume_text: tidy, resume_word_count: tidy.split(/\s+/).filter(Boolean).length }).eq("id", 1);
    if (error) throw error;
    setText(tidy);
    setDirty(false);
    setBuilding(false);
    setBuilt(true);
    onUploaded?.();
    void learn();
  }

  return (
    <Block title="Resume" open={open}>
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <Btn variant="primary" className="px-4 py-2" onClick={() => picker.current?.click()}>Upload resume</Btn>
        <span className="text-muted-foreground">PDF, Word (.docx) or text, or paste it into the box below</span>
        <input ref={picker} type="file" hidden accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ""; }} />
      </div>
      {file ? <div className={`text-xs ${file.k === "ok" ? "text-success" : file.k === "err" ? "text-destructive" : "text-muted-foreground"}`}>{file.t}</div> : null}
      {!text.trim() && !building ? (
        <div className="text-xs">
          <Btn onClick={() => setBuilding(true)}>I don&apos;t have a resume — build one for me</Btn>
          <span className="ml-2 text-muted-foreground">Add the jobs you&apos;ve had, even part-time; we&apos;ll write it up.</span>
        </div>
      ) : null}
      {building ? (
        <Suspense fallback={<div className="text-xs text-muted-foreground">Loading…</div>}>
          <ResumeBuilder onBuilt={takeBuilt} />
        </Suspense>
      ) : null}
      {built ? <div className="text-xs text-success">Your resume is ready below. Read it over and change anything you like, then save.</div> : null}
      {learned ? <div className="text-xs text-success">{learned}</div> : null}
      <label className="flex items-start gap-2 text-xs">
        <input type="checkbox" className="mt-0.5" checked={ownOnly} onChange={async (e) => {
          const v = e.target.checked;
          setOwnOnly(v);
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const { error } = await (supabase.from("profile") as any).update({ tailor_resumes: !v }).eq("id", 1);
          if (error) setOwnOnly(!v);
        }} />
        <span>Send my own resume exactly as uploaded<span className="block text-muted-foreground">Off (the default): a resume is written for each posting from yours, in the employer's own wording for what you have done. On: nothing is rewritten and your uploaded file is what every employer gets.</span></span>
      </label>
      <textarea
        rows={20}
        className={`${inputCls} min-h-40 py-2 leading-relaxed`}
        value={text}
        onChange={(e) => { setDirty(true); setText(e.target.value); }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const f = e.dataTransfer.files[0];
          if (f) void upload(f);
        }}
        placeholder="Paste your full resume, or drop a PDF, Word or text file here"
      />
      <div className="text-xs text-muted-foreground">{words} words · This exact text is what gets tailored for each job. Paste your full resume.</div>
      {!text.trim() ? <div className="text-xs text-warning">No resume — scoring and tailoring will not run.</div> : null}
      <SaveLine onSave={savePasted} />
    </Block>
  );
}
