import { t } from "@/i18n";
import { ConfirmAction } from "@/components/ui/confirm-action";

export type Pending = { kind: "task" | "helper" | "job"; name: string; run: () => void | Promise<unknown> };

export function ConfirmStop({ pending, onClose }: { pending: Pending | null; onClose: () => void }) {
  const L = t.chat.activity.confirm;
  const copy = pending ? L[pending.kind] : null;
  return <ConfirmAction open={pending !== null} copy={pending && copy ? { title: copy.title, body: copy.body(pending.name), action: copy.action, cancel: L.keep } : null} run={() => pending?.run()} onClose={onClose} />;
}
