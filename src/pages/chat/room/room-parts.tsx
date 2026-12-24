import { createContext, useContext, useMemo, type ReactNode } from "react";
import { AlertTriangle, PackageCheck, Users } from "lucide-react";

import { t } from "@/i18n";
import type { ChatAttachmentRef, RoomOrigin, RoomRefusal } from "@/lib/api";
import { displayName } from "@/lib/human-text";
import { cn } from "@/lib/utils";
import { Avatar, photoSrc } from "@/components/ui/avatar";
import { shortId } from "@/components/chat/collective/shared";
import { ReceivedFiles } from "@/pages/chat/talk/talk-parts";
import { clock } from "@/pages/chat/helpers";

export type RoomFace = { name: string; photo: string | null };

const RoomFaces = createContext<Map<string, RoomFace>>(new Map());

export function RoomFacesScope({ faces, children }: { faces: Map<string, RoomFace>; children: ReactNode }) {
  return <RoomFaces.Provider value={faces}>{children}</RoomFaces.Provider>;
}

export function useRoomFaces(): Map<string, RoomFace> {
  return useContext(RoomFaces);
}

function nameIn(room: RoomOrigin | undefined, faces: Map<string, RoomFace>, id: string): string {
  if (room && id === room.me) return t.chat.talk.room.you;
  return room?.people.find((p) => p.id === id)?.name || faces.get(id)?.name || shortId(id);
}

export function namesOf(ids: string[], name: (id: string) => string): string {
  return ids.map(name).join(", ");
}

export function RoomTo({ to, room }: { to?: string[]; room?: RoomOrigin }) {
  const faces = useRoomFaces();
  const ids = to ?? room?.to ?? [];
  if (ids.length === 0) return null;
  return (
    <span className="flex max-w-[80%] items-center gap-1.5 text-[11.5px] text-muted-foreground">
      <Users className="size-3 shrink-0" aria-hidden="true" />
      <span className="truncate">{t.chat.talk.room.toLine(namesOf(ids, (id) => nameIn(room, faces, id)))}</span>
    </span>
  );
}

function refusalLine(r: RoomRefusal, faces: Map<string, RoomFace>): { name: string | null; why: string } {
  const known = r.peer ? faces.get(r.peer)?.name : undefined;
  const stored = r.name && !/^[0-9a-f]{12}$/.test(r.name) ? r.name : null;
  const name = known || stored;
  if (r.why) return { name: r.peer ? name : null, why: r.why };
  const cut = r.peer ? r.text.indexOf(": ") : -1;
  return cut > 0 ? { name: name ?? null, why: r.text.slice(cut + 2) } : { name: null, why: r.text };
}

export function RoomRefused({ refused }: { refused: RoomRefusal[] }) {
  const R = t.chat.talk.room;
  const faces = useRoomFaces();
  return (
    <div role="status" className="w-full max-w-md rounded-xl border border-warning/25 bg-[var(--warning-soft)] px-3.5 py-3 text-left" aria-label={R.refusedLabel}>
      <p className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
        <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden="true" />
        {R.refusedLabel}
      </p>
      <ul className="mt-1.5 space-y-1 pl-6">
        {refused.map((r, i) => (
          <li key={`${r.reason}-${r.peer ?? i}`} className="text-[12.5px] leading-5 text-foreground/85 [overflow-wrap:anywhere]">
            {(() => {
              const line = refusalLine(r, faces);
              return line.name ? (
                <>
                  <span className="font-medium text-foreground">{line.name}</span>
                  <span className="text-muted-foreground"> · </span>
                  {line.why}
                </>
              ) : (
                line.why
              );
            })()}
          </li>
        ))}
      </ul>
      <p className="mt-2 pl-6 text-[11.5px] text-muted-foreground">{R.wentToNobody}</p>
    </div>
  );
}

export function RoomHeard({ room, attachments, at }: { room: RoomOrigin; attachments: ChatAttachmentRef[]; at: number }) {
  const faces = useRoomFaces();
  const byId = useMemo(() => new Map(attachments.map((a) => [a.id, a])), [attachments]);
  return (
    <li className="list-none" aria-label={t.chat.talk.room.heardLabel}>
      <p className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
        <Users className="size-3" aria-hidden="true" />
        {t.chat.talk.room.heardTitle}
      </p>
      <ol className="space-y-3 border-l-2 border-border/60 pl-3">
        {room.said.map((line, i) => {
          const name = line.name || nameIn(room, faces, line.from);
          if (line.delivered) {
            return (
              <li key={`${line.at}-${i}`} className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
                <PackageCheck className="size-3.5 text-success" aria-hidden="true" />
                {line.text}
              </li>
            );
          }
          const files = line.files.map((f) => byId.get(f.id)).filter((f): f is ChatAttachmentRef => Boolean(f));
          return (
            <li key={`${line.at}-${i}`} className="flex gap-2.5">
              <Avatar seed={line.from || "?"} name={displayName(name)} src={photoSrc(faces.get(line.from)?.photo)} className="mt-0.5 size-6 rounded-full text-[10px]" />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="flex min-w-0 items-center gap-1.5 text-[12px]">
                  <span className="truncate font-semibold text-foreground/85">{name}</span>
                  {line.to.length > 0 && <span className="truncate text-muted-foreground">{t.chat.talk.room.toLine(namesOf(line.to, (id) => nameIn(room, faces, id)))}</span>}
                  <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{clock(line.at)}</span>
                </p>
                {files.length > 0 && <ReceivedFiles items={files} at={at} />}
                {line.text && <div className="w-fit max-w-[85%] rounded-2xl rounded-tl-md bg-card/50 px-3.5 py-2 text-[13.5px] leading-[1.6] whitespace-pre-wrap text-foreground/90 ring-1 ring-inset ring-border/60 [overflow-wrap:anywhere]">{line.text}</div>}
              </div>
            </li>
          );
        })}
      </ol>
    </li>
  );
}

export function FaceStack({ ids, faces, size = "size-7", max = 4 }: { ids: string[]; faces: Map<string, RoomFace>; size?: string; max?: number }) {
  const shown = ids.slice(0, max);
  return (
    <span className="flex shrink-0 -space-x-2">
      {shown.map((id) => (
        <Avatar key={id} seed={id} name={displayName(faces.get(id)?.name)} src={photoSrc(faces.get(id)?.photo)} className={cn(size, "rounded-full text-[10px] ring-2 ring-background")} />
      ))}
      {ids.length > max && <span className={cn(size, "grid place-items-center rounded-full bg-muted text-[10px] font-medium text-muted-foreground ring-2 ring-background")}>+{ids.length - max}</span>}
    </span>
  );
}
