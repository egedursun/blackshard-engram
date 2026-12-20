import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, RefreshCw, RotateCcw, Trash2, X } from "lucide-react";

import { api, fileUrl, toBackendError, type BodyClone, type BodyStatus } from "@/lib/api";
import { acknowledgeBody, clearBodyError, useCloneJobs } from "@/lib/clone-jobs";
import { formatDateTime, formatDecimal, formatPercent } from "@/lib/format";
import { isPreview } from "@/lib/preview-flag";
import type { BodyInstall } from "@/lib/use-body-install";
import { prefs } from "@/lib/utils";
import { useScrollMemory } from "@/lib/use-scroll-memory";
import { t } from "@/i18n";
import { BodyViewer, type BodyViewerHandle } from "@/components/body/body-viewer";
import { ConfirmDeleteDialog } from "@/components/clone/confirm-delete-dialog";
import { Steps } from "@/components/clone/steps";
import { Page } from "@/components/layout/page";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Section } from "@/components/ui/section";
import { Text } from "@/components/ui/typography";
import { CreatePanel, type Measures } from "./body/create-panel";
import { poseFigure } from "./body/photo-slot";
import { BodyInstallCard } from "./body/install-card";
import { errorText } from "@/lib/use-action";
import { LoadNotice } from "@/components/ui/load-error";

interface Props {
  profileId: string;
  status: BodyStatus | null;
  install: BodyInstall;
  clone: BodyClone | null;
  onCloneChange: (clone: BodyClone | null) => void;
}

const EMPTY = Array<string | null>(8).fill(null);

function loadMeasures(key: string, clone: BodyClone | null): Measures {
  try {
    const raw = prefs.get(key);
    if (raw) {
      const parsed = JSON.parse(raw) as Measures;
      if (typeof parsed.height === "string" && typeof parsed.weight === "string") return parsed;
    }
  } catch {
    return { height: "", weight: "" };
  }
  return { height: clone ? String(clone.heightCm) : "", weight: clone?.weightKg ? String(clone.weightKg) : "" };
}

function photoUrl(path: string | null, version: number): string | null {
  if (!path) return null;
  if (isPreview) return path;
  return `${fileUrl(path)}?v=${version}`;
}

