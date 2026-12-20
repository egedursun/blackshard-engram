import type { ReactNode } from "react";

import type { PersonRecord, PostKind } from "@/lib/api";

import { AfterPage } from "./after-page";
import { KesitSlot, KesitSwitch, useKesit } from "./kesit";

export function KesitArea({ profileId, page, kinds, people, onOpenChat, children }: { profileId: string; page: string; kinds: PostKind[]; people: PersonRecord[]; onOpenChat?: (sessionId: string) => void; children: ReactNode }) {
  const [side, setSide] = useKesit(profileId, page);
  return <KesitSlot.Provider value={<KesitSwitch value={side} onChange={setSide} />}>{side === "before" ? children : <AfterPage key={page} kinds={kinds} people={people} onOpenChat={onOpenChat} />}</KesitSlot.Provider>;
}
