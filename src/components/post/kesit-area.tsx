import { useState, type ReactNode } from "react";

import { prefs } from "@/lib/utils";

import type { PersonRecord, PostKind } from "@/lib/api";

import { AfterPage } from "./after-page";
import { KesitSlot, KesitSwitch, kesitOpenKey, useKesit } from "./kesit";

export function KesitArea({ profileId, page, kinds, people, birthDate, onOpenChat, onOpenArchive, onOpenSnapshot, children }: { profileId: string; page: string; kinds: PostKind[]; people: PersonRecord[]; birthDate?: string | null; onOpenChat?: (sessionId: string) => void; onOpenArchive?: (artifactId: string) => void; onOpenSnapshot?: (personId: string) => void; children: ReactNode }) {
  const [side, setSide] = useKesit(profileId, page);
  const [initialKey] = useState(() => {
    const key = kesitOpenKey(profileId, page);
    const wanted = prefs.get(key);
    prefs.remove(key);
    return wanted;
  });
  return <KesitSlot.Provider value={<KesitSwitch value={side} onChange={setSide} />}>{side === "before" ? children : <AfterPage key={page} initialKey={initialKey} kinds={kinds} people={people} birthDate={birthDate} onOpenChat={onOpenChat} onOpenArchive={onOpenArchive} onOpenSnapshot={onOpenSnapshot && ((id) => {
    setSide("before");
    onOpenSnapshot(id);
  })} />}</KesitSlot.Provider>;
}
