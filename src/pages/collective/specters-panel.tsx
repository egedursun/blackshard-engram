import { useState } from "react";
import { Loader2, PauseCircle, Plus, Radio } from "lucide-react";

import { api, type Specter, type SpecterReadiness } from "@/lib/api";
import { t } from "@/i18n";
import { errorText } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import type { PageKey } from "@/shell/app-shell";
import { Toggle } from "@/components/chat/toggle";
import { Alert } from "@/components/ui/alert";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { SetupWizard } from "./setup-wizard";
import { SpecterCreateDialog } from "./specter-create-dialog";
import { SpecterRow } from "./specter-row";
import type { CollectiveState } from "./use-collective";
import { specterName, type SpectersState } from "./use-specters";

function ready(state: CollectiveState, r: SpecterReadiness): boolean {
  const funded = Boolean(state.status?.creditKey) && (state.credits?.balance.availableMicro ?? 0) > 0;
  return funded && r.started && r.tagging && r.connection === null && r.card;
}

function Heading({ title, body, action }: { title: string; body: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h3 className="text-[14px] font-semibold text-foreground">{title}</h3>
        <p className="mt-0.5 text-[12.5px] leading-5 text-muted-foreground">{body}</p>
      </div>
      {action}
    </div>
  );
}

export function SpectersPanel({ state, specters, onBuy, onNavigate }: { state: CollectiveState; specters: SpectersState; onBuy: () => void; onNavigate: (page: PageKey) => void }) {
  const L = t.collective.specters;
  const { book, error, apply, refresh } = specters;
  const [busy, setBusy] = useState(false);
  const [turning, setTurning] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<Specter | null>(null);
  const [wizard, setWizard] = useState<{ id: string; name: string } | null>(null);

  if (!book) {
    return error ? (
      <Alert tone="destructive">{error}</Alert>
    ) : (
      <p className="flex items-center gap-2 py-10 text-[12.5px] text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> {t.common.loading}
      </p>
    );
  }

  const synced = Boolean(state.status?.started);
  const presets = book.specters.filter((s) => s.kind !== "custom");
  const customs = book.specters.filter((s) => s.kind === "custom");
  const full = customs.length >= book.maxCustom;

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

  const row = (specter: Specter) => (
    <SpecterRow
      key={specter.id}
      specter={specter}
      book={book}
      synced={synced}
      busy={busy || turning !== null}
      turning={turning === specter.id}
      onToggle={(on) => void toggle(specter, on)}
      onPatch={(patch) => apply(() => api.spectersUpdate(specter.id, patch))}
      onDelete={specter.kind === "custom" ? () => setDeleting(specter) : undefined}
    />
  );

  return (
    <div className="space-y-7">
      <section id="specters-pause" className={cn("flex items-start gap-4 rounded-2xl px-5 py-4 ring-1 ring-inset transition-colors", book.paused ? "bg-warning/[0.06] ring-warning/30" : "bg-card/40 ring-border/70")}>
        <span className={cn("grid size-11 shrink-0 place-items-center rounded-xl ring-1 ring-inset", book.paused ? "bg-warning/12 text-warning ring-warning/30" : "bg-success/12 text-success ring-success/30")}>
          {book.paused ? <PauseCircle className="size-5" /> : <Radio className="size-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[15px] font-semibold text-foreground">{L.pause.label}</h3>
          <p className="mt-0.5 text-[12.5px] leading-5 text-muted-foreground">{book.paused ? L.pause.on : L.pause.off}</p>
        </div>
        <Toggle hideLabel checked={book.paused} disabled={busy} label={L.pause.label} onChange={(paused) => void run(() => apply(() => api.spectersSetPaused(paused)))} className="pt-2.5" />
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

      <div className="space-y-3">
        <Heading title={L.presets} body={L.presetsBody} />
        <ul className="space-y-2.5">{presets.map(row)}</ul>
      </div>

      <div className="space-y-3">
        <Heading
          title={L.customs}
          body={L.customsBody(customs.length, book.maxCustom)}
          action={
            <Button variant="outline" disabled={full || busy} onClick={() => setCreating(true)} title={full ? L.custom.full(book.maxCustom) : undefined}>
              <Plus /> {L.custom.create}
            </Button>
          }
        />
        {full && <p className="text-[12px] leading-5 text-muted-foreground">{L.custom.full(book.maxCustom)}</p>}
        {customs.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border/80 px-5 py-6 text-center">
            <p className="mx-auto max-w-lg text-[12.5px] leading-5 text-muted-foreground">{L.custom.empty}</p>
          </div>
        ) : (
          <ul className="space-y-2.5">{customs.map(row)}</ul>
        )}
      </div>

      <SpecterCreateDialog
        open={creating}
        maxName={book.maxNameChars}
        onClose={() => setCreating(false)}
        onCreate={async (name, fields, mode) => {
          await apply(() => api.spectersCreate(name, fields, mode));
          setNotice(L.custom.created(name));
        }}
      />

      <AlertDialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{L.custom.deleteTitle(deleting ? specterName(deleting) : "")}</AlertDialogTitle>
            <AlertDialogDescription>{L.custom.deleteBody}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => {
                const target = deleting;
                setDeleting(null);
                if (target)
                  void run(async () => {
                    await apply(() => api.spectersDelete(target.id));
                    setNotice(L.custom.deleted(specterName(target)));
                  });
              }}
            >
              {L.custom.delete}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <SetupWizard
        purpose="specter"
        open={wizard !== null}
        state={state}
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
    </div>
  );
}
