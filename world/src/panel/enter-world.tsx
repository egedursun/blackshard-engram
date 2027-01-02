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

// Exactly the date chip's card beside it (ui/season-chip.tsx): the same dark glass, radius, ring, shadow and padding,
// and the same 32 px toned icon tile, so the two read as one group at the scene's top right. A square icon button, no
// text (its name stays the accessible name; the tooltip gives the name and the keys). The card never changes colour;
// only the tile's tone does: violet to enter, pink to leave.
export const ENTER_CHIP =
  "group pointer-events-auto grid aspect-square cursor-pointer place-items-center self-stretch rounded-2xl bg-card/85 p-2 shadow-[0_24px_48px_-24px_rgb(0_0_0/0.9)] ring-1 ring-inset ring-border/80 backdrop-blur-xl outline-none transition-colors duration-200 [background-image:linear-gradient(180deg,rgb(255_255_255/0.05),transparent_60%)] hover:bg-accent/80 focus-visible:ring-2 focus-visible:ring-ring animate-result-in motion-reduce:animate-none";

const TILE = "grid size-8 place-items-center rounded-xl ring-1 ring-inset transition-transform duration-200 group-hover:scale-105 group-active:scale-95 motion-reduce:transform-none";
const ENTER_TONE = "bg-brand-violet/12 text-brand-lavender ring-brand-violet/25";
const LEAVE_TONE = "bg-brand-pink/12 text-brand-pink ring-brand-pink/25";

export function EnterWorldButton() {
  const c = useController();
  const tr = useTr();
  const inside = useInside();
  const Icon = inside ? LogOut : Footprints;
  const label = tr(inside ? "leaveWorld" : "enterWorld");
  const tip = (
    <span className="block max-w-64">
      <span className="block font-semibold">{label}</span>
      <span className="block text-muted-foreground">{tr(inside ? "leaveWorldHint" : "enterWorldHint")}</span>
    </span>
  );
  return (
    <Tip content={tip} align="end" className="shrink-0">
      <button
        type="button"
        data-action="enter-world"
        aria-pressed={inside}
        aria-label={label}
        onClick={() => c.doc.dispatchEvent(new Event(inside ? LEAVE_WORLD_EVENT : ENTER_WORLD_EVENT))}
        className={ENTER_CHIP}
      >
        <span className={cn(TILE, inside ? LEAVE_TONE : ENTER_TONE)}>
          <Icon className="size-4" aria-hidden="true" />
        </span>
      </button>
    </Tip>
  );
}
