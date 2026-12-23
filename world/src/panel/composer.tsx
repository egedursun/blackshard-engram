import { useMemo } from "react";

import { Composer as ComposerView, type ComposerLabels } from "../ui/chat/composer";
import { size } from "./controller";
import { useController, usePanel, useTr } from "./hooks";

export function Composer() {
  const c = useController();
  const tr = useTr();
  const draft = usePanel((p) => p.ui.draft);
  const ready = usePanel((p) => p.canSend());
  const answering = usePanel((p) => p.state.chat.answering);
  const selected = usePanel((p) => p.state.selected);
  const pending = usePanel((p) => p.ui.pending);
  const files = useMemo(() => pending.map((p) => ({ key: p.key, name: p.name, note: size(p.size), ready: p.view !== null })), [pending]);
  const labels: ComposerLabels = useMemo(
    () => ({
      placeholder: tr("placeholder"),
      attach: tr("attach"),
      send: tr("send"),
      queue: tr("queueAdd"),
      sendNow: tr("sendNow"),
      sendNowHint: tr("sendNowHint"),
      stop: tr("stop"),
      stopping: tr("stopping"),
      removeFile: tr("removeFile"),
      preparing: tr("preparing"),
      hint: tr("newLineHint"),
    }),
    [tr],
  );
  return (
    <ComposerView
      value={draft}
      onChange={(v) => c.setDraft(v)}
      onSend={(now) => c.send(now)}
      onStop={() => c.stop()}
      onFiles={(f) => void c.attach(f)}
      onRemove={(key) => c.unpick(Number(key))}
      files={files}
      running={answering}
      canSend={ready}
      labels={labels}
      focusKey={selected}
    />
  );
}
