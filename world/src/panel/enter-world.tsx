import { useEffect, useState } from "react";
import { Footprints, LogOut } from "lucide-react";

import { ENTER_WORLD_EVENT, FIRST_PERSON_EVENT, LEAVE_WORLD_EVENT, isFirstPerson } from "../live/mode";
import { Tip } from "../ui/tip";
import { cn } from "../ui/utils";
import { useController, useTr } from "./hooks";

// "Dünyaya gir" / "Çık" (DUNYAYA-GIRIS.md): asks the scene to bring the person's own body in or take it out, and
// shows which one the scene is in.
export function useInside(): boolean {
  const [inside, setInside] = useState(isFirstPerson);
  useEffect(() => {
    const on = (e: Event) => setInside(!!(e as CustomEvent<{ on?: boolean }>).detail?.on);
    window.addEventListener(FIRST_PERSON_EVENT, on);
    return () => window.removeEventListener(FIRST_PERSON_EVENT, on);
  }, []);
  return inside;
}

// The same glass as the date chip beside it (ui/season-chip.tsx), so the two read as one group at the scene's top
// right. Its label shows where the group has room for it; narrower, it is the icon alone (the name stays its
// accessible name and the tooltip still gives the keys).
export const ENTER_CHIP =
  "pointer-events-auto inline-flex cursor-pointer items-center gap-2.5 self-stretch rounded-2xl bg-card/85 py-2 pl-2 pr-2 shadow-[0_24px_48px_-24px_rgb(0_0_0/0.9)] ring-1 ring-inset ring-border/80 backdrop-blur-xl outline-none transition-colors [background-image:linear-gradient(180deg,rgb(255_255_255/0.05),transparent_60%)] hover:bg-accent/80 focus-visible:ring-2 focus-visible:ring-ring min-[1240px]:pr-3.5 animate-result-in motion-reduce:animate-none";

export function EnterWorldButton() {
  const c = useController();
  const tr = useTr();
  const inside = useInside();
  const Icon = inside ? LogOut : Footprints;
  const label = tr(inside ? "leaveWorld" : "enterWorld");
  return (
    <Tip content={tr(inside ? "leaveWorldHint" : "enterWorldHint")} align="end" className="shrink-0">
      <button
        type="button"
        data-action="enter-world"
        aria-pressed={inside}
        aria-label={label}
        onClick={() => c.doc.dispatchEvent(new Event(inside ? LEAVE_WORLD_EVENT : ENTER_WORLD_EVENT))}
        className={cn(ENTER_CHIP, inside && "bg-brand-violet/15 ring-brand-violet/40 hover:bg-brand-violet/20")}
      >
        <span className={cn("grid size-8 shrink-0 place-items-center rounded-xl ring-1 ring-inset", inside ? "bg-brand-violet/20 text-brand-lavender ring-brand-violet/35" : "bg-foreground/[0.06] text-foreground/85 ring-border/80")}>
          <Icon className="size-4" aria-hidden="true" />
        </span>
        <span aria-hidden="true" className={cn("hidden text-[14px] leading-5 font-semibold whitespace-nowrap min-[1240px]:inline", inside ? "text-brand-lavender" : "text-foreground")}>
          {label}
        </span>
      </button>
    </Tip>
  );
}
