import { lazy, Suspense, useCallback, type ReactNode } from "react";

import type { ActivityRecord } from "../protocol";
import { CollectiveEpoch, CollectiveTick } from "../ui/chat/collective/ticks";
import { usePanel } from "./hooks";

export const CONTACT_TOOL = "engram_contact";

export const ROOM_TOOLS = ["engram_room_open", "engram_room_ask"];

const ContactFrame = lazy(() => import("../ui/chat/collective/contact-frame").then((m) => ({ default: m.ContactFrame })));

const RoomFrames = lazy(() => import("../ui/chat/collective/room-frame").then((m) => ({ default: m.RoomFrames })));

export function CollectiveTicks({ children }: { children: ReactNode }) {
  const ticks = usePanel((p) => p.state.collective);
  const epoch = usePanel((p) => p.state.collectiveEpoch);
  const tick = useCallback((chat: string) => ticks.get(chat) ?? 0, [ticks]);
  return (
    <CollectiveEpoch.Provider value={epoch}>
      <CollectiveTick.Provider value={tick}>{children}</CollectiveTick.Provider>
    </CollectiveEpoch.Provider>
  );
}

export function Rooms({ records }: { records: readonly ActivityRecord[] }) {
  const rooms = records.filter((r) => ROOM_TOOLS.includes(r.name) && r.status !== "denied" && r.status !== "declined");
  if (!rooms.length) return null;
  return (
    <CollectiveTicks>
      <Suspense fallback={null}>
        <RoomFrames records={rooms} />
      </Suspense>
    </CollectiveTicks>
  );
}

export function Contacts({ records }: { records: readonly ActivityRecord[] }) {
  const contacts = records.filter((r) => r.name === CONTACT_TOOL && r.status !== "denied" && r.status !== "declined");
  if (!contacts.length) return null;
  return <ContactList contacts={contacts} />;
}

function ContactList({ contacts }: { contacts: readonly ActivityRecord[] }) {
  const messages = usePanel((p) => p.state.messages);
  return (
    <CollectiveTicks>
      <Suspense fallback={null}>
      <div data-contacts className="flex flex-col gap-2">
        {contacts.map((r) => (
          <ContactFrame key={r.id} input={r.input} result={r.result} running={r.status === "running"} failed={r.status === "error" || r.status === "cancelled"} at={r.started_at} messages={messages} />
        ))}
      </div>
      </Suspense>
    </CollectiveTicks>
  );
}
