import { useEffect, useState } from "react";
import { ArrowRight, Cable, Ghost, KeyRound, ListChecks, Server, ShieldCheck, Terminal, Zap } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { api, type SwitchedOff } from "@/lib/api";
import { t } from "@/i18n";
import { AlertDialog, AlertDialogAction, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

export type SwitchedOffPlace = "specters" | "server" | "tools" | "triggers";

interface Item {
  key: string;
  icon: LucideIcon;
  text: string;
  place: SwitchedOffPlace;
}

function items(off: SwitchedOff): Item[] {
  const L = t.engram.switchedOff;
  const list: (Item | null)[] = [
    off.specters ? { key: "specters", icon: Ghost, text: L.specters, place: "specters" } : null,
    off.server ? { key: "server", icon: Server, text: L.server, place: "server" } : null,
    off.keys > 0 ? { key: "keys", icon: KeyRound, text: L.keys(off.keys), place: "server" } : null,
    off.computer ? { key: "computer", icon: Terminal, text: L.computer, place: "tools" } : null,
    off.servers > 0 ? { key: "servers", icon: Cable, text: L.servers(off.servers), place: "tools" } : null,
    off.triggers > 0 ? { key: "triggers", icon: Zap, text: L.triggers(off.triggers), place: "triggers" } : null,
    off.rules > 0 ? { key: "rules", icon: ListChecks, text: L.rules(off.rules), place: "tools" } : null,
  ];
  return list.filter((item): item is Item => item !== null);
}

export function SwitchedOffDialog({ onOpenPlace }: { onOpenPlace: (place: SwitchedOffPlace) => void }) {
  const [off, setOff] = useState<SwitchedOff | null>(null);
  const L = t.engram.switchedOff;

  useEffect(() => {
    let alive = true;
    api.engramSwitchedOff().then((found) => alive && setOff(found), () => undefined);
    return () => {
      alive = false;
    };
  }, []);

  function close(place?: SwitchedOffPlace) {
    setOff(null);
    void api.engramSwitchedOffSeen().catch(() => undefined);
    if (place) onOpenPlace(place);
  }

  const list = off ? items(off) : [];
  return (
    <AlertDialog open={list.length > 0} onOpenChange={(open) => !open && close()}>
      <AlertDialogContent className="max-w-[560px]">
        <AlertDialogHeader>
          <div className="flex items-start gap-4">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand-cyan/10 text-brand-cyan ring-1 ring-inset ring-brand-cyan/25">
              <ShieldCheck className="size-5" />
            </span>
            <div className="min-w-0">
              <AlertDialogTitle>{L.title}</AlertDialogTitle>
              <AlertDialogDescription className="mt-1">{L.body}</AlertDialogDescription>
            </div>
          </div>
        </AlertDialogHeader>
        <ul className="divide-y divide-border/60 overflow-hidden rounded-xl ring-1 ring-inset ring-border/70">
          {list.map((item) => (
            <li key={item.key} className="flex items-start gap-3 bg-background/40 px-3.5 py-3">
              <item.icon className="mt-0.5 size-4 shrink-0 text-brand-lavender" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] leading-5 text-foreground">{item.text}</p>
                <p className="mt-0.5 text-[11.5px] leading-4 text-muted-foreground">{L.where[item.place]}</p>
              </div>
              <button
                type="button"
                onClick={() => close(item.place)}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[12px] font-medium text-brand-cyan outline-none transition-colors hover:bg-brand-cyan/10 focus-visible:ring-2 focus-visible:ring-ring"
              >
                {L.open} <ArrowRight className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
        <AlertDialogFooter>
          <AlertDialogAction tone="default" onClick={() => close()}>
            {L.done}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
