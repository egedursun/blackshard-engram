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
// right: a square icon button, no text (its name stays the accessible name, and the tooltip gives the name and the
// keys). The icon sits in a small cyan-to-violet tile that lifts and glows on hover; inside the world it turns violet.
export const ENTER_CHIP =
  "group pointer-events-auto relative grid aspect-square cursor-pointer place-items-center self-stretch rounded-2xl bg-card/85 p-2 shadow-[0_24px_48px_-24px_rgb(0_0_0/0.9)] ring-1 ring-inset ring-border/80 backdrop-blur-xl outline-none transition-[background-color,box-shadow] duration-200 [background-image:linear-gradient(180deg,rgb(255_255_255/0.05),transparent_60%)] hover:shadow-[0_0_0_1px_rgb(34_211_238/0.25),0_10px_28px_-10px_rgb(34_211_238/0.45)] focus-visible:ring-2 focus-visible:ring-ring animate-result-in motion-reduce:animate-none";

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
        className={cn(ENTER_CHIP, inside && "bg-brand-violet/15 ring-brand-violet/40 hover:shadow-[0_0_0_1px_rgb(139_108_255/0.35),0_10px_28px_-10px_rgb(139_108_255/0.55)]")}
      >
        <span
          className={cn(
            "grid size-9 place-items-center rounded-xl ring-1 ring-inset transition-transform duration-200 group-hover:-translate-y-px group-hover:scale-105 group-active:scale-95 motion-reduce:transform-none",
            inside
              ? "bg-[linear-gradient(145deg,rgb(139_108_255/0.35),rgb(112_76_221/0.18))] text-brand-lavender ring-brand-violet/45"
              : "bg-[linear-gradient(145deg,rgb(34_211_238/0.22),rgb(139_108_255/0.22))] text-foreground ring-brand-cyan/30",
          )}
        >
          <Icon className="size-[18px] drop-shadow-[0_1px_6px_rgb(34_211_238/0.35)]" aria-hidden="true" />
        </span>
      </button>
    </Tip>
  );
}
