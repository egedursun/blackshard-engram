import { lazy, Suspense } from "react";

import type { GameView } from "../../protocol";
import { BrandLoader } from "../../ui/brand-loader";
import { Disclosure } from "../../ui/disclosure";
import { type GameWords } from "./words";

type Props = { game: GameView; w: GameWords; name: string };

const DartsPane = lazy(() => import("./aim/darts-pane").then((m) => ({ default: m.DartsPane })));
const ArcheryPane = lazy(() => import("./aim/archery-pane").then((m) => ({ default: m.ArcheryPane })));
const PoolPane = lazy(() => import("./pool/PoolPane"));
const BowlingPane = lazy(() => import("./bowling/BowlingPane"));

const LOADING: Record<string, string> = { darts: "h-[360px]", archery: "h-[360px]", pool: "mt-1 h-[420px]", bowling: "mt-1 h-[420px]" };

function Loading({ kind, w }: { kind: string; w: GameWords }) {
  return (
    <div data-skill-loading={kind} className={`grid w-full place-items-center rounded-xl bg-black/30 ring-1 ring-border ${LOADING[kind] ?? "h-[360px]"}`}>
      <BrandLoader label={w.loadingGame} />
    </div>
  );
}

function Rules({ kind, w }: { kind: string; w: GameWords }) {
  return (
    <Disclosure label={w.rulesLabel} tone="muted" className="mt-3">
      <p data-rules={kind} className="text-xs leading-relaxed text-muted-foreground">
        {w.rules[kind]}
      </p>
    </Disclosure>
  );
}

export function SkillPane({ game, w, name }: Props) {
  const body = game.darts ? (
    <DartsPane game={game} name={name} view={game.darts} />
  ) : game.archery ? (
    <ArcheryPane game={game} name={name} view={game.archery} />
  ) : game.bowling ? (
    <BowlingPane game={game} name={name} view={game.bowling} />
  ) : game.pool ? (
    <PoolPane game={game} name={name} view={game.pool} />
  ) : null;
  if (!body) return null;
  return (
    <>
      <Suspense fallback={<Loading kind={game.kind} w={w} />}>{body}</Suspense>
      <Rules kind={game.kind} w={w} />
    </>
  );
}
