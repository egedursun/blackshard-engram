import { useEffect, useState } from "react";

import { ShardAvatar } from "./icons";
import { cn } from "./utils";

export function initialOf(name: string): string {
  return Array.from(name.trim())[0]?.toLocaleUpperCase() ?? "E";
}

export function EngramAvatar({ name, photo, className }: { name: string; photo?: string | null; className?: string }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [photo]);
  if (!photo || broken) return <ShardAvatar seed="engram-world" initial={initialOf(name)} className={className} />;
  return (
    <span aria-hidden="true" data-engram-photo className={cn("relative grid size-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-muted shadow-[0_8px_20px_-10px_rgb(0_0_0/0.8)] ring-1 ring-inset ring-white/10", className)}>
      <img src={photo} alt="" draggable={false} decoding="async" onError={() => setBroken(true)} className="absolute inset-0 size-full object-cover" />
    </span>
  );
}
