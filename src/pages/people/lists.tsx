import { memo, type ReactNode } from "react";
import { MessageSquarePlus, MessageSquareQuote, Mic, Trash2 } from "lucide-react";

import type { AnecdoteDto, Photo, PersonRecord } from "@/lib/api";
import { anecdoteText, subtitle } from "@/lib/people";
import { whenLabel } from "@/lib/memory-when";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { DraftBadge } from "@/components/draft-badge";
import { PersonAvatar } from "@/components/people/person-avatar";

function Action({ label, onClick, danger, children }: { label: string; onClick: () => void; danger?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      aria-label={label}
      title={label}
      className={cn(
        "grid size-7 cursor-pointer place-items-center rounded-lg text-muted-foreground outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
        danger ? "hover:bg-destructive/12 hover:text-destructive" : "hover:bg-brand-violet/15 hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

function Row({ active, busy, onSelect, actions, top, children }: { active: boolean; busy: boolean; onSelect: () => void; actions: ReactNode; top?: boolean; children: ReactNode }) {
  return (
    <li className="group relative">
      <button
        type="button"
        onClick={onSelect}
        disabled={busy && !active}
        aria-current={active || undefined}
        className={cn(
          "relative flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 [@media(hover:none)]:pr-[5.5rem]",
          active ? "bg-accent" : "hover:bg-accent/50",
        )}
      >
        {active && <span className="absolute inset-y-2.5 left-0 w-[3px] rounded-full bg-gradient-to-b from-brand-violet to-brand-cyan" />}
        {children}
      </button>
      {!busy && (
        <div className={cn("absolute right-2 flex items-center gap-0.5 rounded-lg p-0.5 opacity-0", top ? "top-1.5" : "top-1/2 -translate-y-1/2", " transition-opacity group-focus-within:opacity-100 group-hover:opacity-100", active ? "bg-accent" : "bg-popover/95 shadow-sm ring-1 ring-border/60")}>
          {actions}
        </div>
      )}
    </li>
  );
}

export const PersonList = memo(function PersonList({
  people,
  photos,
  selectedId,
  busy,
  onSelect,
  onAddAnecdote,
  onDelete,
}: {
  people: PersonRecord[];
  photos: Map<string, Photo>;
  selectedId: string;
  busy: boolean;
  onSelect: (id: string) => void;
  onAddAnecdote: (id: string) => void;
  onDelete: (person: PersonRecord) => void;
}) {
  const L = t.people.list;
  return (
    <ul className="space-y-0.5">
      {people.map((p) => {
        const sub = subtitle(p);
        return (
          <Row
            key={p.id}
            active={p.id === selectedId}
            busy={busy}
            onSelect={() => onSelect(p.id)}
            actions={
              <>
                <Action label={L.quickAnecdote} onClick={() => onAddAnecdote(p.id)}>
                  <MessageSquarePlus className="size-3.5" />
                </Action>
                <Action label={L.quickDelete} onClick={() => onDelete(p)} danger>
                  <Trash2 className="size-3.5" />
                </Action>
              </>
            }
          >
            <PersonAvatar id={p.id} name={p.name} photo={photos.get(p.id)} className="size-10 rounded-xl" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-medium text-foreground">{p.name}</span>
              <span className="block truncate text-[12px] text-muted-foreground">{sub || " "}</span>
            </span>
            {(p.anecdotes > 0 || p.experiences > 0) && (
              <span className="flex shrink-0 items-center gap-2 text-[11.5px] text-muted-foreground tabular-nums transition-opacity group-hover:opacity-0 [@media(hover:none)]:hidden">
                {p.anecdotes > 0 && (
                  <span className="flex items-center gap-1" title={L.anecdotes(p.anecdotes)}>
                    <MessageSquareQuote className="size-3.5 text-brand-cyan/80" /> {p.anecdotes}
                  </span>
                )}
                {p.experiences > 0 && (
                  <span className="flex items-center gap-1" title={L.talks(p.experiences)}>
                    <Mic className="size-3.5 text-brand-lavender/80" /> {p.experiences}
                  </span>
                )}
              </span>
            )}
          </Row>
        );
      })}
    </ul>
  );
});

export const AnecdoteList = memo(function AnecdoteList({
  anecdotes,
  photos,
  selectedId,
  busy,
  drafts,
  onSelect,
  onDelete,
}: {
  anecdotes: AnecdoteDto[];
  photos: Map<string, Photo>;
  selectedId: string;
  busy: boolean;
  drafts: ReadonlySet<string>;
  onSelect: (id: string) => void;
  onDelete: (anecdote: AnecdoteDto) => void;
}) {
  return (
    <ul className="space-y-0.5">
      {anecdotes.map((a) => {
        const text = anecdoteText(a);
        return (
          <Row
            key={a.id}
            active={a.id === selectedId}
            busy={busy}
            onSelect={() => onSelect(a.id)}
            top
            actions={
              <Action label={t.people.list.quickDelete} onClick={() => onDelete(a)} danger>
                <Trash2 className="size-3.5" />
              </Action>
            }
          >
            <PersonAvatar id={a.teller.personId ?? a.teller.name} name={a.teller.name} photo={a.teller.personId ? photos.get(a.teller.personId) : undefined} className="size-10 self-start rounded-xl" />
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-2">
                <span className="truncate text-[13.5px] font-medium text-foreground">{a.teller.name}</span>
                <span className="shrink-0 text-[11.5px] text-muted-foreground tabular-nums transition-opacity group-hover:opacity-0 [@media(hover:none)]:hidden">{whenLabel(a.when)}</span>
              </span>
              <span className={cn("mt-0.5 line-clamp-2 block text-[12.5px] leading-5", text ? "text-muted-foreground" : "text-muted-foreground/60 italic")}>{text || (a.hasAudio ? t.questions.entry.text.hintWithAudio : "…")}</span>
            </span>
            {drafts.has(a.id) && <DraftBadge label={t.questions.draft} className="self-start" />}
          </Row>
        );
      })}
    </ul>
  );
});
