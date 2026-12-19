import { useEffect, useState } from "react";

import { api } from "@/lib/api";
import { t } from "@/i18n";
import { errorText } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { Toggle } from "@/components/chat/toggle";
import { InlineError } from "@/components/ui/inline-error";

let known: Set<string> | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

let failed: string | null = null;

function notify() {
  for (const listen of listeners) listen();
}

function publish(list: string[]) {
  known = new Set(list);
  failed = null;
  notify();
}

function load(): Promise<void> {
  loading ??= api.spectersHidden().then(publish, (err) => {
    loading = null;
    failed = errorText(err);
    notify();
  });
  return loading;
}

function retry() {
  failed = null;
  notify();
  void load();
}

function useHidden(key: string): { hidden: boolean | null; failed: string | null } {
  const [, tick] = useState(0);
  useEffect(() => {
    const listen = () => tick((n) => n + 1);
    listeners.add(listen);
    void load();
    return () => {
      listeners.delete(listen);
    };
  }, []);
  return { hidden: known ? known.has(key) : null, failed: known ? null : failed };
}

export function SpecterVisibility({ recordKey, item = false, className }: { recordKey: string; item?: boolean; className?: string }) {
  const H = t.collective.specters.hide;
  const { hidden, failed: loadError } = useHidden(recordKey);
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
      <InlineError message={loadError} onRetry={retry} className="pl-12 text-[11.5px] leading-4" />
    </div>
  );
}
