import { useEffect, useState } from "react";
import { Footprints, LogOut } from "lucide-react";

import { ENTER_WORLD_EVENT, FIRST_PERSON_EVENT, LEAVE_WORLD_EVENT, isFirstPerson } from "../live/mode";
import { HudIconButton } from "../ui/hud-button";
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

export function EnterWorldButton() {
  const c = useController();
  const tr = useTr();
  const inside = useInside();
  const label = tr(inside ? "leaveWorld" : "enterWorld");
  const tip = (
    <span className="block max-w-64">
      <span className="block font-semibold">{label}</span>
      <span className="block text-muted-foreground">{tr(inside ? "leaveWorldHint" : "enterWorldHint")}</span>
    </span>
  );
  return (
    <HudIconButton
      icon={inside ? LogOut : Footprints}
      tone={inside ? "pink" : "violet"}
      label={label}
      tip={tip}
      pressed={inside}
      data-action="enter-world"
      onClick={() => c.doc.dispatchEvent(new Event(inside ? LEAVE_WORLD_EVENT : ENTER_WORLD_EVENT))}
    />
  );
}
