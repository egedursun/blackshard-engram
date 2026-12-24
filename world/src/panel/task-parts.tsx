import { Check, CircleDashed, Loader2, X, type LucideIcon } from "lucide-react";

import { Button } from "../ui/button";
import { cn } from "../ui/utils";
import type { TaskStatus } from "./controls-api";
import { useControlWords } from "./controls-words";

export type TaskItem = { id: string; title: string; details: string; status: string; due: string | null; updated_at: number; own?: boolean };

const MARK: Record<string, LucideIcon> = { open: CircleDashed, in_progress: Loader2, done: Check, cancelled: X };

function markTone(status: string): string {
  return status === "done" ? "bg-success text-background ring-success" : status === "in_progress" ? "text-brand-cyan ring-brand-cyan/50" : status === "cancelled" ? "text-muted-foreground ring-border" : "text-transparent ring-border";
}

function MarkIcon({ status }: { status: string }) {
  const Icon = MARK[status] ?? CircleDashed;
  return <Icon className={cn("size-3", status === "in_progress" && "animate-spin motion-reduce:animate-none")} aria-hidden="true" />;
}

export function TaskMark({ status }: { status: string }) {
  return (
    <span data-task-mark className={cn("mt-px grid size-[18px] shrink-0 place-items-center rounded-full ring-1 ring-inset", markTone(status))}>
      <MarkIcon status={status} />
    </span>
  );
}

export function TaskCheck({ task, onStatus }: { task: TaskItem; onStatus: (status: TaskStatus) => void }) {
  const w = useControlWords().activity;
  const active = ACTIVE.includes(task.status);
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      role="checkbox"
      data-task-check
      aria-checked={task.status === "done"}
      aria-label={`${active ? w.markDone : w.reopen}: ${task.title}`}
      title={active ? w.markDone : w.reopen}
      onClick={() => onStatus(active ? "done" : "open")}
      className={cn(
        "mt-px size-[18px] shrink-0 rounded-full p-0 ring-1 ring-inset max-md:size-[18px] hit-44",
        markTone(task.status),
        task.status === "done" ? "hover:bg-success/90" : task.status === "open" && "hover:text-muted-foreground",
      )}
    >
      <MarkIcon status={task.status} />
    </Button>
  );
}

type Page = { items: TaskItem[]; total: number; next_offset: number | null };

export const ACTIVE = ["open", "in_progress"];

export const TASK_ORDER: Record<string, number> = { in_progress: 0, open: 1, done: 2, cancelled: 3 };

const TASK_PAGE = 100;
const TASK_PAGES = 10;

export async function loadTasks(): Promise<TaskItem[]> {
  const all: TaskItem[] = [];
  let offset: number | null = 0;
  for (let i = 0; i < TASK_PAGES && offset !== null; i++) {
    const r = await fetch(`/api/made?kind=tasks&offset=${offset}&limit=${TASK_PAGE}`, { credentials: "same-origin" });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const page = (await r.json()) as Page;
    all.push(...page.items.filter((t) => !all.some((x) => x.id === t.id)));
    offset = page.next_offset;
  }
  return all;
}

export function dueOf(due: string, lang: "tr" | "en"): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(due);
  if (!m) return due;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString(lang === "tr" ? "tr-TR" : "en-GB", { day: "numeric", month: "long", year: "numeric" });
}
