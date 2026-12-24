import { ConfirmAction } from "../ui/confirm-action";
import { useControlWords } from "./controls-words";
import { usePanel } from "./hooks";
import { problemOf, sayProblem } from "./library-api";

export type Pending = { kind: "task" | "helper" | "job"; name: string; run: () => Promise<unknown> };

export function ConfirmStop({ pending, onClose }: { pending: Pending | null; onClose: () => void }) {
  const w = useControlWords().confirm;
  const lang = usePanel((p) => p.ui.lang);
  const copy = pending ? w[pending.kind] : null;
  return (
    <ConfirmAction
      open={pending !== null}
      copy={pending && copy ? { title: copy.title, body: copy.body(pending.name), action: copy.action, cancel: w.keep, content: { "data-confirm-stop": pending.kind }, confirm: { "data-confirm-stop-action": true } } : null}
      run={() => pending?.run()}
      failure={(err) => sayProblem(problemOf(err), lang)}
      onClose={onClose}
    />
  );
}
