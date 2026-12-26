import type { CardView } from "../../../protocol/CardView";
import { cn } from "../../../ui/utils";
import type { BowlWords } from "./words";

export type Box = { mark: string; split: boolean };

export function frameBoxes(frames: number[][], splits: number[][]): Box[][] {
  return frames.map((f, k) => {
    const tenth = k === 9;
    const out: Box[] = [];
    let rack = 0;
    f.forEach((n, j) => {
      const fresh = j === 0 || (tenth && rack === 0);
      const split = splits.some(([a, b]) => a === k && b === j);
      if (fresh && n === 10) {
        out.push({ mark: "X", split: false });
        rack = 0;
      } else if (!fresh && rack + n === 10) {
        out.push({ mark: "/", split: false });
        rack = 0;
      } else {
        out.push({ mark: n === 0 ? "–" : String(n), split });
        rack = fresh ? n : 0;
      }
    });
    return out;
  });
}

export function tally(frames: number[][]): { strikes: number; spares: number; opens: number } {
  let strikes = 0;
  let spares = 0;
  let opens = 0;
  frames.forEach((f, k) => {
    const marks = frameBoxes([f], [])[0];
    strikes += marks.filter((m) => m.mark === "X").length;
    spares += marks.filter((m) => m.mark === "/").length;
    if (k < 10 && f[0] !== 10 && f.length >= 2 && f[0] + f[1] < 10) opens++;
  });
  return { strikes, spares, opens };
}

function Row({ label, card, who, current, fresh }: { label: string; card: CardView; who: "owner" | "engram"; current: number | null; fresh: number | null }) {
  const boxes = frameBoxes(card.frames, card.splits);
  const settled = card.running.some((r) => r !== null);
  return (
    <tr>
      <th scope="row" className="pr-2 text-left align-middle">
        <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
          <span className={cn("size-2 rounded-full", who === "owner" ? "bg-dart-flight" : "bg-dart-flight-them")} />
          <span className="max-w-14 truncate">{label}</span>
        </span>
      </th>
      {Array.from({ length: 10 }, (_, k) => {
        const n = k === 9 ? 3 : 2;
        const cells = boxes[k] ? (k < 9 && boxes[k][0]?.mark === "X" ? [{ mark: "", split: false }, boxes[k][0]] : boxes[k]) : [];
        return (
          <td key={fresh === k ? `fresh-${card.frames.flat().length}` : k} data-frame={k + 1} data-fresh={fresh === k || undefined} className={cn(fresh === k && "animate-mark-in motion-reduce:animate-none", "h-11 border border-border/70 p-0 align-top", k === 9 ? "w-[54px]" : "w-[34px]", current === k && "bg-white/[0.06] ring-1 ring-inset", current === k && (who === "owner" ? "ring-dart-flight/70" : "ring-dart-flight-them/70"))}>
            <div className="flex justify-end">
              {Array.from({ length: n }, (_, j) => {
                const c = cells[j];
                return (
                  <span key={j} data-box className={cn("grid h-[17px] w-[16px] place-items-center border-b border-l border-border/60 font-mono text-[10px] leading-none text-foreground/85", j === 0 && n === 2 && "border-l-0", (c?.mark === "X" || c?.mark === "/") && "font-bold text-foreground")}>
                    {c?.split ? <span data-split className="grid size-[13px] place-items-center rounded-full ring-1 ring-foreground/70">{c.mark}</span> : (c?.mark ?? "")}
                  </span>
                );
              })}
            </div>
            <div data-running className="pt-0.5 text-center text-[11px] leading-4 font-semibold text-muted-foreground tabular-nums">
              {card.running[k] ?? ""}
            </div>
          </td>
        );
      })}
      <td data-card-total className={cn("w-10 pl-2 text-right text-sm font-semibold tabular-nums", who === "owner" ? "text-dart-flight" : "text-dart-flight-them")}>
        {settled ? card.total : ""}
      </td>
    </tr>
  );
}

export function Sheet({ owner, engram, name, w, current, fresh = null }: { owner: CardView; engram: CardView; name: string; w: BowlWords; current: { who: "owner" | "engram"; frame: number } | null; fresh?: { who: "owner" | "engram"; frame: number } | null }) {
  return (
    <table data-scorecard className="mt-3 w-full border-collapse" aria-label={w.sheet}>
      <thead>
        <tr>
          <th />
          {Array.from({ length: 10 }, (_, i) => (
            <th key={i} scope="col" className="pb-1 text-center text-[10px] font-normal text-muted-foreground tabular-nums">
              {i + 1}
            </th>
          ))}
          <th scope="col" className="pb-1 pl-2 text-right text-[10px] font-normal text-muted-foreground">
            {w.total}
          </th>
        </tr>
      </thead>
      <tbody>
        <Row label={w.you} card={owner} who="owner" current={current?.who === "owner" ? current.frame : null} fresh={fresh?.who === "owner" ? fresh.frame : null} />
        <Row label={name} card={engram} who="engram" current={current?.who === "engram" ? current.frame : null} fresh={fresh?.who === "engram" ? fresh.frame : null} />
      </tbody>
    </table>
  );
}