export function BodyPage({ profileId, status, install, clone, onCloneChange }: Props) {
  const scrollRef = useScrollMemory<HTMLDivElement>(`blackshard.scroll.${profileId}.body`);
  const viewer = useRef<BodyViewerHandle>(null);
  const measuresKey = `blackshard.body.measures.${profileId}`;
  const [measures, setMeasures] = useState<Measures>(() => loadMeasures(measuresKey, clone));
  const [paths, setPaths] = useState<(string | null)[]>(EMPTY);
  const [version, setVersion] = useState(() => Date.now());
  const [saving, setSaving] = useState<Set<number>>(() => new Set());
  const [editing, setEditing] = useState(clone === null);
  const [seenClone, setSeenClone] = useState(clone !== null);
  if (!seenClone && clone !== null) {
    setSeenClone(true);
    setEditing(false);
  }
  const [error, setError] = useState<string | null>(null);
  const [photosState, setPhotosState] = useState<"loading" | "error" | "ready">("loading");
  const [photosError, setPhotosError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const jobs = useCloneJobs();
  const creating = jobs.body !== null;
  const ready = status?.ready === true;
  const filled = paths.filter(Boolean).length;
  const showClone = clone !== null && !editing && !creating && !jobs.bodyError;

  const refreshPhotos = useCallback(() => {
    api
      .bodyPhotos()
      .then((next) => {
        setPaths(next.length === 8 ? next : EMPTY);
        setVersion(Date.now());
        setPhotosState("ready");
        setPhotosError(null);
      })
      .catch((err) => {
        setPhotosError(toBackendError(err).message);
        setPhotosState((now) => (now === "ready" ? now : "error"));
      });
  }, []);

  useEffect(refreshPhotos, [refreshPhotos]);

  const retryPhotos = () => {
    setPhotosState("loading");
    refreshPhotos();
  };

  useEffect(() => {
    prefs.set(measuresKey, JSON.stringify(measures));
  }, [measures, measuresKey]);

  useEffect(() => {
    if (!clone) return;
    setMeasures((prev) => (prev.height.trim() !== "" ? prev : { height: String(clone.heightCm), weight: clone.weightKg !== null ? String(clone.weightKg) : prev.weight }));
  }, [clone]);

  useEffect(() => {
    if (clone === null) setEditing(true);
  }, [clone]);

  useEffect(() => {
    if (jobs.finishedBodyAt === null) return;
    setEditing(false);
    acknowledgeBody();
  }, [jobs.finishedBodyAt]);

  async function savePhoto(slot: number, file: File) {
    setError(null);
    setSaving((prev) => new Set(prev).add(slot));
    try {
      const path = await api.saveBodyPhoto(slot, new Uint8Array(await file.arrayBuffer()));
      setPaths((prev) => prev.map((p, i) => (i === slot ? (isPreview ? URL.createObjectURL(file) : path) : p)));
      setVersion(Date.now());
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setSaving((prev) => {
        const next = new Set(prev);
        next.delete(slot);
        return next;
      });
    }
  }

  async function removePhoto(slot: number) {
    setError(null);
    try {
      await api.deleteBodyPhoto(slot);
      setPaths((prev) => prev.map((p, i) => (i === slot ? null : p)));
    } catch (err) {
      setError(toBackendError(err).message);
    }
  }

  async function removeClone() {
    setConfirmDelete(false);
    setError(null);
    setDeleting(true);
    try {
      await api.deleteBodyClone();
      onCloneChange(null);
      setPaths(EMPTY);
      setMeasures({ height: "", weight: "" });
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setDeleting(false);
    }
  }

  const urls = paths.map((p) => photoUrl(p, version));
  const modelUrl = clone && !isPreview ? `${fileUrl(clone.modelPath)}?v=${clone.createdAt}` : "";

  return (
    <>
      <Page scrollRef={scrollRef} title={t.body.title} description={t.body.description}>
        <Steps
          label={t.body.steps.label}
          items={[
            { label: t.body.steps.install, done: ready },
            { label: t.body.steps.photos, done: filled === 8 || clone !== null },
            { label: t.body.steps.create, done: clone !== null },
          ]}
        />

        {status && !ready && <BodyInstallCard status={status} install={install} />}
        {error && (
          <Alert tone="destructive" onDismiss={() => setError(null)}>
            <span className="whitespace-pre-line">{error}</span>
          </Alert>
        )}

        <Section
          title={t.body.section.title}
          description={t.body.section.description}
          actions={
            showClone ? (
              <>
                <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(true)} className="hover:text-destructive" disabled={deleting}>
                  <Trash2 /> {t.common.delete}
                </Button>
                <Button variant="outline" size="sm" onClick={() => setEditing(true)} disabled={deleting}>
                  <RefreshCw /> {t.body.section.recreate}
                </Button>
              </>
            ) : clone && !creating ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setError(null);
                  clearBodyError();
                  setEditing(false);
                  void api.getBodyClone().then(onCloneChange).catch((err) => setError(errorText(err)));
                }}
              >
                <X /> {t.body.section.cancel}
              </Button>
            ) : undefined
          }
        >
          {showClone ? (
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
              <div className="space-y-2">
                {isPreview ? (
                  <div className="grid aspect-[4/5] max-h-[640px] w-full place-items-center rounded-2xl bg-[radial-gradient(ellipse_at_50%_38%,rgba(139,108,255,0.16),transparent_62%)] ring-1 ring-inset ring-border/70">
                    <img src={poseFigure(0)} alt="" className="h-[88%] w-auto" />
                  </div>
                ) : (
                  <BodyViewer ref={viewer} url={modelUrl} className="aspect-[4/5] max-h-[640px] w-full" />
                )}
                <div className="flex justify-end">
                  <Button variant="ghost" size="sm" onClick={() => viewer.current?.reset()}>
                    <RotateCcw /> {t.body.section.resetView}
                  </Button>
                </div>
              </div>
              <div className="min-w-0 space-y-5">
                {clone.photosChanged && (
                  <p className="flex items-start gap-2 rounded-lg bg-warning/[0.08] px-3 py-2.5 text-[12.5px] leading-5 text-warning ring-1 ring-inset ring-warning/30">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {t.body.section.photosChanged}
                  </p>
                )}
                <dl className="grid grid-cols-2 gap-2">
                  <div className="rounded-lg bg-background/40 px-3 py-2.5 ring-1 ring-inset ring-border/60">
                    <dt className="text-[11.5px] text-muted-foreground">{t.body.measures.height}</dt>
                    <dd className="text-[17px] leading-6 font-semibold text-foreground tabular-nums">
                      {formatDecimal(clone.heightCm)} <span className="text-[12px] font-normal text-muted-foreground">{t.body.measures.cm}</span>
                    </dd>
                  </div>
                  <div className="rounded-lg bg-background/40 px-3 py-2.5 ring-1 ring-inset ring-border/60">
                    <dt className="text-[11.5px] text-muted-foreground">{t.body.measures.weight}</dt>
                    <dd className="text-[17px] leading-6 font-semibold text-foreground tabular-nums">
                      {clone.weightKg !== null ? (
                        <>
                          {formatDecimal(clone.weightKg)} <span className="text-[12px] font-normal text-muted-foreground">{t.body.measures.kg}</span>
                        </>
                      ) : (
                        <span className="text-muted-foreground/60">—</span>
                      )}
                    </dd>
                  </div>
                </dl>
                <div className="space-y-2">
                  <Text variant="label">{t.body.section.usedPhotos}</Text>
                  {photosState === "error" ? (
                    <LoadNotice title={t.body.photos.loadFailed} detail={photosError} onRetry={retryPhotos} />
                  ) : (
                  <div className="grid grid-cols-4 gap-1.5">
                    {urls.map((url, slot) => (
                      <div key={slot} className="relative aspect-[3/4] overflow-hidden rounded-md bg-black/40 ring-1 ring-inset ring-border/60" title={t.body.directions[slot]}>
                        {url ? <img src={url} alt={t.body.photos.alt(t.body.directions[slot])} className="size-full object-cover" /> : <img src={poseFigure(slot)} alt="" className="size-full object-contain opacity-50" />}
                      </div>
                    ))}
                  </div>
                  )}
                </div>
                <Text variant="caption" className="tabular-nums">
                  {[formatDateTime(clone.createdAt), t.body.section.createdIn(Math.round(clone.generationMs / 1000)), t.body.section.coverage(formatPercent(Math.round(clone.coverage * 100)))].join(" · ")}
                </Text>
                <Text variant="small">{t.body.section.viewHint}</Text>
              </div>
            </div>
          ) : (
            <CreatePanel photosState={photosState} photosError={photosError} onRetryPhotos={retryPhotos} ready={ready} photos={urls} saving={saving} measures={measures} onMeasures={setMeasures} onPhoto={(slot, file) => void savePhoto(slot, file)} onRemovePhoto={(slot) => void removePhoto(slot)} />
          )}
        </Section>
      </Page>

      <ConfirmDeleteDialog
        open={confirmDelete}
        title={t.body.confirm.title}
        body={t.body.confirm.body}
        cancelLabel={t.body.confirm.cancel}
        confirmLabel={t.body.confirm.delete}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => void removeClone()}
      />
    </>
  );
}
