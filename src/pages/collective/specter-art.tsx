import type { SpecterKind } from "@/lib/api";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { Beam, Frame, Gem, Stars } from "@/about/gem-art";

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
      <polygon points="150,138 480,70 480,215" fill="#a78bfa" opacity="0.08" />
      <Beam x1={0} y1={142} x2={86} y2={140} color="#ffffff" width={2.4} />
      {line.map(([x, y, s], i) => (
        <Beam key={`b${i}`} x1={i === 0 ? 176 : line[i - 1][0] + line[i - 1][2] / 2.4} y1={y - 2} x2={x - s / 2.4} y2={y} color={["#a78bfa", "#22d3ee", "#f472b6", "#a78bfa"][i]} width={1.8} />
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
      <ellipse cx="240" cy="140" rx="70" ry="60" fill="#f472b6" opacity="0.16" />
      <path d="M 120 214 C 190 60, 290 60, 360 214" fill="none" stroke="#f472b6" strokeOpacity="0.5" strokeWidth="1.6" strokeDasharray="4 6" />
      <path d="M 120 66 C 190 220, 290 220, 360 66" fill="none" stroke="#a78bfa" strokeOpacity="0.45" strokeWidth="1.6" strokeDasharray="4 6" />
      <g transform="rotate(-14 188 140)">
        <Gem id={id} x={188} y={140} size={140} lit={lit} />
      </g>
      <g transform="rotate(14 292 140)">
        <Gem id={id} x={292} y={140} size={140} lit={lit} seed={3} />
      </g>
      <circle cx="240" cy="140" r="5" fill="#fff" />
      <circle cx="240" cy="140" r="20" fill="#fff" opacity="0.16" />
    </>
  );
}

function Expert({ id }: { id: (n: string) => string }) {
  return (
    <>
      {Array.from({ length: 13 }, (_, i) => (
        <line key={`v${i}`} x1={i * 40} y1={0} x2={i * 40} y2={270} stroke="#22d3ee" strokeOpacity="0.07" />
      ))}
      {Array.from({ length: 8 }, (_, i) => (
        <line key={`h${i}`} x1={0} y1={i * 40 + 15} x2={480} y2={i * 40 + 15} stroke="#22d3ee" strokeOpacity="0.07" />
      ))}
      <ellipse cx="220" cy="138" rx="190" ry="110" fill={`url(#${id("glowc")})`} />
      <Beam x1={0} y1={146} x2={170} y2={140} color="#ffffff" width={2.2} />
      <Beam x1={262} y1={136} x2={480} y2={108} color="#22d3ee" width={2.2} />
      <Beam x1={262} y1={140} x2={480} y2={140} color="#a78bfa" width={2.2} />
      {[300, 340, 380, 420, 460].map((x) => (
        <line key={x} x1={x} y1={116} x2={x} y2={126} stroke="#22d3ee" strokeOpacity="0.6" strokeWidth="1.4" />
      ))}
      <Gem id={id} x={216} y={138} size={176} lit={(f) => EXPERT.has(f)} />
      <rect x="150" y="62" width="132" height="152" fill="none" stroke="#22d3ee" strokeOpacity="0.28" strokeDasharray="2 6" />
    </>
  );
}

function Probe({ id }: { id: (n: string) => string }) {
  const dots: [number, number][] = [[96, 70], [362, 58], [404, 196], [70, 204], [318, 230], [150, 40], [430, 110], [40, 130]];
  return (
    <>
      <ellipse cx="240" cy="136" rx="200" ry="120" fill={`url(#${id("glowc")})`} />
      {[56, 86, 118].map((r, i) => (
        <circle key={r} cx="240" cy="136" r={r} fill="none" stroke={i === 1 ? "#a78bfa" : "#22d3ee"} strokeOpacity={0.45 - i * 0.1} strokeWidth="1.4" strokeDasharray={i === 2 ? "2 7" : "6 6"} />
      ))}
      <line x1="240" y1="136" x2="352" y2="74" stroke="#22d3ee" strokeOpacity="0.7" strokeWidth="1.6" />
      <path d="M 240 136 L 352 74 A 128 128 0 0 1 366 150 Z" fill="#22d3ee" opacity="0.1" />
      {dots.map(([x, y], i) => (
        <g key={i}>
          <circle cx={x} cy={y} r="3" fill={["#22d3ee", "#a78bfa", "#f472b6"][i % 3]} />
          <circle cx={x} cy={y} r="9" fill={["#22d3ee", "#a78bfa", "#f472b6"][i % 3]} opacity="0.16" />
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
        return <line key={i} x1={240 + Math.cos(a) * 170} y1={138 + Math.sin(a) * 100} x2={240 + Math.cos(a) * 92} y2={138 + Math.sin(a) * 56} stroke={["#a78bfa", "#22d3ee", "#f472b6"][i % 3]} strokeOpacity="0.45" strokeWidth="1.4" strokeDasharray="3 5" />;
      })}
      <Gem id={id} x={240} y={140} size={156} broken={0.32} seed={seed} />
      <circle cx="240" cy="140" r="4" fill="#fff" />
    </>
  );
}

export function SpecterArt({ kind, seed, className }: { kind: SpecterKind; seed?: string; className?: string }) {
  return (
    <Frame label={t.collective.specters.art[kind]} viewBox={VIEW} fill className={cn("overflow-hidden", className)}>
      {(id) => (
        <>
          <rect width="480" height="270" fill="#06070f" />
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
