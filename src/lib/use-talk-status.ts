import { useEffect, useState } from "react";

import { api, type TalkStatus } from "@/lib/api";

export function useTalkStatus(installed: boolean): TalkStatus | null {
  const [status, setStatus] = useState<TalkStatus | null>(null);
  useEffect(() => {
    if (!installed) {
      setStatus(null);
      return;
    }
    let alive = true;
    api
      .talkStatus()
      .then((s) => alive && setStatus(s))
      .catch(() => alive && setStatus(null));
    return () => {
      alive = false;
    };
  }, [installed]);
  return status;
}
