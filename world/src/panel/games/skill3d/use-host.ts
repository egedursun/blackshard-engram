import { useEffect, useRef, useState } from "react";
import { createHost, type HostOptions, type SkillHost } from "./host";

export function useSkillHost(options: Omit<HostOptions, "canvas">, setup: (host: SkillHost) => void | (() => void)): { canvas: (el: HTMLCanvasElement | null) => void; host: SkillHost | null } {
  const [el, setEl] = useState<HTMLCanvasElement | null>(null);
  const [host, setHost] = useState<SkillHost | null>(null);
  const opts = useRef(options);
  const build = useRef(setup);
  opts.current = options;
  build.current = setup;
  useEffect(() => {
    if (!el) return;
    let made: SkillHost;
    try {
      made = createHost({ ...opts.current, canvas: el });
    } catch {
      setHost(null);
      return;
    }
    const undo = build.current(made);
    void made.warm?.();
    const parent = el.parentElement;
    if (parent) made.resize(parent.clientWidth, el.clientHeight || parent.clientHeight);
    setHost(made);
    return () => {
      if (typeof undo === "function") undo();
      made.dispose();
      setHost(null);
    };
  }, [el]);
  return { canvas: setEl, host };
}
