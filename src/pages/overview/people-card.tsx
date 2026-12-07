import { useMemo } from "react";
import { CalendarHeart, Contact, MessageSquareQuote } from "lucide-react";

import type { AnecdoteDto, Photo, PersonRecord } from "@/lib/api";
import { anecdoteText, daysUntil, formatPersonDate, photoOf } from "@/lib/people";
import { whenLabel } from "@/lib/memory-when";
import { formatInteger } from "@/lib/format";
import { t } from "@/i18n";
import { Section } from "@/components/ui/section";
import { Text } from "@/components/ui/typography";
import { PersonAvatar } from "@/components/people/person-avatar";

import { EmptyLine, SectionLink } from "./section-link";

const HORIZON = 30;

export function PeopleCard({
  people,
  anecdotes,
  photos,
  onOpen,
  onOpenPerson,
  onOpenAnecdote,
}: {
  people: PersonRecord[];
  anecdotes: AnecdoteDto[];
  photos: Photo[];
  onOpen: () => void;
  onOpenPerson: (id: string) => void;
  onOpenAnecdote: (id: string) => void;
}) {
  const O = t.people.overview;
  const avatars = useMemo(() => photoOf(photos, "person"), [photos]);
  const upcoming = useMemo(() => {
    const now = new Date();
    return people
      .flatMap((p) => p.dates.map((d) => ({ p, d, days: daysUntil(d, now) })))
      .filter((x) => x.days <= HORIZON)
      .sort((a, b) => a.days - b.days)
      .slice(0, 5);
  }, [people]);
  const latest = useMemo(() => [...anecdotes].sort((a, b) => b.createdAt - a.createdAt).slice(0, 3), [anecdotes]);
  const tellers = useMemo(() => new Set(anecdotes.map((a) => a.teller.personId ?? a.teller.name)).size, [anecdotes]);

  return (
    <Section title={O.title} description={O.description} actions={<SectionLink label={O.link} onClick={onOpen} />}>
      {people.length === 0 && anecdotes.length === 0 ? (
        <EmptyLine icon={<Contact className="size-5 shrink-0 text-muted-foreground" />}>{O.empty}</EmptyLine>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-muted-foreground">
            <span>
              {O.people} <span className="font-mono tabular-nums text-foreground">{formatInteger(people.length)}</span>
            </span>
            <span>
              {O.anecdotes} <span className="font-mono tabular-nums text-foreground">{formatInteger(anecdotes.length)}</span>
            </span>
            <span>
              {O.tellers} <span className="font-mono tabular-nums text-foreground">{formatInteger(tellers)}</span>
            </span>
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="space-y-2">
              <Text variant="caption" className="flex items-center gap-1.5">
                <CalendarHeart className="size-3.5 text-brand-pink" /> {O.upcoming}
              </Text>
              {upcoming.length === 0 ? (
                <Text variant="small">{O.noUpcoming}</Text>
              ) : (
                <ul className="space-y-1">
                  {upcoming.map(({ p, d, days }, i) => (
                    <li key={`${p.id}:${i}`}>
                      <button type="button" onClick={() => onOpenPerson(p.id)} className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 text-left outline-none hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring">
                        <PersonAvatar id={p.id} name={p.name} photo={avatars.get(p.id)} className="size-8 rounded-lg" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13.5px] text-foreground">{p.name}</span>
                          <span className="block truncate text-[12px] text-muted-foreground">
                            {d.label} · {formatPersonDate({ ...d, year: null })}
                          </span>
                        </span>
                        <span className="shrink-0 text-[12px] font-medium text-brand-lavender">{days === 0 ? O.today : O.inDays(days)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="space-y-2">
              <Text variant="caption" className="flex items-center gap-1.5">
                <MessageSquareQuote className="size-3.5 text-brand-cyan" /> {O.latest}
              </Text>
              {latest.length === 0 ? (
                <Text variant="small">{t.people.list.emptyAnecdotes}</Text>
              ) : (
                <ul className="space-y-1">
                  {latest.map((a) => (
                    <li key={a.id}>
                      <button type="button" onClick={() => onOpenAnecdote(a.id)} className="w-full cursor-pointer rounded-lg px-2 py-1.5 text-left outline-none hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring">
                        <span className="block truncate text-[12px] text-muted-foreground">
                          {a.teller.name} · {whenLabel(a.when)}
                        </span>
                        <span className="line-clamp-1 block text-[13.5px] text-foreground">{anecdoteText(a) || "…"}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </Section>
  );
}
