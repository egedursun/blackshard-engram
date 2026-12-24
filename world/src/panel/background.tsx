import { useEffect, useRef, useState, type FormEvent } from "react";
import { CircleStop, Loader2, MessageSquareText, Send } from "lucide-react";

import { Button } from "../ui/button";
import { InlineError } from "../ui/inline-error";
import { Input } from "../ui/input";
import { ConfirmStop, type Pending } from "./confirm-stop";
import { changed, controls, type JobStatus } from "./controls-api";
import { useControlWords } from "./controls-words";
import { usePanel } from "./hooks";
import { problemOf, sayProblem } from "./library-api";

export const QUIET_WAIT_MS = 2_000;
export const OUTPUT_KEEP = 200_000;
export const OUTPUT_POLL_MS = 900;

export type FullOutput = { text: string; status: JobStatus; exit_code: number | null; ended_at: number | null } | null;

export function useJobOutput(id: string): FullOutput {
  const [full, setFull] = useState<FullOutput>(null);
  const offset = useRef(0);
  useEffect(() => {
    setFull(null);
    offset.current = 0;
    let cancelled = false;
    let text = "";
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const read = await controls.output(id, offset.current).catch(() => null);
      if (cancelled || !read) return;
      text = (text + read.output).slice(-OUTPUT_KEEP);
      offset.current = read.offset;
      setFull({ text, status: read.job.status, exit_code: read.job.exit_code, ended_at: read.job.finished_at });
      if (read.more) timer = setTimeout(() => void tick(), 0);
      else if (read.job.status === "running") timer = setTimeout(() => void tick(), OUTPUT_POLL_MS);
    };
    void tick();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [id]);
  return full;
}

export function useBackgroundWait(onTasks?: () => void): void {
  const tasks = useRef(onTasks);
  tasks.current = onTasks;
  useEffect(() => {
    const stop = new AbortController();
    let cursor: string | null = null;
    let on = true;
    const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
    void (async () => {
      while (on) {
        const asked = Date.now();
        try {
          const got = await controls.wait(cursor, stop.signal);
          if (!on) return;
          const first = cursor === null;
          const moved = !first && got.cursor !== cursor;
          cursor = got.cursor;
          if (!first && got.changed) changed("background");
          if (!first && got.tasks) tasks.current?.();
          if (!first && !moved && Date.now() - asked < QUIET_WAIT_MS) await pause(QUIET_WAIT_MS);
        } catch {
          return;
        }
      }
    })();
    return () => {
      on = false;
      stop.abort();
    };
  }, []);
}

export function HelperNote({ run, index, running, onSent }: { run: string; index: number; running: boolean; onSent?: () => void }) {
  const w = useControlWords();
  const lang = usePanel((p) => p.ui.lang);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = (e: FormEvent) => {
    e.preventDefault();
    const text = note.trim();
    if (!text || busy) return;
    setBusy(true);
    setError(null);
    controls.note(run, index, text).then(
      () => {
        setBusy(false);
        setNote("");
        changed("background");
        onSent?.();
      },
      (err) => {
        setBusy(false);
        setError(sayProblem(problemOf(err), lang));
      },
    );
  };
  return (
    <div className="shrink-0 border-t border-border/70 px-6 py-3">
      <form data-helper-form onSubmit={send} className="flex items-center gap-2">
        <MessageSquareText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={running ? w.helper.notePlaceholder : w.helper.resumePlaceholder} aria-label={w.helper.note} disabled={busy} className="h-9 min-w-0 flex-1 text-[13px]" />
        <Button data-helper-send size="sm" type="submit" disabled={!note.trim() || busy}>
          {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Send aria-hidden="true" />} {w.helper.sendNote}
        </Button>
      </form>
      <InlineError message={error} className="mt-1.5 pl-6" />
    </div>
  );
}

export function RobotStop({ run, index, title }: { run: string; index: number; title: string }) {
  const w = useControlWords();
  const [confirming, setConfirming] = useState<Pending | null>(null);
  return (
    <>
      <Button data-robot-stop size="sm" variant="outline" onClick={() => setConfirming({ kind: "helper", name: title, run: () => controls.stopHelper(run, index).then(() => changed("background")) })}>
        <CircleStop /> {w.helper.stop}
      </Button>
      <ConfirmStop pending={confirming} onClose={() => setConfirming(null)} />
    </>
  );
}

export function JobStop({ id, name }: { id: string; name: string }) {
  const w = useControlWords();
  const [pending, setPending] = useState<Pending | null>(null);
  return (
    <>
      <Button data-job-stop size="sm" variant="outline" onClick={() => setPending({ kind: "job", name, run: () => controls.stopJob(id).then(() => changed("background")) })}>
        <CircleStop /> {w.activity.stop}
      </Button>
      <ConfirmStop pending={pending} onClose={() => setPending(null)} />
    </>
  );
}
