import { lazy } from "react";
import { Inbox, MessagesSquare } from "lucide-react";

import { Segmented } from "../ui/segmented";
import { useLang } from "../ui/i18n";
import { t } from "./strings";

export type ChatTab = "own" | "in";

export const AgentThreads = lazy(() => import("../ui/chat/collective/agent-threads").then((m) => ({ default: m.AgentThreads })));

export function ChatTabs({ value, onChange }: { value: ChatTab; onChange: (tab: ChatTab) => void }) {
  const lang = useLang();
  const tr = (key: Parameters<typeof t>[1]) => t(lang, key);
  return (
    <Segmented<ChatTab>
      fill
      label={tr("tabsLabel")}
      value={value}
      onChange={onChange}
      options={[
        { value: "own", label: tr("tabOwn"), icon: MessagesSquare, iconClassName: "text-brand-lavender", hint: tr("tabHintOwn") },
        { value: "in", label: tr("tabIn"), icon: Inbox, iconClassName: "text-brand-pink", hint: tr("tabHintIn") },
      ]}
    />
  );
}
