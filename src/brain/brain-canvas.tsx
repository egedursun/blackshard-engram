import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";
import { useAwake } from "@/lib/use-awake";

import { CAT_COLORS, CAT_UNITS, BRAIN_META, REPLAY_ORDER } from "./catalog";
import { loadBrain } from "./data";
import { createBrain, type BrainView } from "./engine";
import type { OrbMode } from "./live";

export type BrainCanvasState = "loading" | "ready" | "unsupported";

export function BrainCanvas({
  units,
  pulse,
  orb,
  active,
  interactive = false,
  focus = null,
  rotating = true,
  stride = 1,
  tilt = -0.3,
  zoom = 1,
  lift = 0,
  contain = 0,
  resetKey = 0,
  replayKey = 0,
  className,
  onState,
}: {
  units: number[];
  pulse: number[];
  orb: OrbMode;
  active: boolean;
  interactive?: boolean;
  focus?: number[] | null;
  rotating?: boolean;
  stride?: number;
  tilt?: number;
  zoom?: number;
  lift?: number;
  contain?: number;
  resetKey?: number;
  replayKey?: number;
  className?: string;
  onState?: (state: BrainCanvasState) => void;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<BrainView | null>(null);
  const applied = useRef(false);
  const latest = useRef({ units, pulse, orb, focus, rotating });
  latest.current = { units, pulse, orb, focus, rotating };
  const [state, setState] = useState<BrainCanvasState>("loading");
  const awake = useAwake();

  useEffect(() => {
    onState?.(state);
  }, [state, onState]);

  useEffect(() => {
    let disposed = false;
    let observer: ResizeObserver | null = null;
    loadBrain()
      .then((data) => {
        if (disposed || !canvas.current || !wrap.current) return;
        const created = createBrain(canvas.current, data, { interactive, stride, tilt, zoom, lift, contain, colors: CAT_COLORS, units: CAT_UNITS, order: REPLAY_ORDER, nfShell: BRAIN_META.nfShell });
        if (!created) {
          setState("unsupported");
          return;
        }
        view.current = created;
        const box = wrap.current.getBoundingClientRect();
        created.resize(box.width, box.height);
        const { units: u, pulse: p, orb: o, focus: f, rotating: r } = latest.current;
        created.setFill(u, p, false);
        created.setOrb(o);
        created.setFocus(f);
        created.setRotating(r);
        applied.current = true;
        observer = new ResizeObserver((entries) => {
          const rect = entries[0]?.contentRect;
          if (rect) created.resize(rect.width, rect.height);
        });
        observer.observe(wrap.current);
        setState("ready");
      })
      .catch(() => {
        if (!disposed) setState("unsupported");
      });
    return () => {
      disposed = true;
      observer?.disconnect();
      view.current?.dispose();
      view.current = null;
      applied.current = false;
    };
  }, [interactive, stride, tilt, zoom, lift, contain]);

  useEffect(() => {
    if (applied.current) view.current?.setFill(units, pulse, true);
  }, [units, pulse]);

  useEffect(() => {
    view.current?.setOrb(orb);
  }, [orb, state]);

  useEffect(() => {
    view.current?.setFocus(focus);
  }, [focus, state]);

  useEffect(() => {
    view.current?.setRotating(rotating);
  }, [rotating, state]);

  useEffect(() => {
    if (resetKey > 0) view.current?.resetView();
  }, [resetKey]);

  useEffect(() => {
    if (replayKey > 0) view.current?.replay();
  }, [replayKey]);

  useEffect(() => {
    view.current?.setActive(active && awake);
  }, [active, awake, state]);

  return (
    <div ref={wrap} className={cn("relative overflow-hidden", className)}>
      <canvas ref={canvas} className={cn("absolute inset-0 size-full transition-opacity duration-700", state === "ready" ? "opacity-100" : "opacity-0")} />
    </div>
  );
}
