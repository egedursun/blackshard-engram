import { useCallback, type ReactNode } from "react";

import type { ActivityRecord } from "../protocol";
import { CollectiveTick } from "../ui/chat/collective/shared";
import { ContactFrame } from "../ui/chat/collective/contact-frame";
import { usePanel } from "./hooks";

export const CONTACT_TOOL = "engram_contact";

export function CollectiveTicks({ children }: { children: ReactNode }) {
  const ticks = usePanel((p) => p.state.collective);
  const tick = useCallback((chat: string) => ticks.get(chat) ?? 0, [ticks]);
  return <CollectiveTick.Provider value={tick}>{children}</CollectiveTick.Provider>;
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
      <div data-contacts className="flex flex-col gap-2">
        {contacts.map((r) => (
          <ContactFrame key={r.id} input={r.input} result={r.result} running={r.status === "running"} failed={r.status === "error" || r.status === "cancelled"} at={r.started_at} messages={messages} />
        ))}
      </div>
    </CollectiveTicks>
  );
}
