import type { ReactNode } from "react";
import { Check, Loader2, Save, Trash2, Undo2 } from "lucide-react";

import { shortcutLabel } from "@/lib/platform";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export type SaveState = "dirty" | "saved" | "waiting";

export interface SaveBarProps {
  state: SaveState;
  message: string;
  short?: string;
  shortcut?: (keys: string) => string;
  saveLabel: string;
  saveIcon?: ReactNode;
  saving: boolean;
  canSave: boolean;
  onSave: () => void;
  discardLabel?: string;
  onDiscard?: () => void;
  removeLabel?: string;
  onRemove?: () => void;
  disabled?: boolean;
  className?: string;
}

export function isSaveShortcut(e: { key: string; metaKey: boolean; ctrlKey: boolean }): boolean {
  return (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s";
}

export function SaveBar({ state, message, short, shortcut, saveLabel, saveIcon, saving, canSave, onSave, discardLabel, onDiscard, removeLabel, onRemove, disabled, className }: SaveBarProps) {
  return (
    <div data-save-bar className={cn("sticky bottom-0 z-10 -mx-2 bg-gradient-to-t from-background via-background/90 to-transparent px-2 pt-8 pb-2", className)}>
      <div className="flex items-center justify-between gap-3 rounded-2xl bg-popover/95 px-4 py-2.5 shadow-[0_16px_40px_-20px_rgb(0_0_0/0.9)] ring-1 ring-inset ring-border/70 backdrop-blur-xl">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          {onRemove && removeLabel && (
            <Button variant="ghost" size="sm" onClick={onRemove} disabled={disabled || saving} className="-ml-2 text-destructive hover:bg-destructive/10 hover:text-destructive">
              <Trash2 /> <span className="max-sm:sr-only">{removeLabel}</span>
            </Button>
          )}
          <span className="flex min-w-0 items-center gap-2 text-[12.5px] [&>span:nth-child(2)]:truncate" aria-live="polite">
            {state === "dirty" ? (
              <>
                <span className="size-2 shrink-0 rounded-full bg-warning" />
                <span className="text-warning">{short ? <><span className="max-sm:hidden">{message}</span><span className="sm:hidden">{short}</span></> : message}</span>
              </>
            ) : state === "saved" ? (
              <>
                <Check className="size-3.5 shrink-0 text-success" />
                <span className="text-muted-foreground">{short ? <><span className="max-sm:hidden">{message}</span><span className="sm:hidden">{short}</span></> : message}</span>
              </>
            ) : (
              <>
                <span className="size-2 shrink-0 rounded-full bg-muted-foreground/50" />
                <span className="text-muted-foreground">{short ? <><span className="max-sm:hidden">{message}</span><span className="sm:hidden">{short}</span></> : message}</span>
              </>
            )}
            {shortcut && <span className="hidden text-muted-foreground/70 sm:inline">· {shortcut(shortcutLabel("S"))}</span>}
          </span>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {onDiscard && discardLabel && (
            <Button variant="ghost" size="sm" onClick={onDiscard} disabled={disabled || saving}>
              <Undo2 /> <span className="max-sm:sr-only">{discardLabel}</span>
            </Button>
          )}
          <Button size="sm" onClick={onSave} disabled={disabled || saving || !canSave}>
            {saving ? <Loader2 className="animate-spin" /> : (saveIcon ?? <Save />)} {saveLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
