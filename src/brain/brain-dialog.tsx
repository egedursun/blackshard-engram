import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, Check, Loader2, Pause, Play, RotateCcw, Share2, X } from "lucide-react";

import { t } from "@/i18n";
import { api } from "@/lib/api";
import { blobBytes } from "@/lib/api/core";
import { profilePhotoUrl } from "@/lib/profile-photo";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

import { BrainCanvas } from "./brain-canvas";
import { useBrain } from "./brain-provider";
import { REGIONS, type RegionKey } from "./catalog";
import { percentLabel, regionTitle, type RegionState } from "./fill";
import { useOrbMode } from "./live";
import { renderShareCard } from "./share-card";

function RegionRow({ state, selected, onSelect, onGo }: { state: RegionState; selected: boolean; onSelect: () => void; onGo: () => void }) {
  const { region, name, fraction, detail, hint, action, preparing } = state;
  const full = fraction >= 1;
  return (
    <li className={cn("rounded-xl transition-colors", selected ? "bg-white/[0.06] ring-1 ring-inset ring-white/10" : "hover:bg-white/[0.035]")}>
      <button type="button" onClick={onSelect} aria-pressed={selected} className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 pt-2.5 pb-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className={cn("size-2.5 shrink-0 rounded-full", preparing && "animate-pulse")} style={{ background: region.color, boxShadow: `0 0 10px ${region.color}` }} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-3">
            <span className="truncate text-[13.5px] font-medium text-foreground">{regionTitle(state)}</span>
            <span className={cn("shrink-0 text-[12px] tabular-nums", full ? "text-foreground" : "text-muted-foreground")}>{percentLabel(fraction)}</span>
          </span>
          <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-white/[0.07]">
            <span className="block h-full rounded-full transition-[width] duration-700 ease-out" style={{ width: `${Math.max(fraction > 0 ? 1.5 : 0, fraction * 100)}%`, background: region.color }} />
          </span>
          <span className="mt-1.5 block text-[11.5px] text-muted-foreground tabular-nums">{detail}</span>
        </span>
      </button>
      {selected && (
        <div className="flex items-center justify-between gap-3 px-3 pb-3 pl-[30px]">
          <span className="text-[12px] leading-5 text-foreground/80">{region.group === "questions" ? name : hint ?? t.brain.dialog.regionFull}</span>
          <Button size="sm" variant="outline" onClick={onGo} className="shrink-0">
            {action} <ArrowRight />
          </Button>
        </div>
      )}
    </li>
  );
}

