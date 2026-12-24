import { useId, type ReactNode } from "react";

import { cn } from "../../utils";

export type SpecterKind = "legacy" | "bond" | "expert" | "probe" | "custom";
type Grad = [string, [number, number, number, number], string, string];

const GRADS: Grad[] = [
  ["ulo", [0, 0, 1, 1], "var(--art-a5f3fc)", "var(--art-22d3ee)"],
  ["uli", [0, 0, 0, 1], "var(--art-1e1b4b)", "var(--art-312e81)"],
  ["uri", [1, 0, 0, 1], "var(--art-312e81)", "var(--art-5b3fd6)"],
  ["uro", [1, 0, 0, 1], "var(--art-f472b6)", "var(--art-ec4899)"],
  ["cl", [0, 0, 1, 1], "var(--art-22d3ee)", "var(--art-06b6d4)"],
  ["cr", [1, 0, 0, 1], "var(--art-fbcfe8)", "var(--art-f472b6)"],
  ["bl", [0, 0, 1, 1], "var(--art-06b6d4)", "var(--art-0e7490)"],
  ["br", [1, 0, 0, 1], "var(--art-f472b6)", "var(--art-ec4899)"],
  ["kl", [0, 0, 1, 1], "var(--art-5b3fd6)", "var(--art-7c3aed)"],
  ["kr", [1, 0, 0, 1], "var(--art-1e1b4b)", "var(--art-120f2b)"],
  ["ll", [0, 0, 0, 1], "var(--art-f472b6)", "var(--art-ec4899)"],
  ["lr", [0, 0, 0, 1], "var(--art-22d3ee)", "var(--art-06b6d4)"],
  ["llo", [0, 0, 1, 1], "var(--art-312e81)", "var(--art-120f2b)"],
  ["lro", [1, 0, 0, 1], "var(--art-5b3fd6)", "var(--art-1e1b4b)"],
  ["lla", [0, 0, 1, 1], "var(--art-0891b2)", "var(--art-155e75)"],
  ["lle", [0, 0, 0, 1], "var(--art-f472b6)", "var(--art-9d174d)"],
  ["lra", [1, 0, 0, 1], "var(--art-7c3aed)", "var(--art-5b3fd6)"],
  ["lre", [0, 0, 0, 1], "var(--art-22d3ee)", "var(--art-0e7490)"],
  ["acc", [0, 0, 1, 1], "var(--art-ede9fe)", "var(--art-8b6cff)"],
  ["dark", [0, 0, 1, 1], "var(--art-1e1b4b)", "var(--art-0b0a1f)"],
  ["dark2", [1, 0, 0, 1], "var(--art-312e81)", "var(--art-120f2b)"],
  ["beam", [0, 0, 1, 0], "rgba(255,255,255,0)", "var(--art-ffffff)"],
];

const FACETS: [string, string][] = [
  ["256,28 100,256 172,244", "ulo"],
  ["256,28 172,244 256,124", "uli"],
  ["256,28 256,124 340,244", "uri"],
  ["256,28 340,244 412,256", "uro"],
  ["256,124 172,244 256,224", "cl"],
  ["256,124 256,224 340,244", "cr"],
  ["172,244 256,224 256,270", "bl"],
  ["256,224 340,244 256,270", "br"],
  ["172,244 256,270 256,340", "kl"],
  ["256,270 340,244 256,340", "kr"],
  ["100,256 172,244 166,322", "lla"],
  ["100,256 166,322 256,484", "lle"],
  ["166,322 172,244 256,484", "llo"],
  ["412,256 340,244 346,322", "lra"],
  ["412,256 346,322 256,484", "lre"],
  ["346,322 340,244 256,484", "lro"],
  ["172,244 256,340 256,484", "ll"],
  ["340,244 256,340 256,484", "lr"],
  ["340,244 412,256 344,290", "acc"],
];

const CENTROIDS = FACETS.map(([pts]) => {
  const p = pts.split(" ").map((xy) => xy.split(",").map(Number));
  return [(p[0][0] + p[1][0] + p[2][0]) / 3, (p[0][1] + p[1][1] + p[2][1]) / 3] as const;
});

