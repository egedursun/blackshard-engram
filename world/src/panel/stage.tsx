import { useEffect } from "react";

import { useController, useTr } from "./hooks";

export const STAGE_ID = "world";

export function StageLabel() {
  const c = useController();
  const tr = useTr();
  const label = tr("stageLabel");
  useEffect(() => {
    c.doc.getElementById(STAGE_ID)?.setAttribute("aria-label", label);
  }, [c, label]);
  return null;
}
