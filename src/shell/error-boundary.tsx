import { Component, type ReactNode } from "react";
import { RefreshCw, RotateCcw } from "lucide-react";

import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { ShardMark } from "@/components/icons";
import { Button } from "@/components/ui/button";

interface Props {
  children: ReactNode;
  resetKey?: unknown;
  fullScreen?: boolean;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidUpdate(prev: Props) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return <CrashScreen error={error} fullScreen={this.props.fullScreen} onRetry={() => this.setState({ error: null })} />;
  }
}

function CrashScreen({ error, fullScreen, onRetry }: { error: Error; fullScreen?: boolean; onRetry: () => void }) {
  return (
    <div role="alert" className={cn("grid min-h-0 flex-1 place-items-center overflow-y-auto p-8 scrollbar-thin", fullScreen && "h-full")}>
      <div className="flex w-full max-w-md flex-col items-center text-center">
        <span className="glass grid size-16 place-items-center rounded-[20px] ring-1 ring-inset ring-white/10">
          <ShardMark className="h-10 w-auto opacity-90" />
        </span>
        <h1 className="mt-6 text-[22px] leading-tight font-semibold tracking-[-0.02em] text-foreground">{t.shell.crash.title}</h1>
        <p className="mt-2.5 text-pretty text-[14px] leading-6 text-muted-foreground">{t.shell.crash.body}</p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-2">
          <Button onClick={onRetry}>
            <RotateCcw /> {t.shell.crash.retry}
          </Button>
          <Button variant="outline" onClick={() => window.location.reload()}>
            <RefreshCw /> {t.shell.crash.reload}
          </Button>
        </div>
        {error.message && (
          <details className="group mt-8 w-full rounded-xl bg-background/40 text-left ring-1 ring-inset ring-border/70">
            <summary className="cursor-pointer list-none rounded-xl px-4 py-2.5 text-[12.5px] font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
              {t.shell.crash.details}
            </summary>
            <pre className="max-h-48 overflow-auto border-t border-border/60 px-4 py-3 font-mono text-[11.5px] leading-5 break-words whitespace-pre-wrap text-foreground/80 select-text scrollbar-thin">
              {error.message}
            </pre>
          </details>
        )}
      </div>
    </div>
  );
}
