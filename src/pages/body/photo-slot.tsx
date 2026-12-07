import { useRef, useState, type DragEvent } from "react";
import { ImagePlus, Loader2, RefreshCw, Trash2 } from "lucide-react";

import { t } from "@/i18n";
import { cn } from "@/lib/utils";

export function poseFigure(slot: number): string {
  return `/body/body-${slot}.svg`;
}

export function PhotoSlot({
  slot,
  url,
  saving,
  disabled,
  onFile,
  onRemove,
}: {
  slot: number;
  url: string | null;
  saving: boolean;
  disabled: boolean;
  onFile: (file: File) => void;
  onRemove: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const direction = t.body.directions[slot];
  const label = t.body.photos.slotLabel(slot + 1, direction);
  const pick = () => {
    if (!disabled && !saving) input.current?.click();
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file && !disabled && !saving) onFile(file);
  };

  return (
    <figure className="group/slot min-w-0 space-y-2">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
        className={cn(
          "relative aspect-[3/4] overflow-hidden rounded-xl ring-1 ring-inset transition-[box-shadow,background-color]",
          url ? "bg-black/40 ring-border/70" : "bg-background/40 ring-border/60",
          over && "bg-brand-violet/[0.08] ring-2 ring-brand-violet/60",
        )}
      >
        {url ? (
          <>
            <img src={url} alt={t.body.photos.alt(direction)} className="absolute inset-0 size-full object-contain" draggable={false} />
            <img
              src={poseFigure(slot)}
              alt=""
              aria-hidden="true"
              className="absolute right-1.5 bottom-1.5 h-14 w-auto rounded-md bg-background/70 p-0.5 ring-1 ring-inset ring-border/60 backdrop-blur-sm"
              draggable={false}
            />
            <div className="absolute inset-x-0 top-0 flex justify-end gap-1 bg-gradient-to-b from-black/60 to-transparent p-1.5 opacity-0 transition-opacity group-hover/slot:opacity-100 focus-within:opacity-100">
              <button
                type="button"
                onClick={pick}
                disabled={disabled || saving}
                aria-label={`${label} · ${t.body.photos.replace}`}
                title={t.body.photos.replace}
                className="grid size-7 cursor-pointer place-items-center rounded-md bg-background/80 text-foreground outline-none ring-1 ring-inset ring-border/70 transition-colors hover:bg-background focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RefreshCw className="size-3.5" />
              </button>
              <button
                type="button"
                onClick={onRemove}
                disabled={disabled || saving}
                aria-label={`${label} · ${t.body.photos.remove}`}
                title={t.body.photos.remove}
                className="grid size-7 cursor-pointer place-items-center rounded-md bg-background/80 text-foreground outline-none ring-1 ring-inset ring-border/70 transition-colors hover:bg-background hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Trash2 className="size-3.5" />
              </button>
            </div>
          </>
        ) : (
          <button
            type="button"
            onClick={pick}
            disabled={disabled || saving}
            aria-label={`${label} · ${t.body.photos.choose}`}
            className="absolute inset-0 flex cursor-pointer flex-col items-center outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:cursor-not-allowed"
          >
            <img
              src={poseFigure(slot)}
              alt={t.body.photos.poseAlt(direction)}
              className="h-[84%] w-auto pt-2 opacity-75 transition-opacity group-hover/slot:opacity-95"
              draggable={false}
            />
            <span
              className={cn(
                "mt-auto mb-2.5 inline-flex items-center gap-1.5 rounded-full bg-background/80 px-2.5 py-1 text-[11.5px] font-medium text-muted-foreground ring-1 ring-inset ring-border/70 transition-colors group-hover/slot:text-foreground",
                over && "text-foreground ring-brand-violet/50",
              )}
            >
              <ImagePlus className="size-3.5" /> {over ? t.body.photos.drop : t.body.photos.choose}
            </span>
          </button>
        )}
        {saving && (
          <div className="absolute inset-0 grid place-items-center bg-background/60 backdrop-blur-[1px]" aria-live="polite">
            <span className="inline-flex items-center gap-2 text-[12px] text-foreground">
              <Loader2 className="size-4 animate-spin text-brand-cyan" /> {t.body.photos.uploading}
            </span>
          </div>
        )}
        <span className="pointer-events-none absolute top-1.5 left-1.5 grid size-6 place-items-center rounded-full bg-background/80 font-mono text-[11px] font-semibold text-foreground tabular-nums ring-1 ring-inset ring-border/70">
          {slot + 1}
        </span>
      </div>
      <figcaption className="truncate px-0.5 text-[12.5px] font-medium text-foreground/90">{direction}</figcaption>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) onFile(file);
        }}
      />
    </figure>
  );
}
