import { createContext, useContext, type ReactNode } from "react";

import { t } from "@/i18n";
import { usePersistentState } from "@/lib/use-persistent-state";
import { Segmented } from "@/components/ui/segmented";

export type Side = "before" | "after";

export const KesitSlot = createContext<ReactNode>(null);

export function useKesitSlot(): ReactNode {
  return useContext(KesitSlot);
}

const isSide = (v: unknown): v is Side => v === "before" || v === "after";

export function kesitOpenKey(profileId: string, page: string): string {
  return `blackshard.kesit.open.${page}.${profileId}`;
}

export function useKesit(profileId: string, page: string): [Side, (side: Side) => void] {
  return usePersistentState<Side>(`blackshard.kesit.${page}.${profileId}`, "before", isSide);
}

export function KesitSwitch({ value, onChange }: { value: Side; onChange: (side: Side) => void }) {
  return (
    <Segmented
      value={value}
      onChange={onChange}
      label={t.post.kesit.label}
      options={[
        { value: "before", label: t.post.kesit.before },
        { value: "after", label: t.post.kesit.after },
      ]}
    />
  );
}
