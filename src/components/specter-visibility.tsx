import { useEffect, useState } from "react";

import { api } from "@/lib/api";
import { t } from "@/i18n";
import { errorText } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { Toggle } from "@/components/chat/toggle";

let known: Set<string> | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function publish(list: string[]) {
  known = new Set(list);
  for (const listen of listeners) listen();
}

function load(): Promise<void> {
  loading ??= api.spectersHidden().then(publish, () => {
    loading = null;
  });
  return loading;
}

function useHidden(key: string): boolean | null {
  const [, tick] = useState(0);
  useEffect(() => {
    const listen = () => tick((n) => n + 1);
    listeners.add(listen);
    void load();
    return () => {
      listeners.delete(listen);
    };
  }, []);
  return known ? known.has(key) : null;
}

export function SpecterVisibility({ recordKey, item = false, className }: { recordKey: string; item?: boolean; className?: string }) {
  const H = t.collective.specters.hide;
  const hidden = useHidden(recordKey);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function change(next: boolean) {
    setBusy(true);
    setError(null);
    try {
      publish(await api.spectersSetHidden(recordKey, next));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={cn("space-y-1", className)}>
      <Toggle checked={hidden ?? false} disabled={hidden === null || busy} onChange={(next) => void change(next)} label={H.label} description={item ? H.item : H.record} />
      {error && (
        <p role="alert" className="pl-12 text-[11.5px] leading-4 text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
