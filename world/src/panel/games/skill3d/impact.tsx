import { useRef } from "react";
import * as THREE from "three";
import { cn } from "../../../ui/utils";

export type ImpactTone = "mine" | "theirs";

export type Impact = { key: string; label: string; points?: string; tone: ImpactTone; fresh: boolean; miss?: boolean };

export const IMPACT = { max: 10, fresh: 23, old: 11, char: { fresh: 12.2, old: 6.2 } };

function octagon(r: number): string {
  return Array.from({ length: 8 }, (_, i) => {
    const a = Math.PI / 8 + (i * Math.PI) / 4;
    return `${(r * Math.cos(a)).toFixed(2)},${(r * Math.sin(a)).toFixed(2)}`;
  }).join(" ");
}

export function projectTo(camera: THREE.Camera, at: THREE.Vector3, width: number, height: number, out: [number, number]): boolean {
  camera.updateMatrixWorld();
  const p = at.project(camera);
  if (p.z > 1 || p.z < -1) return false;
  out[0] = ((p.x + 1) / 2) * width;
  out[1] = ((1 - p.y) / 2) * height;
  return out[0] > -40 && out[0] < width + 40 && out[1] > -40 && out[1] < height + 40;
}

export function useImpacts(): { slots: React.MutableRefObject<(SVGGElement | null)[]>; place(i: number, at: [number, number] | null): void } {
  const slots = useRef<(SVGGElement | null)[]>([]);
  return {
    slots,
    place(i, at) {
      const el = slots.current[i];
      if (!el) return;
      if (!at) {
        if (el.getAttribute("visibility") !== "hidden") el.setAttribute("visibility", "hidden");
        return;
      }
      el.setAttribute("visibility", "visible");
      el.setAttribute("transform", `translate(${at[0].toFixed(1)} ${at[1].toFixed(1)})`);
    },
  };
}

export function ImpactLayer({ marks, slots }: { marks: Impact[]; slots: React.MutableRefObject<(SVGGElement | null)[]> }) {
  return (
    <svg data-impacts aria-hidden="true" className="pointer-events-none absolute inset-0 size-full overflow-hidden">
      {marks.slice(0, IMPACT.max).map((m, i) => {
        const r = m.fresh ? IMPACT.fresh : IMPACT.old;
        const ink = m.tone === "mine" ? "text-dart-flight" : "text-dart-flight-them";
        const size = m.fresh ? 20 : 10;
        const tail = m.fresh && m.points !== undefined ? ` ${m.points}` : "";
        const width = (m.label.length + tail.length) * (m.fresh ? IMPACT.char.fresh : IMPACT.char.old) + (m.fresh ? 14 : 6);
        const height = m.fresh ? 28 : 14;
        const x = r * 0.75;
        const y = -r - height + 4;
        return (
          <g
            key={m.key}
            ref={(el) => {
              slots.current[i] = el;
            }}
            data-impact={m.fresh ? "fresh" : "old"}
            data-tone={m.tone}
            visibility="hidden"
            className={ink}
          >
            <g className={cn(m.fresh && "animate-land-in motion-reduce:animate-none")}>
              <polygon points={octagon(r)} fill="none" stroke="black" strokeOpacity="0.6" strokeWidth={m.fresh ? 7 : 5} />
              <polygon points={octagon(r)} fill="currentColor" fillOpacity={m.fresh ? 0.2 : 0.12} stroke="currentColor" strokeWidth={m.fresh ? 3.5 : 2.5} />
              <rect x={-2.5} y={-2.5} width={5} height={5} fill="currentColor" stroke="black" strokeOpacity="0.7" strokeWidth="1" />
              <rect x={x} y={y} width={width} height={height} fill="black" fillOpacity="0.82" stroke="currentColor" strokeOpacity="0.75" strokeWidth="1" />
              <text x={x + (m.fresh ? 7 : 3)} y={y + height - (m.fresh ? 7 : 3.5)} fill="currentColor" fontSize={size} fontWeight={700} className="font-mono tabular-nums">
                {m.label}
                {tail && (
                  <tspan fill="white" fillOpacity="0.9" fontSize={size * 0.75}>
                    {tail}
                  </tspan>
                )}
              </text>
            </g>
          </g>
        );
      })}
    </svg>
  );
}
