import { createContext, useContext, useEffect, useState } from "react";
import { Maximize2 } from "lucide-react";

import { ShardAvatar } from "./icons";
import { LightboxShell } from "./lightbox-shell";
import { cn } from "./utils";

export const AvatarSeedContext = createContext("engram-world");

export function initialOf(name: string): string {
  return Array.from(name.trim())[0]?.toLocaleUpperCase() ?? "E";
}

export function EngramAvatar({ name, photo, className, seed, enlarge }: { name: string; photo?: string | null; className?: string; seed?: string; enlarge?: string }) {
  const shared = useContext(AvatarSeedContext);
  const [broken, setBroken] = useState(false);
  const [viewing, setViewing] = useState(false);
  useEffect(() => setBroken(false), [photo]);
  if (!photo || broken) return <ShardAvatar seed={seed ?? shared} initial={initialOf(name)} className={className} />;
  const frame = cn("relative grid size-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-muted shadow-[0_8px_20px_-10px_rgb(0_0_0/0.8)] ring-1 ring-inset ring-white/10", className);
  const image = <img src={photo} alt="" draggable={false} decoding="async" onError={() => setBroken(true)} className="absolute inset-0 size-full object-cover" />;
  if (!enlarge) {
    return (
      <span aria-hidden="true" data-engram-photo className={frame}>
        {image}
      </span>
    );
  }
  return (
    <>
      <button type="button" data-engram-photo data-enlarge onClick={() => setViewing(true)} aria-label={enlarge} title={enlarge} className={cn(frame, "group cursor-zoom-in outline-none focus-visible:ring-2 focus-visible:ring-ring")}>
        {image}
        <span aria-hidden="true" className="pointer-events-none absolute inset-0 z-10 grid place-items-center bg-black/0 text-white opacity-0 transition duration-200 group-hover:bg-black/30 group-hover:opacity-100 group-focus-visible:bg-black/30 group-focus-visible:opacity-100 motion-reduce:transition-none">
          <Maximize2 className="size-[40%] max-w-5 drop-shadow" />
        </span>
      </button>
      {viewing && (
        <LightboxShell label={name} onClose={() => setViewing(false)} leading={<span className="text-[12.5px] text-muted-foreground">{name}</span>}>
          <div data-engram-lightbox className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-6 pb-8 scrollbar-thin">
            <div className="max-h-[min(80vh,calc(100vh-10rem))] max-w-[min(88vw,1100px)] shrink-0 overflow-hidden rounded-xl shadow-[0_40px_80px_-30px_rgb(0_0_0/0.8)] ring-1 ring-inset ring-border/70">
              <img src={photo} alt={name} draggable={false} className="block max-h-[min(80vh,calc(100vh-10rem))] w-auto max-w-[min(88vw,1100px)] object-contain" />
            </div>
          </div>
        </LightboxShell>
      )}
    </>
  );
}
