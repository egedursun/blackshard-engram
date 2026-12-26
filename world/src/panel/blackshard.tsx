import { useState } from "react";
import { AppWindow, Settings2 } from "lucide-react";

import { Alert } from "../ui/alert";
import { Button } from "../ui/button";
import type { BlackShardState, ConnectionView } from "../protocol";
import { desktopBridge } from "./desktop";
import { useController, usePanel, useTr } from "./hooks";
import { platformOf } from "./keys";
import { say, type Key } from "./strings";

export type Action = "front" | "setup" | null;

export const CLOSED_BY_BLACKSHARD: readonly string[] = ["world_closed_unreachable", "world_closed_restarting", "world_closed_locked"];

export const COPY: Record<Exclude<BlackShardState, "ready">, { short: Key; full: Key; title: Key; body: Key | null; tone: "warn" | "bad"; action: Action }> = {
  restarting: { short: "bsRestartingShort", full: "bsRestarting", title: "bsRestartingTitle", body: "bsRestartingBody", tone: "warn", action: null },
  unreachable: { short: "bsUnreachableShort", full: "bsUnreachable", title: "bsUnreachableTitle", body: "bsUnreachableBody", tone: "bad", action: null },
  locked: { short: "bsLockedShort", full: "bsLocked", title: "bsLockedTitle", body: "bsLockedBody", tone: "warn", action: "front" },
  setup: { short: "bsSetupShort", full: "bsSetup", title: "bsSetupTitle", body: null, tone: "warn", action: "setup" },
};

export function blackshardOf(connection: ConnectionView | null | undefined): BlackShardState {
  return connection?.blackshard ?? "ready";
}

export function stepsOf(connection: ConnectionView | null | undefined): "setup" | "reconnect" | null {
  const hooks = connection?.hooks;
  return blackshardOf(connection) === "setup" && (hooks === "setup" || hooks === "reconnect") ? hooks : null;
}

export function canBringForward(win: Window | null | undefined): boolean {
  return desktopBridge(win) !== null && platformOf(win?.navigator) === "mac";
}

export function BlackShardNotice() {
  const c = useController();
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const local = usePanel((p) => p.ui.local === true);
  const socket = usePanel((p) => p.state.socket);
  const connection = usePanel((p) => p.state.connection);
  const [missed, setMissed] = useState(false);
  const state = blackshardOf(connection);
  if (!connection || socket !== "open" || state === "ready") return null;
  const copy = COPY[state];
  const steps = stepsOf(connection);
  const win = c.doc.defaultView;
  const front = copy.action === "front" && canBringForward(win);
  const bring = () => {
    const invoke = desktopBridge(win);
    if (!invoke) return;
    void invoke<boolean>("screen_blackshard_front", { connection: connection.connection_id }).then(
      (done) => setMissed(!done),
      () => setMissed(true),
    );
  };
  const body = copy.body ? tr(copy.body) : connection.warning ? say(lang, connection.warning) : null;
  const title = steps ? tr(steps === "setup" ? "stepsOffTitle" : "stepsMissingTitle") : tr(copy.title);
  return (
    <Alert tone={copy.tone === "bad" ? "destructive" : "warning"} title={title} data-warning={steps ? `steps_${steps}` : `blackshard_${state}`} data-blackshard={state} className="px-3.5 py-2.5 [&_[data-slot=alert-icon]]:size-4">
      {body && <p data-blackshard-body>{body}</p>}
      {copy.action === "setup" && !local && !steps && <p data-blackshard-body>{tr("bsSetupRemote")}</p>}
      {front && (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <Button variant="secondary" size="sm" data-action="blackshard-front" onClick={bring}>
            <AppWindow className="size-3.5" /> {tr("bsFront")}
          </Button>
          {missed && (
            <span data-blackshard-missed className="text-[12px] text-muted-foreground">
              {tr("bsFrontFailed")}
            </span>
          )}
        </div>
      )}
      {copy.action === "setup" && local && (
        <div className="mt-2">
          <Button variant="secondary" size="sm" data-action="blackshard-setup" onClick={() => c.openSetup(connection.connection_id)}>
            <Settings2 className="size-3.5" /> {tr("openSetup")}
          </Button>
        </div>
      )}
    </Alert>
  );
}