function useIds() {
  const base = useId().replace(/:/g, "");
  return (name: string) => `${base}-${name}`;
}

function Defs({ id }: { id: (name: string) => string }) {
  return (
    <defs>
      {GRADS.map(([name, [x1, y1, x2, y2], a, b]) => (
        <linearGradient key={name} id={id(name)} x1={x1} y1={y1} x2={x2} y2={y2}>
          <stop offset="0" stopColor={a} />
          <stop offset="1" stopColor={b} />
        </linearGradient>
      ))}
      <radialGradient id={id("glow")} cx="0.5" cy="0.5" r="0.5">
        <stop offset="0" stopColor="var(--art-8b6cff)" stopOpacity="0.55" />
        <stop offset="1" stopColor="var(--art-8b6cff)" stopOpacity="0" />
      </radialGradient>
      <radialGradient id={id("glowc")} cx="0.5" cy="0.5" r="0.5">
        <stop offset="0" stopColor="var(--art-22d3ee)" stopOpacity="0.5" />
        <stop offset="1" stopColor="var(--art-22d3ee)" stopOpacity="0" />
      </radialGradient>
      <filter id={id("soft")} x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="6" />
      </filter>
    </defs>
  );
}

function Gem({ id, x, y, size, opacity = 1, broken = 0, seed = 1, outline = true, lit }: { id: (n: string) => string; x: number; y: number; size: number; opacity?: number; broken?: number; seed?: number; outline?: boolean; lit?: (facet: number) => boolean }) {
  const s = size / 456;
  let r = seed * 9301;
  const rand = () => {
    r = (r * 16807 + 11) % 2147483647;
    return r / 2147483647;
  };
  return (
    <g transform={`translate(${x} ${y}) scale(${s}) translate(-256 -256)`} opacity={opacity}>
      {FACETS.map(([pts, fill], i) => {
        const gone = rand() < broken;
        if (lit && !lit(i)) return <polygon key={i} points={pts} fill={`url(#${id(fill)})`} opacity={0.1} stroke="var(--art-c4b5fd)" strokeOpacity={0.35} strokeWidth={2} strokeLinejoin="round" />;
        if (!gone) return <polygon key={i} points={pts} fill={`url(#${id(fill)})`} />;
        const [cx, cy] = CENTROIDS[i];
        const dx = (cx - 256) * (0.5 + broken * 1.6) + (rand() - 0.5) * 120 * broken;
        const dy = (cy - 256) * (0.3 + broken * 1.2) - rand() * 160 * broken;
        const rot = (rand() - 0.5) * 140 * broken;
        return (
          <polygon
            key={i}
            points={pts}
            fill={`url(#${id(fill)})`}
            opacity={Math.max(0.12, 1 - broken * 0.9)}
            transform={`translate(${dx} ${dy}) rotate(${rot} ${cx} ${cy}) translate(${cx} ${cy}) scale(${0.85 - broken * 0.3}) translate(${-cx} ${-cy})`}
          />
        );
      })}
      {outline && broken < 0.2 && <polygon points="256,28 412,256 256,484 100,256" fill="none" stroke="var(--art-ffffff)" strokeOpacity=".22" strokeWidth="3" strokeLinejoin="round" />}
    </g>
  );
}

function Frame({ label, className, viewBox = "0 0 480 360", fill = false, children }: { label: string; className?: string; viewBox?: string; fill?: boolean; children: (id: (n: string) => string) => ReactNode }) {
  const id = useIds();
  return (
    <svg viewBox={viewBox} preserveAspectRatio={fill ? "xMidYMid slice" : undefined} role="img" aria-label={label} className={cn("h-auto w-full overflow-visible", className)}>
      <Defs id={id} />
      {children(id)}
    </svg>
  );
}

function Beam({ x1, y1, x2, y2, color, width = 2.4, opacity = 1 }: { x1: number; y1: number; x2: number; y2: number; color: string; width?: number; opacity?: number }) {
  return (
    <g opacity={opacity}>
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={width * 4} strokeOpacity="0.18" strokeLinecap="round" />
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={width} strokeLinecap="round" />
    </g>
  );
}

function Stars({ count = 40, seed = 3 }: { count?: number; seed?: number }) {
  let r = seed * 7919;
  const rand = () => {
    r = (r * 48271) % 2147483647;
    return r / 2147483647;
  };
  return (
    <g>
      {Array.from({ length: count }, (_, i) => (
        <circle key={i} cx={rand() * 480} cy={rand() * 360} r={0.5 + rand() * 1.1} fill="var(--art-c4b5fd)" opacity={0.15 + rand() * 0.45} />
      ))}
    </g>
  );
}


const VIEW = "0 0 480 270";
const EXPERT = new Set([0, 2, 4, 6, 8, 10, 13, 14, 15, 17, 18]);
const PROBE = new Set([0, 4, 6, 14, 17, 18]);
const BOND_DIM = new Set([6, 10, 14]);

function hash(text: string): number {
  let h = 7;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) % 2147483647;
  return h || 1;
}

function Legacy({ id }: { id: (n: string) => string }) {
  const line: [number, number, number][] = [[250, 140, 72], [330, 142, 54], [394, 144, 40], [444, 146, 28]];
  return (
    <>
      <ellipse cx="200" cy="138" rx="210" ry="120" fill={`url(#${id("glow")})`} />
      <polygon points="150,138 480,70 480,215" fill="var(--art-a78bfa)" opacity="0.08" />
      <Beam x1={0} y1={142} x2={86} y2={140} color="var(--art-ffffff)" width={2.4} />
      {line.map(([x, y, s], i) => (
        <Beam key={`b${i}`} x1={i === 0 ? 176 : line[i - 1][0] + line[i - 1][2] / 2.4} y1={y - 2} x2={x - s / 2.4} y2={y} color={["var(--art-a78bfa)", "var(--art-22d3ee)", "var(--art-f472b6)", "var(--art-a78bfa)"][i]} width={1.8} />
      ))}
      <Gem id={id} x={136} y={138} size={150} />
      {line.map(([x, y, s], i) => (
        <Gem key={i} id={id} x={x} y={y} size={s} opacity={0.92 - i * 0.16} outline={false} />
      ))}
    </>
  );
}

function Bond({ id }: { id: (n: string) => string }) {
  const lit = (f: number) => !BOND_DIM.has(f);
  return (
    <>
      <ellipse cx="240" cy="140" rx="200" ry="120" fill={`url(#${id("glow")})`} />
      <ellipse cx="240" cy="140" rx="70" ry="60" fill="var(--art-f472b6)" opacity="0.16" />
      <path d="M 120 214 C 190 60, 290 60, 360 214" fill="none" stroke="var(--art-f472b6)" strokeOpacity="0.5" strokeWidth="1.6" strokeDasharray="4 6" />
      <path d="M 120 66 C 190 220, 290 220, 360 66" fill="none" stroke="var(--art-a78bfa)" strokeOpacity="0.45" strokeWidth="1.6" strokeDasharray="4 6" />
      <g transform="rotate(-14 188 140)">
        <Gem id={id} x={188} y={140} size={140} lit={lit} />
      </g>
      <g transform="rotate(14 292 140)">
        <Gem id={id} x={292} y={140} size={140} lit={lit} seed={3} />
      </g>
      <circle cx="240" cy="140" r="5" fill="var(--art-ffffff)" />
      <circle cx="240" cy="140" r="20" fill="var(--art-ffffff)" opacity="0.16" />
    </>
  );
}

function Expert({ id }: { id: (n: string) => string }) {
  return (
    <>
      {Array.from({ length: 13 }, (_, i) => (
        <line key={`v${i}`} x1={i * 40} y1={0} x2={i * 40} y2={270} stroke="var(--art-22d3ee)" strokeOpacity="0.07" />
      ))}
      {Array.from({ length: 8 }, (_, i) => (
        <line key={`h${i}`} x1={0} y1={i * 40 + 15} x2={480} y2={i * 40 + 15} stroke="var(--art-22d3ee)" strokeOpacity="0.07" />
      ))}
      <ellipse cx="220" cy="138" rx="190" ry="110" fill={`url(#${id("glowc")})`} />
      <Beam x1={0} y1={146} x2={170} y2={140} color="var(--art-ffffff)" width={2.2} />
      <Beam x1={262} y1={136} x2={480} y2={108} color="var(--art-22d3ee)" width={2.2} />
      <Beam x1={262} y1={140} x2={480} y2={140} color="var(--art-a78bfa)" width={2.2} />
      {[300, 340, 380, 420, 460].map((x) => (
        <line key={x} x1={x} y1={116} x2={x} y2={126} stroke="var(--art-22d3ee)" strokeOpacity="0.6" strokeWidth="1.4" />
      ))}
      <Gem id={id} x={216} y={138} size={176} lit={(f) => EXPERT.has(f)} />
      <rect x="150" y="62" width="132" height="152" fill="none" stroke="var(--art-22d3ee)" strokeOpacity="0.28" strokeDasharray="2 6" />
    </>
  );
}

function Probe({ id }: { id: (n: string) => string }) {
  const dots: [number, number][] = [[96, 70], [362, 58], [404, 196], [70, 204], [318, 230], [150, 40], [430, 110], [40, 130]];
  return (
    <>
      <ellipse cx="240" cy="136" rx="200" ry="120" fill={`url(#${id("glowc")})`} />
      {[56, 86, 118].map((r, i) => (
        <circle key={r} cx="240" cy="136" r={r} fill="none" stroke={i === 1 ? "var(--art-a78bfa)" : "var(--art-22d3ee)"} strokeOpacity={0.45 - i * 0.1} strokeWidth="1.4" strokeDasharray={i === 2 ? "2 7" : "6 6"} />
      ))}
      <line x1="240" y1="136" x2="352" y2="74" stroke="var(--art-22d3ee)" strokeOpacity="0.7" strokeWidth="1.6" />
      <path d="M 240 136 L 352 74 A 128 128 0 0 1 366 150 Z" fill="var(--art-22d3ee)" opacity="0.1" />
      {dots.map(([x, y], i) => (
        <g key={i}>
          <circle cx={x} cy={y} r="3" fill={["var(--art-22d3ee)", "var(--art-a78bfa)", "var(--art-f472b6)"][i % 3]} />
          <circle cx={x} cy={y} r="9" fill={["var(--art-22d3ee)", "var(--art-a78bfa)", "var(--art-f472b6)"][i % 3]} opacity="0.16" />
        </g>
      ))}
      <Gem id={id} x={240} y={136} size={118} lit={(f) => PROBE.has(f)} />
    </>
  );
}

function Custom({ id, seed }: { id: (n: string) => string; seed: number }) {
  return (
    <>
      <ellipse cx="240" cy="138" rx="200" ry="120" fill={`url(#${id("glow")})`} />
      {[0, 1, 2, 3, 4, 5].map((i) => {
        const a = (i / 6) * Math.PI * 2 + (seed % 7) / 7;
        return <line key={i} x1={240 + Math.cos(a) * 170} y1={138 + Math.sin(a) * 100} x2={240 + Math.cos(a) * 92} y2={138 + Math.sin(a) * 56} stroke={["var(--art-a78bfa)", "var(--art-22d3ee)", "var(--art-f472b6)"][i % 3]} strokeOpacity="0.45" strokeWidth="1.4" strokeDasharray="3 5" />;
      })}
      <Gem id={id} x={240} y={140} size={156} broken={0.32} seed={seed} />
      <circle cx="240" cy="140" r="4" fill="var(--art-ffffff)" />
    </>
  );
}

export function SpecterArt({ kind, seed, label, className }: { kind: SpecterKind; seed?: string; label: string; className?: string }) {
  return (
    <Frame label={label} viewBox={VIEW} fill className={cn("overflow-hidden", className)}>
      {(id) => (
        <>
          <rect width="480" height="270" fill="var(--art-06070f)" />
          <Stars count={34} seed={kind.length + 5} />
          {kind === "legacy" && <Legacy id={id} />}
          {kind === "bond" && <Bond id={id} />}
          {kind === "expert" && <Expert id={id} />}
          {kind === "probe" && <Probe id={id} />}
          {kind === "custom" && <Custom id={id} seed={hash(seed ?? "custom") % 97} />}
        </>
      )}
    </Frame>
  );
}