function ShareButton() {
  const { fill, stats } = useBrain();
  const [state, setState] = useState<"idle" | "busy" | "saved" | "failed">("idle");
  const S = t.brain.share;

  useEffect(() => {
    if (state !== "saved" && state !== "failed") return;
    const timer = window.setTimeout(() => setState("idle"), 2400);
    return () => window.clearTimeout(timer);
  }, [state]);

  const share = async () => {
    setState("busy");
    try {
      const [profile, photo] = await Promise.all([api.activeProfile(), api.getProfilePhoto().catch(() => null)]);
      if (!profile) throw new Error("signed out");
      const picture = photo ? await fetch(profilePhotoUrl(photo)).then((r) => r.blob()).then((b) => createImageBitmap(b)).catch(() => null) : null;
      const card = await renderShareCard(fill, stats, { id: profile.id, name: profile.displayName, since: profile.createdAt, photo: picture, crop: photo?.crop ?? null });
      picture?.close();
      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, "0");
      const name = S.fileName(profile.displayName.replace(/[\\/:*?"<>|]/g, "-").trim() || t.brain.title, { y: String(now.getFullYear()), m: pad(now.getMonth() + 1), d: pad(now.getDate()), h: pad(now.getHours()), min: pad(now.getMinutes()), s: pad(now.getSeconds()) });
      const saved = await api.saveBrainCard(await blobBytes(card), name);
      setState(saved ? "saved" : "idle");
    } catch {
      setState("failed");
    }
  };

  const label = state === "busy" ? S.busy : state === "saved" ? S.saved : state === "failed" ? S.failed : S.button;
  return (
    <Button size="sm" onClick={() => void share()} disabled={state === "busy"} className="rounded-full px-4" aria-live="polite">
      {state === "busy" ? <Loader2 className="animate-spin" /> : state === "saved" ? <Check /> : <Share2 />} {label}
    </Button>
  );
}

export function BrainDialog() {
  const { fill, open, focus, setFocus, closeBrain, goTo } = useBrain();
  const orb = useOrbMode();
  const [rotating, setRotating] = useState(true);
  const [resetKey, setResetKey] = useState(0);
  const [replayKey, setReplayKey] = useState(0);
  const [mounted, setMounted] = useState(open);
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) setMounted(true);
    else {
      const timer = window.setTimeout(() => setMounted(false), 220);
      return () => window.clearTimeout(timer);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeBrain();
        return;
      }
      if (e.key !== "Tab" || !dialogRef.current) return;
      const focusable = [...dialogRef.current.querySelectorAll<HTMLElement>("button:not([disabled]), [href], [tabindex]:not([tabindex='-1'])")];
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const inside = dialogRef.current.contains(document.activeElement);
      if (e.shiftKey && (!inside || document.activeElement === first)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (!inside || document.activeElement === last)) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    closeRef.current?.focus();
    return () => {
      window.removeEventListener("keydown", onKey);
      if (previous?.isConnected) previous.focus();
    };
  }, [open, closeBrain]);

  const focusCats = useMemo(() => (focus ? REGIONS.find((r) => r.key === focus)?.cats ?? null : null), [focus]);
  const life = fill.regions.filter((r) => r.region.group === "life");
  const questions = fill.regions.filter((r) => r.region.group === "questions");
  const focused = focus ? fill.regions.find((r) => r.region.key === focus) : null;
  const toggle = (key: RegionKey) => setFocus(focus === key ? null : key);
  const orbNow = [t.brain.orbNow.idle, t.brain.orbNow.listening, t.brain.orbNow.speaking][orb];

  if (!mounted) return null;

  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={t.brain.title}
      className={cn("fixed inset-0 z-[70] grid grid-cols-[minmax(0,1fr)_380px] max-md:grid-cols-1 max-md:grid-rows-[minmax(0,58dvh)_minmax(0,1fr)] bg-[#05060d]/92 backdrop-blur-xl transition-opacity duration-200", open ? "opacity-100" : "opacity-0")}
    >
      <div className="relative min-w-0 max-md:flex max-md:flex-col max-md:pt-[max(var(--safe-head),0.75rem)]" onClick={(e) => e.detail === 3 && e.target instanceof HTMLCanvasElement && setReplayKey((k) => k + 1)}>
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_70%_60%_at_50%_46%,#161b38_0%,#0a0c1c_58%,transparent_100%)] max-md:hidden" />
        <BrainCanvas
          className="absolute inset-0 max-md:inset-x-4 max-md:top-[calc(max(var(--safe-head),0.75rem)+4.75rem)] max-md:bottom-[4.25rem] max-md:overflow-hidden max-md:rounded-[22px] max-md:bg-[radial-gradient(ellipse_75%_65%_at_50%_48%,#161b38_0%,#0a0c1c_70%)] max-md:ring-1 max-md:ring-inset max-md:ring-white/[0.08]"
          units={fill.units}
          pulse={fill.pulse}
          orb={orb}
          active={open}
          interactive
          focus={focusCats}
          rotating={rotating}
          tilt={-0.12}
          resetKey={resetKey}
          replayKey={replayKey}
        />
        <button type="button" onClick={closeBrain} aria-label={t.common.close} className="absolute top-[max(var(--safe-head),0.75rem)] right-4 z-10 grid size-11 cursor-pointer place-items-center rounded-full bg-white/[0.08] text-foreground ring-1 ring-inset ring-white/15 outline-none backdrop-blur transition-colors active:bg-white/[0.14] focus-visible:ring-2 focus-visible:ring-ring md:hidden">
          <X className="size-5" />
        </button>
        <div className="pointer-events-none absolute top-10 left-12 space-y-2 max-md:static max-md:shrink-0 max-md:space-y-1.5 max-md:pt-1 max-md:pr-20 max-md:pb-3 max-md:pl-5">
          <h2 className="text-[30px] max-md:text-[24px] leading-none font-semibold tracking-[-0.025em] text-foreground">{focused ? focused.name : t.brain.title}</h2>
          <p className="text-[13.5px] text-muted-foreground">
            {t.brain.filled(
              <span key="pct" className="font-semibold text-foreground tabular-nums">
                {percentLabel(focused ? focused.fraction : fill.overall)}
              </span>,
              focused ? focused.detail : orbNow,
            )}
          </p>
        </div>
        <div className="absolute bottom-8 max-md:bottom-2.5 left-1/2 flex min-w-0 max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-1 rounded-full bg-black/40 p-1 ring-1 ring-white/10 backdrop-blur">
          <Button size="sm" variant="ghost" onClick={() => setRotating((r) => !r)} className="rounded-full" aria-pressed={!rotating}>
            {rotating ? <Pause /> : <Play />} <span className="max-md:sr-only">{rotating ? t.brain.dialog.pause : t.brain.dialog.rotate}</span>
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setResetKey((k) => k + 1)} className="rounded-full">
            <RotateCcw /> <span className="max-md:sr-only">{t.brain.dialog.reset}</span>
          </Button>
          <ShareButton />
          {focus && (
            <Button size="sm" variant="ghost" onClick={() => setFocus(null)} className="min-w-0 shrink rounded-full">
              <span className="truncate">{t.brain.dialog.allRegions}</span>
            </Button>
          )}
        </div>
      </div>

      <aside className="relative flex min-h-0 flex-col border-l border-white/[0.07] bg-[#090b16]/80 max-md:border-t max-md:border-l-0">
        <div className="flex items-center justify-between px-6 pt-8 pb-4 max-md:px-5 max-md:pt-4 max-md:pb-2">
          <div>
            <p className="text-[15px] font-semibold text-foreground">{t.brain.dialog.regions}</p>
            <p className="text-[12px] text-muted-foreground">{t.brain.dialog.regionsHint}</p>
          </div>
          <button ref={closeRef} type="button" onClick={closeBrain} aria-label={t.common.close} className="max-md:hidden grid size-9 cursor-pointer place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-white/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            <X className="size-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-8 scrollbar-thin max-md:pb-[max(var(--safe-bottom),1.5rem)]">
          <p className="px-3 pt-2 pb-1.5 text-[11.5px] font-medium text-muted-foreground">{t.brain.groups.life}</p>
          <ul className="space-y-0.5">
            {life.map((r) => (
              <RegionRow key={r.region.key} state={r} selected={focus === r.region.key} onSelect={() => toggle(r.region.key)} onGo={() => goTo(r.region.key)} />
            ))}
          </ul>
          <p className="px-3 pt-5 pb-1.5 text-[11.5px] font-medium text-muted-foreground">{t.brain.groups.questions}</p>
          <ul className="space-y-0.5">
            {questions.map((r) => (
              <RegionRow key={r.region.key} state={r} selected={focus === r.region.key} onSelect={() => toggle(r.region.key)} onGo={() => goTo(r.region.key)} />
            ))}
          </ul>
        </div>
      </aside>
    </div>,
    document.body,
  );
}
