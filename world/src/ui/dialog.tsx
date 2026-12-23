import * as React from "react";
import { FloatingLayerContext } from "./floating-layer";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";

import { cn } from "./utils";
import { useUi } from "./i18n";

const Dialog = DialogPrimitive.Root;

function DialogContent({
  className,
  children,
  hideClose = false,
  onEscapeKeyDown,
  onOpenAutoFocus,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & { hideClose?: boolean }) {
  const t = useUi();
  const [layer, setLayer] = React.useState<HTMLElement | null>(null);
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/60 p-4 backdrop-blur-sm data-[state=open]:animate-overlay-in max-md:place-items-end max-md:p-0">
        <DialogPrimitive.Content
          ref={setLayer}
          tabIndex={-1}
          onOpenAutoFocus={(event) => {
            if (onOpenAutoFocus) {
              onOpenAutoFocus(event);
              return;
            }
            event.preventDefault();
            (event.currentTarget as HTMLElement | null)?.focus({ preventScroll: true });
          }}
          onEscapeKeyDown={(event) => {
            if (layer?.querySelector("[data-floating-panel]")) {
              event.preventDefault();
              return;
            }
            onEscapeKeyDown?.(event);
          }}
          className={cn(
            "relative flex max-h-[min(88vh,56rem)] w-[min(94vw,48rem)] flex-col overflow-hidden rounded-2xl border border-border bg-popover shadow-2xl outline-none data-[state=open]:animate-dialog-in max-md:max-h-[calc(100dvh-max(var(--safe-head),1rem)-0.5rem)] max-md:w-full max-md:max-w-none max-md:rounded-b-none max-md:border-x-0 max-md:border-b-0 max-md:pb-[var(--safe-bottom)] max-md:data-[state=open]:animate-sheet-in",
            className,
          )}
          {...props}
        >
          {!hideClose && (
            <div className="relative flex h-12 shrink-0 items-center justify-center border-b border-border/50 md:hidden">
              <span aria-hidden="true" className="h-1 w-10 rounded-full bg-border" />
              <DialogPrimitive.Close
                aria-label={t.common.close}
                className="absolute top-1.5 right-2.5 grid size-9 cursor-pointer place-items-center rounded-full bg-accent/60 text-foreground/85 ring-1 ring-inset ring-border/60 outline-none transition-colors after:absolute after:-inset-1 after:content-[''] active:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-4" />
              </DialogPrimitive.Close>
            </div>
          )}
          <FloatingLayerContext.Provider value={layer}>{children}</FloatingLayerContext.Provider>
        {!hideClose && (
          <DialogPrimitive.Close
            aria-label={t.common.close}
            className="absolute top-4 right-4 grid size-8 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:hidden"
          >
            <X className="size-4" />
          </DialogPrimitive.Close>
        )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Overlay>
    </DialogPrimitive.Portal>
  );
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("space-y-1.5 border-b border-border/70 px-6 pt-5 pb-4 pr-14 max-md:px-5 max-md:pt-4 max-md:pr-5", className)} {...props} />;
}

function DialogBody({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("min-h-0 flex-1 overflow-y-auto px-6 py-5 scrollbar-thin", className)} {...props} />;
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("flex flex-wrap items-center justify-between gap-3 border-t border-border/70 px-6 py-4", className)} {...props} />;
}

function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title className={cn("text-[17px] font-semibold tracking-tight text-foreground", className)} {...props} />;
}

function DialogDescription({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description className={cn("text-[13px] leading-5 text-muted-foreground", className)} {...props} />;
}

export { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle };
