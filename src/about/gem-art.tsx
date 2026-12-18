import { useId, type ReactNode } from "react";

import { t } from "@/i18n";
import { cn } from "@/lib/utils";

type Grad = [string, [number, number, number, number], string, string];

const GRADS: Grad[] = [
  ["ulo", [0, 0, 1, 1], "#a5f3fc", "#22d3ee"],
  ["uli", [0, 0, 0, 1], "#1e1b4b", "#312e81"],
  ["uri", [1, 0, 0, 1], "#312e81", "#5b3fd6"],
  ["uro", [1, 0, 0, 1], "#f472b6", "#ec4899"],
  ["cl", [0, 0, 1, 1], "#22d3ee", "#06b6d4"],
  ["cr", [1, 0, 0, 1], "#fbcfe8", "#f472b6"],
  ["bl", [0, 0, 1, 1], "#06b6d4", "#0e7490"],
  ["br", [1, 0, 0, 1], "#f472b6", "#ec4899"],
  ["kl", [0, 0, 1, 1], "#5b3fd6", "#7c3aed"],
  ["kr", [1, 0, 0, 1], "#1e1b4b", "#120f2b"],
  ["ll", [0, 0, 0, 1], "#f472b6", "#ec4899"],
  ["lr", [0, 0, 0, 1], "#22d3ee", "#06b6d4"],
  ["llo", [0, 0, 1, 1], "#312e81", "#120f2b"],
  ["lro", [1, 0, 0, 1], "#5b3fd6", "#1e1b4b"],
  ["lla", [0, 0, 1, 1], "#0891b2", "#155e75"],
  ["lle", [0, 0, 0, 1], "#f472b6", "#9d174d"],
  ["lra", [1, 0, 0, 1], "#7c3aed", "#5b3fd6"],
  ["lre", [0, 0, 0, 1], "#22d3ee", "#0e7490"],
  ["acc", [0, 0, 1, 1], "#ede9fe", "#8b6cff"],
  ["dark", [0, 0, 1, 1], "#1e1b4b", "#0b0a1f"],
  ["dark2", [1, 0, 0, 1], "#312e81", "#120f2b"],
  ["beam", [0, 0, 1, 0], "rgba(255,255,255,0)", "#ffffff"],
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
        <stop offset="0" stopColor="#8b6cff" stopOpacity="0.55" />
        <stop offset="1" stopColor="#8b6cff" stopOpacity="0" />
      </radialGradient>
      <radialGradient id={id("glowc")} cx="0.5" cy="0.5" r="0.5">
        <stop offset="0" stopColor="#22d3ee" stopOpacity="0.5" />
        <stop offset="1" stopColor="#22d3ee" stopOpacity="0" />
      </radialGradient>
      <filter id={id("soft")} x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="6" />
      </filter>
    </defs>
  );
}

export function Gem({ id, x, y, size, opacity = 1, broken = 0, seed = 1, outline = true, lit }: { id: (n: string) => string; x: number; y: number; size: number; opacity?: number; broken?: number; seed?: number; outline?: boolean; lit?: (facet: number) => boolean }) {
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
        if (lit && !lit(i)) return <polygon key={i} points={pts} fill={`url(#${id(fill)})`} opacity={0.1} stroke="#c4b5fd" strokeOpacity={0.35} strokeWidth={2} strokeLinejoin="round" />;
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
      {outline && broken < 0.2 && <polygon points="256,28 412,256 256,484 100,256" fill="none" stroke="#fff" strokeOpacity=".22" strokeWidth="3" strokeLinejoin="round" />}
    </g>
  );
}

export function Frame({ label, className, viewBox = "0 0 480 360", fill = false, children }: { label: string; className?: string; viewBox?: string; fill?: boolean; children: (id: (n: string) => string) => ReactNode }) {
  const id = useIds();
  return (
    <svg viewBox={viewBox} preserveAspectRatio={fill ? "xMidYMid slice" : undefined} role="img" aria-label={label} className={cn("h-auto w-full overflow-visible", className)}>
      <Defs id={id} />
      {children(id)}
    </svg>
  );
}

export function Beam({ x1, y1, x2, y2, color, width = 2.4, opacity = 1 }: { x1: number; y1: number; x2: number; y2: number; color: string; width?: number; opacity?: number }) {
  return (
    <g opacity={opacity}>
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={width * 4} strokeOpacity="0.18" strokeLinecap="round" />
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={width} strokeLinecap="round" />
    </g>
  );
}

export function Stars({ count = 40, seed = 3 }: { count?: number; seed?: number }) {
  let r = seed * 7919;
  const rand = () => {
    r = (r * 48271) % 2147483647;
    return r / 2147483647;
  };
  return (
    <g>
      {Array.from({ length: count }, (_, i) => (
        <circle key={i} cx={rand() * 480} cy={rand() * 360} r={0.5 + rand() * 1.1} fill="#c4b5fd" opacity={0.15 + rand() * 0.45} />
      ))}
    </g>
  );
}

export function LostArt({ className }: { className?: string }) {
  return (
    <Frame label={t.about.art.lost} className={className}>
      {(id) => (
        <>
          <Stars count={36} seed={5} />
          <ellipse cx="110" cy="190" rx="110" ry="110" fill={`url(#${id("glow")})`} />
          <line x1="20" y1="290" x2="460" y2="290" stroke="#8b6cff" strokeOpacity="0.25" />
          {[0, 1, 2, 3, 4].map((i) => (
            <Gem key={i} id={id} x={70 + i * 88} y={200} size={150 - i * 4} broken={i * 0.24} seed={i + 2} opacity={1 - i * 0.12} />
          ))}
        </>
      )}
    </Frame>
  );
}

type Pt = [number, number];
type Tri = [Pt, Pt, Pt];

function rng(seed: number) {
  let r = seed * 2654435761 % 2147483647 || 1;
  return () => {
    r = (r * 48271) % 2147483647;
    return r / 2147483647;
  };
}

function inside(p: Pt, poly: Pt[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

function delaunay(points: Pt[]): Tri[] {
  const big: Tri = [[-2000, -2000], [3000, -2000], [500, 3000]];
  let tris: Tri[] = [big];
  const circum = (t: Tri) => {
    const [[ax, ay], [bx, by], [cx, cy]] = t;
    const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
    const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d;
    const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d;
    return [ux, uy, (ax - ux) ** 2 + (ay - uy) ** 2] as const;
  };
  for (const p of points) {
    const bad = tris.filter((t) => {
      const [ux, uy, r] = circum(t);
      return (p[0] - ux) ** 2 + (p[1] - uy) ** 2 < r;
    });
    const edges: [Pt, Pt][] = [];
    for (const t of bad) {
      for (const [a, b] of [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]] as [Pt, Pt][]) {
        const shared = bad.some((o) => o !== t && o.includes(a) && o.includes(b));
        if (!shared) edges.push([a, b]);
      }
    }
    tris = tris.filter((t) => !bad.includes(t));
    for (const [a, b] of edges) tris.push([a, b, p]);
  }
  return tris.filter((t) => !t.some((v) => big.includes(v)));
}

function lowPoly(outline: Pt[], step: number, seed: number, extra: Pt[] = []): Tri[] {
  const rand = rng(seed);
  const xs = outline.map((p) => p[0]);
  const ys = outline.map((p) => p[1]);
  const pts: Pt[] = [...outline, ...extra];
  for (let y = Math.min(...ys) + step * 0.5; y < Math.max(...ys); y += step) {
    for (let x = Math.min(...xs) + step * 0.5; x < Math.max(...xs); x += step) {
      const p: Pt = [x + (rand() - 0.5) * step * 0.8, y + (rand() - 0.5) * step * 0.8];
      if (inside(p, outline) && extra.every((e) => Math.hypot(e[0] - p[0], e[1] - p[1]) > step * 0.45)) pts.push(p);
    }
  }
  return delaunay(pts).filter((t) => inside([(t[0][0] + t[1][0] + t[2][0]) / 3, (t[0][1] + t[1][1] + t[2][1]) / 3], outline));
}

function centroid(t: Tri): Pt {
  return [(t[0][0] + t[1][0] + t[2][0]) / 3, (t[0][1] + t[1][1] + t[2][1]) / 3];
}

function triPoints(t: Tri): string {
  return t.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
}

function shade(t: Tri, light: Pt): number {
  const [ax, ay] = t[0];
  const [bx, by] = t[1];
  const [cx, cy] = t[2];
  const nx = (by - ay) * 1 - 0 * (cy - ay);
  const ny = 0 * (cx - ax) - (bx - ax) * 1;
  const len = Math.hypot(nx, ny) || 1;
  const c = centroid(t);
  return 0.5 + 0.5 * (((c[0] - light[0]) * nx + (c[1] - light[1]) * ny) / (len * 400));
}

function mix(a: string, b: string, t: number): string {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  const k = Math.min(1, Math.max(0, t));
  return `rgb(${pa.map((v, i) => Math.round(v + (pb[i] - v) * k)).join(",")})`;
}

const HEAD: Pt[] = [
  [140, 70], [168, 71], [192, 77], [210, 88], [223, 104], [231, 124], [234, 146], [229, 158], [234, 170], [242, 188], [247, 200], [239, 207], [234, 209], [238, 216], [233, 221], [236, 227], [230, 234], [234, 246], [228, 258], [216, 263], [200, 265], [191, 272], [189, 300], [118, 300], [117, 278], [104, 262], [84, 240], [68, 208], [62, 172], [67, 136], [82, 106], [106, 84],
];

const JAW: Pt[] = [[224, 260], [204, 254], [184, 247], [168, 238], [162, 226]];
const EAR: Pt[] = Array.from({ length: 10 }, (_, i) => {
  const a = (i / 10) * Math.PI * 2;
  return [158 + Math.cos(a) * 10, 196 + Math.sin(a) * 19] as Pt;
});
const EYE: Pt[] = [[210, 163], [222, 161], [219, 168]];

function jawBelow(x: number, y: number): boolean {
  if (x < 160) return false;
  for (let i = 0; i < JAW.length - 1; i++) {
    const [ax, ay] = JAW[i];
    const [bx, by] = JAW[i + 1];
    if (x <= ax && x >= bx) return y > ay + ((x - ax) / (bx - ax)) * (by - ay);
  }
  return x > JAW[0][0] ? y > JAW[0][1] : false;
}

function ramp(t: number): string {
  const stops: [number, string][] = [[0, "#67e8f9"], [0.32, "#22d3ee"], [0.55, "#6d4ae0"], [0.75, "#8b3fd9"], [1, "#ec4899"]];
  const k = Math.min(1, Math.max(0, t));
  for (let i = 0; i < stops.length - 1; i++) {
    const [ta, ca] = stops[i];
    const [tb, cb] = stops[i + 1];
    if (k <= tb) return mix(ca, cb, (k - ta) / (tb - ta));
  }
  return stops[stops.length - 1][1];
}

function darken(rgb: string, f: number): string {
  const v = rgb.match(/\d+/g)!.map(Number);
  return `rgb(${v.map((c) => Math.round(c * f)).join(",")})`;
}

function headTris() {
  const tris = lowPoly(HEAD, 17, 4, [...JAW, ...EAR, ...EYE]);
  const rand = rng(77);
  return tris.map((t) => {
    const [x, y] = centroid(t);
    const g = ((x - 62) / 185) * 0.42 + ((y - 70) / 230) * 0.78;
    let fill = ramp(g);
    const light = 0.82 + shade(t, [40, 20]) * 0.22 + (rand() - 0.5) * 0.12;
    let f = light;
    if (inside([x, y], EYE)) fill = "#1e1b4b";
    else if (inside([x, y], EAR)) f *= 1.12;
    else if (jawBelow(x, y)) f *= 0.72;
    else if (x < 112) f *= 0.82;
    return { t, fill: darken(fill, Math.min(1.08, f)), opacity: 1 };
  });
}

export function MirrorArt({ className }: { className?: string }) {
  const head = headTris();
  const mirrorOutline: Pt[] = Array.from({ length: 16 }, (_, i) => {
    const a = (i / 16) * Math.PI * 2;
    return [346 + Math.cos(a) * 92, 180 + Math.sin(a) * 124];
  });
  const mirror = lowPoly(mirrorOutline, 30, 9);
  const darks = ["#120f2b", "#1e1b4b", "#0b0a1f", "#312e81", "#160f3a"];
  const rand = rng(21);
  return (
    <Frame label={t.about.art.mirror} className={className}>
      {(id) => {
        const clip = `${id("mirror")}`;
        return (
          <>
            <defs>
              <clipPath id={clip}>
                <polygon points={mirrorOutline.map((p) => p.join(",")).join(" ")} />
              </clipPath>
            </defs>
            <Stars count={30} seed={8} />
            <ellipse cx="346" cy="180" rx="150" ry="170" fill={`url(#${id("glow")})`} />
            {mirror.map((t, i) => (
              <polygon key={`m${i}`} points={triPoints(t)} fill={darks[Math.floor(rand() * darks.length)]} stroke="#000" strokeOpacity="0.25" strokeWidth="0.6" />
            ))}
            <g clipPath={`url(#${clip})`} opacity="0.5">
              <g transform="translate(616 0) scale(-1 1) translate(176 0)">
                {head.map(({ t, fill }, i) => (
                  <polygon key={`r${i}`} points={triPoints(t)} fill={fill} opacity={0.75} />
                ))}
              </g>
            </g>
            <polygon points={`${mirrorOutline[11].join(",")} ${mirrorOutline[12].join(",")} 330,120`} fill="#ede9fe" opacity="0.18" />
            <polygon points={mirrorOutline.map((p) => p.join(",")).join(" ")} fill="none" stroke={`url(#${id("ulo")})`} strokeWidth="3" strokeLinejoin="round" />
            <polygon points="300,312 392,312 372,300 320,300" fill="#1e1b4b" />
            <g transform="translate(-30 0)">
              {head.map(({ t, fill, opacity }, i) => (
                <polygon key={`h${i}`} points={triPoints(t)} fill={fill} opacity={opacity} stroke="#05060d" strokeOpacity="0.35" strokeWidth="0.6" />
              ))}
              <polygon points={HEAD.map((p) => p.join(",")).join(" ")} fill="none" stroke="#ffffff" strokeOpacity="0.25" strokeWidth="1.6" strokeLinejoin="round" />
              <polyline points={JAW.map((p) => p.join(",")).join(" ")} fill="none" stroke="#ffffff" strokeOpacity="0.4" strokeWidth="1.4" strokeLinejoin="round" />
              <polygon points={EAR.map((p) => p.join(",")).join(" ")} fill="none" stroke="#ffffff" strokeOpacity="0.28" strokeWidth="1.1" strokeLinejoin="round" />
            </g>
            <line x1="200" y1="164" x2="292" y2="164" stroke="#e9d5ff" strokeOpacity="0.35" strokeWidth="1.2" strokeDasharray="2 5" />
          </>
        );
      }}
    </Frame>
  );
}

export function EngramArt({ className }: { className?: string }) {
  return (
    <Frame label={t.about.art.engram} className={className}>
      {() => (
        <>
          <Stars count={30} seed={13} />
          <image href={`${import.meta.env.BASE_URL}about/engram.svg`} x="0" y="0" width="480" height="360" />
        </>
      )}
    </Frame>
  );
}

export function PrismArt({ className }: { className?: string }) {
  return (
    <Frame label={t.about.art.prism} className={className}>
      {(id) => (
        <>
          <Stars count={34} seed={11} />
          <ellipse cx="240" cy="180" rx="150" ry="150" fill={`url(#${id("glow")})`} />
          <Beam x1={0} y1={196} x2={214} y2={182} color="#ffffff" width={2.6} />
          <polygon points="270,190 480,110 480,150" fill="#a78bfa" opacity="0.14" />
          <polygon points="270,190 480,170 480,212" fill="#22d3ee" opacity="0.14" />
          <polygon points="270,190 480,232 480,272" fill="#f472b6" opacity="0.14" />
          <Beam x1={268} y1={188} x2={480} y2={128} color="#a78bfa" />
          <Beam x1={268} y1={190} x2={480} y2={190} color="#22d3ee" />
          <Beam x1={268} y1={192} x2={480} y2={252} color="#f472b6" />
          <Gem id={id} x={240} y={180} size={230} />
          <circle cx="226" cy="184" r="4" fill="#fff" />
          <circle cx="226" cy="184" r="14" fill="#fff" opacity="0.18" />
        </>
      )}
    </Frame>
  );
}

export function GenerationsArt({ className }: { className?: string }) {
  const gems: [number, number, number][] = [[70, 190, 150], [190, 192, 120], [296, 194, 94], [384, 196, 72]];
  return (
    <Frame label={t.about.art.generations} className={className}>
      {(id) => (
        <>
          <Stars count={32} seed={17} />
          <ellipse cx="200" cy="190" rx="200" ry="130" fill={`url(#${id("glow")})`} />
          <Beam x1={0} y1={186} x2={60} y2={186} color="#ffffff" />
          <Beam x1={80} y1={188} x2={182} y2={190} color="#a78bfa" />
          <Beam x1={198} y1={190} x2={290} y2={192} color="#22d3ee" />
          <Beam x1={302} y1={193} x2={378} y2={195} color="#f472b6" />
          <Beam x1={392} y1={195} x2={480} y2={160} color="#a78bfa" width={1.8} />
          <Beam x1={392} y1={196} x2={480} y2={196} color="#22d3ee" width={1.8} />
          <Beam x1={392} y1={197} x2={480} y2={232} color="#f472b6" width={1.8} />
          {gems.map(([x, y, s], i) => (
            <Gem key={i} id={id} x={x} y={y} size={s} />
          ))}
          <line x1="20" y1="300" x2="460" y2="300" stroke="#8b6cff" strokeOpacity="0.2" />
        </>
      )}
    </Frame>
  );
}

export function CollectiveArt({ className }: { className?: string }) {
  const orbit: [number, number, number][] = [];
  for (let ring = 0; ring < 2; ring++) {
    const count = ring === 0 ? 8 : 12;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + ring * 0.3;
      const r = ring === 0 ? 112 : 170;
      orbit.push([240 + Math.cos(a) * r * 1.15, 180 + Math.sin(a) * r * 0.78, ring === 0 ? 46 : 32]);
    }
  }
  return (
    <Frame label={t.about.art.collective} className={className}>
      {(id) => (
        <>
          <Stars count={40} seed={19} />
          <ellipse cx="240" cy="180" rx="210" ry="170" fill={`url(#${id("glowc")})`} />
          {orbit.map(([x, y], i) => (
            <line key={`l${i}`} x1={x} y1={y} x2={240} y2={180} stroke={["#a78bfa", "#22d3ee", "#f472b6"][i % 3]} strokeOpacity="0.28" strokeWidth="1.2" strokeDasharray="3 5" />
          ))}
          {orbit.map(([x, y, s], i) => (
            <Gem key={i} id={id} x={x} y={y} size={s} opacity={0.85} outline={false} />
          ))}
          <Gem id={id} x={240} y={180} size={170} />
          <circle cx="240" cy="180" r="70" fill={`url(#${id("glow")})`} />
        </>
      )}
    </Frame>
  );
}

export function HeroArt({ className }: { className?: string }) {
  const id = useIds();
  return (
    <svg viewBox="0 0 1200 440" role="img" aria-label={t.about.art.hero} className={cn("h-auto w-full", className)} preserveAspectRatio="xMidYMid slice">
      <Defs id={id} />
      <rect width="1200" height="440" fill="#05060d" />
      {Array.from({ length: 90 }, (_, i) => {
        const x = (i * 137.5) % 1200;
        const y = (i * 71.3) % 440;
        return <circle key={i} cx={x} cy={y} r={0.6 + ((i * 7) % 10) / 10} fill="#c4b5fd" opacity={0.12 + ((i * 13) % 10) / 30} />;
      })}
      <ellipse cx="600" cy="220" rx="420" ry="260" fill={`url(#${id("glow")})`} />
      <Beam x1={0} y1={232} x2={560} y2={212} color="#ffffff" width={3} />
      <polygon points="640,214 1200,40 1200,130" fill="#a78bfa" opacity="0.12" />
      <polygon points="640,216 1200,180 1200,260" fill="#22d3ee" opacity="0.12" />
      <polygon points="640,218 1200,320 1200,410" fill="#f472b6" opacity="0.12" />
      <Beam x1={640} y1={212} x2={1200} y2={84} color="#a78bfa" width={3} />
      <Beam x1={640} y1={216} x2={1200} y2={220} color="#22d3ee" width={3} />
      <Beam x1={640} y1={220} x2={1200} y2={366} color="#f472b6" width={3} />
      <Gem id={id} x={600} y={214} size={330} />
      <circle cx="582" cy="216" r="5" fill="#fff" />
      <circle cx="582" cy="216" r="22" fill="#fff" opacity="0.16" />
    </svg>
  );
}
