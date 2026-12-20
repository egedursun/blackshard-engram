import { useEffect, useState } from "react";
import { PauseCircle, Radio } from "lucide-react";

import { api, type Specter, type SpecterMode, type SpecterReadiness, type SpecterSanctions, type StandingDetail } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useEngrave } from "@/lib/use-engrave";
import { CardsConfirm, planCards, type CardsPlan } from "@/components/engrave/cards-confirm";
import { t } from "@/i18n";
import { errorText } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { PanelError } from "@/components/ui/load-error";
import { BlockSkeleton, Delayed } from "@/components/ui/skeleton";
import type { PageKey } from "@/shell/app-shell";
import { PrismArt } from "@/about/gem-art";
import { Toggle } from "@/components/chat/toggle";
import { Alert } from "@/components/ui/alert";
import { StandingDialog, useStanding } from "@/components/chat/collective/rating";
import { SetupWizard } from "./setup-wizard";
import { NewCustomCard, SpecterCard } from "./specter-card";
import { SpecterCardsBanner } from "./specter-cards-banner";
import { SpecterCreateDialog } from "./specter-create-dialog";
import { SpecterDelete } from "./specter-delete";
import { SpecterSettings } from "./specter-settings";
import type { CollectiveState } from "./use-collective";
import { specterName, type SpectersState } from "./use-specters";
import { RULES } from "@/lib/rules.generated";

function ready(state: CollectiveState, r: SpecterReadiness): boolean {
  const funded = Boolean(state.status?.creditKey) && (state.credits?.balance.availableMicro ?? 0) > 0;
  return funded && r.started && r.tagging && r.connection === null && r.card;
}

const emptyDetail: StandingDetail = { prestige: null, spread: Array<number>(RULES.ratingMax - RULES.ratingMin + 1).fill(0), history: [] };

function Heading({ title, body }: { title: string; body: string }) {
  return (
    <div className="min-w-0">
      <h3 className="text-[15px] font-semibold tracking-tight text-foreground">{title}</h3>
      <p className="mt-0.5 text-[12.5px] leading-5 text-muted-foreground">{body}</p>
    </div>
  );
}

export function SpectersPanel({ state, specters, onBuy, onNavigate }: { state: CollectiveState; specters: SpectersState; onBuy?: () => void; onNavigate: (page: PageKey) => void }) {
  const L = t.collective.specters;
  const { book, error, apply, refresh } = specters;
  const [busy, setBusy] = useState(false);
  const [turning, setTurning] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Specter | null>(null);
  const [wizard, setWizard] = useState<{ id: string; name: string } | null>(null);
  const [plan, setPlan] = useState<CardsPlan | null>(null);
  const [draft, setDraft] = useState<{ name: string; description: string; fields: number[]; mode: SpecterMode } | null>(null);
  const [planBusy, setPlanBusy] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const engrave = useEngrave({ onError: setPlanError });
  const { standing } = useStanding();
  const [rated, setRated] = useState<string | null>(null);
  const [sanctions, setSanctions] = useState<SpecterSanctions>({ locks: [], suspension: null });
  useEffect(() => {
    let live = true;
    api.spectersSanctions().then((s) => live && setSanctions(s), () => undefined);
    return () => {
      live = false;
    };
  }, [book?.paused, book?.specters.length]);
  const lockOf = (id: string) => sanctions.locks.find((l) => l.specter === id) ?? null;

  if (!book) {
    return error ? (
      state.error ? null : <PanelError title={t.collective.loadFailed.specters} detail={error} onRetry={() => void refresh()} />
    ) : (
      <Delayed>
        <BlockSkeleton blocks={3} />
      </Delayed>
    );
  }

  const synced = Boolean(state.status?.started);
  const presets = book.specters.filter((s) => s.kind !== "custom");
  const customs = book.specters.filter((s) => s.kind === "custom");
  const full = customs.length >= book.maxCustom;
  const opened = book.specters.find((s) => s.id === openId) ?? null;
  const job = engrave.status && (engrave.status.phase === "running" || engrave.status.phase === "paused") ? engrave.status : null;
  const writing = new Set(job?.specters.map((p) => p.id) ?? []);
  const cardsStale = Boolean(engrave.status?.card && engrave.status.stale);

  const writeCards = () => {
    setPlanError(null);
    setDraft(null);
    setPlan(planCards(book, engrave.status));
  };

  async function confirmCards() {
    setPlanBusy(true);
    setPlanError(null);
    try {
      if (draft) {
        await apply(() => api.spectersCreate(draft.name, draft.description, draft.fields, draft.mode));
        setNotice(L.custom.created(draft.name));
        setCreating(false);
        setDraft(null);
      } else if (!(await engrave.start())) {
        return;
      }
      setPlan(null);
      void engrave.refresh();
    } catch (err) {
      setPlanError(errorText(err));
    } finally {
      setPlanBusy(false);
    }
  }

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    setFailure(null);
    try {
      await work();
    } catch (err) {
      setFailure(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggle(specter: Specter, on: boolean) {
    const name = specterName(specter);
    setNotice(null);
    setFailure(null);
    setTurning(specter.id);
    try {
      if (!on) {
        await apply(() => api.spectersSetOn(specter.id, false));
        return;
      }
      const readiness = await api.spectersReadiness(specter.id);
      if (!ready(state, readiness)) {
        setOpenId(null);
        setWizard({ id: specter.id, name });
        return;
      }
      await apply(() => api.spectersSetOn(specter.id, true));
      setNotice(L.readiness.turnedOn(name));
    } catch (err) {
      setFailure(errorText(err));
    } finally {
      setTurning(null);
    }
  }

  const card = (specter: Specter, size: "lg" | "sm") => (
    <SpecterCard
      key={specter.id}
      specter={specter}
      book={book}
      size={size}
      busy={busy || turning !== null}
      turning={turning === specter.id}
      writing={writing.has(specter.id)}
      standing={standing === undefined ? undefined : (standing?.specters.find((s) => s.id === specter.id)?.detail ?? (standing ? emptyDetail : null))}
      onStanding={synced ? () => setRated(specter.id) : undefined}
      lock={lockOf(specter.id)}
      onToggle={(on) => void toggle(specter, on)}
      onOpen={() => setOpenId(specter.id)}
    />
  );

  return (
    <div className="space-y-8">
      <section className="relative overflow-hidden rounded-2xl bg-card/40 ring-1 ring-inset ring-brand-violet/25">
        <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand-violet/70 to-transparent" />
        <div className="grid items-center gap-2 md:grid-cols-[1fr_280px]">
          <div className="px-6 pt-6 pb-2 md:pb-6">
            <h3 className="text-[19px] font-semibold tracking-tight text-foreground">{L.intro.title}</h3>
            <p className="mt-1.5 max-w-xl text-[13.5px] leading-6 text-muted-foreground">{L.intro.body}</p>
          </div>
          <PrismArt className="hidden h-full w-full md:block" />
        </div>
        <div id="specters-pause" className={cn("border-t px-6 py-4 transition-colors max-md:px-4", book.paused || sanctions.suspension ? "border-warning/30 bg-warning/[0.07]" : "border-border/60 bg-background/30")}>
          <div className="flex items-center gap-4 max-md:gap-3">
            <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl ring-1 ring-inset", book.paused || sanctions.suspension ? "bg-warning/12 text-warning ring-warning/30" : "bg-success/12 text-success ring-success/30")}>
              {book.paused || sanctions.suspension ? <PauseCircle className="size-5" /> : <Radio className="size-5" />}
            </span>
            <p className="min-w-0 flex-1 text-[14px] font-semibold text-foreground">{L.pause.label}</p>
            <Toggle hideLabel checked={book.paused || sanctions.suspension !== null} disabled={busy || sanctions.suspension !== null} label={L.pause.label} onChange={(paused) => void run(() => apply(() => api.spectersSetPaused(paused)))} />
          </div>
          {sanctions.suspension ? (
            <div className="mt-2 space-y-1 text-[12.5px] leading-5 md:pr-16 md:pl-14">
              <p className="text-foreground/85">{L.pause.suspended(formatDateTime(sanctions.suspension.until))}</p>
              <p className="text-warning">{L.pause.reason(sanctions.suspension.reason)}</p>
            </div>
          ) : (
            <p className="mt-2 text-[12.5px] leading-5 text-muted-foreground md:pr-16 md:pl-14">{book.paused ? L.pause.on : L.pause.off}</p>
          )}
        </div>
      </section>

      {notice && (
        <Alert tone="success" onDismiss={() => setNotice(null)} className="animate-panel-in">
          {notice}
        </Alert>
      )}
      {failure && (
        <Alert tone="destructive" onDismiss={() => setFailure(null)}>
          {failure}
        </Alert>
      )}

      <SpecterCardsBanner status={engrave.status} book={book} busy={engrave.busy || planBusy} onWrite={writeCards} onResume={() => void engrave.resume()} />

      <div className="space-y-4">
        <Heading title={L.presets} body={L.presetsBody} />
        <div className="grid gap-4 md:grid-cols-2">{presets.map((s) => card(s, "lg"))}</div>
      </div>

      <div className="space-y-4">
        <Heading title={L.customs} body={L.customsBody(customs.length, book.maxCustom)} />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {customs.map((s) => card(s, "sm"))}
          <NewCustomCard disabled={full || busy} reason={full ? L.custom.full(book.maxCustom) : undefined} onCreate={() => setCreating(true)} />
        </div>
      </div>

      <SpecterSettings
        specter={opened}
        book={book}
        stale={cardsStale}
        synced={synced}
        busy={busy || turning !== null}
        turning={opened !== null && turning === opened.id}
        lock={opened ? lockOf(opened.id) : null}
        onClose={() => setOpenId(null)}
        onToggle={(on) => opened && void toggle(opened, on)}
        onPatch={(patch) => apply(() => api.spectersUpdate(opened?.id ?? "", patch))}
        onDelete={() => {
          setDeleting(opened);
          setOpenId(null);
        }}
        onNavigate={onNavigate}
      />

      <SpecterCreateDialog
        open={creating}
        maxName={book.maxNameChars}
        onClose={() => setCreating(false)}
        onCreate={(name, description, fields, mode) => {
          setPlanError(null);
          setDraft({ name, description, fields, mode });
          setPlan(planCards(book, engrave.status, { id: "new", kind: "custom", name, fields }));
        }}
      />

      <CardsConfirm
        plan={plan}
        busy={planBusy || engrave.busy}
        error={planError}
        onClose={() => {
          setPlan(null);
          setDraft(null);
          setPlanError(null);
        }}
        onConfirm={() => void confirmCards()}
      />

      <SpecterDelete
        specter={deleting}
        busy={busy}
        onClose={() => setDeleting(null)}
        onConfirm={() => {
          const target = deleting;
          if (!target) return;
          void run(async () => {
            await apply(() => api.spectersDelete(target.id));
            setDeleting(null);
            setNotice(L.custom.deleted(specterName(target)));
          });
        }}
      />

      <SetupWizard
        purpose="specter"
        open={wizard !== null}
        state={state}
        cards={{ status: engrave.status, onWrite: writeCards }}
        specter={wizard ?? undefined}
        onClose={() => setWizard(null)}
        onBuy={onBuy}
        onNavigate={onNavigate}
        onDone={() => {
          const name = wizard?.name ?? "";
          setWizard(null);
          setNotice(L.readiness.turnedOn(name));
          void refresh();
        }}
      />

      {(() => {
        const target = rated ? book.specters.find((s) => s.id === rated) : null;
        if (!target) return null;
        const detail = standing === undefined ? emptyDetail : standing === null ? null : (standing.specters.find((s) => s.id === target.id)?.detail ?? emptyDetail);
        return <StandingDialog open onClose={() => setRated(null)} title={t.collective.standing.prestigeTitle(specterName(target))} body={t.collective.standing.prestigeBody} detail={detail} />;
      })()}
    </div>
  );
}
