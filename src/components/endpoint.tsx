import { Check, Copy, X } from "lucide-react";

import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { useCopy } from "@/components/chat/use-copy";
import { CodeBlock } from "@/components/code";

function parts(url: string): { origin: string; host: string; base: string; secret: string } | null {
  try {
    const u = new URL(url);
    const segments = u.pathname.split("/").filter(Boolean);
    const secret = segments.length > 1 ? (segments.pop() ?? "") : "";
    return { origin: `${u.protocol}//`, host: u.host, base: `/${segments.join("/")}${secret ? "/" : ""}`, secret };
  } catch {
    return null;
  }
}

function shortSecret(secret: string): string {
  return secret.length > 18 ? `${secret.slice(0, 8)}…${secret.slice(-6)}` : secret;
}

export function Endpoint({ url, method = "POST", pendingLabel }: { url: string; method?: string; pendingLabel?: string }) {
  const [copied, copy, failed] = useCopy();
  const p = parts(url);
  const label = failed ? t.common.copyFailed : copied ? t.common.copied : t.common.copy;
  return (
    <div className="flex min-w-0 items-center gap-2.5 rounded-lg bg-background/60 py-1.5 pr-1.5 pl-2 ring-1 ring-inset ring-border/70">
      <span className="shrink-0 rounded-md bg-brand-cyan/12 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold tracking-wide text-brand-cyan ring-1 ring-inset ring-brand-cyan/30">{method}</span>
      <code className="min-w-0 flex-1 truncate font-mono text-[12.5px] leading-6" title={pendingLabel ? undefined : url}>
        {p ? (
          <>
            <span className="text-muted-foreground/70">{p.origin}</span>
            <span className="text-foreground">{p.host}</span>
            <span className="text-brand-lavender">{p.base}</span>
            {pendingLabel ? <span className="rounded border border-dashed border-border px-1.5 py-px font-sans text-[11px] text-muted-foreground">{pendingLabel}</span> : <span className="text-muted-foreground">{shortSecret(p.secret)}</span>}
          </>
        ) : (
          url
        )}
      </code>
      {failed && (
        <span role="alert" className="shrink-0 text-[11.5px] text-destructive">
          {t.common.copyFailed}
        </span>
      )}
      {!pendingLabel && (
        <button
          type="button"
          onClick={() => copy(url)}
          aria-label={label}
          title={label}
          className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground ring-1 ring-inset ring-border/70 outline-none transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          {failed ? <X className="size-3.5 text-destructive" /> : copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
        </button>
      )}
    </div>
  );
}

export function curlExample(url: string, sample: string): string {
  return `curl -X POST '${url}' \\\n  -H 'Content-Type: application/json' \\\n  -d '{"event": "${sample}"}'`;
}

export function EndpointExample({ url, sample, title, className }: { url: string; sample: string; title: string; className?: string }) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <p className="text-[12px] font-medium text-muted-foreground">{title}</p>
      <CodeBlock code={curlExample(url, sample)} lang="bash" wrap />
    </div>
  );
}
