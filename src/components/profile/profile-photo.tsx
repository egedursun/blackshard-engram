import { useEffect, useState } from "react";
import Cropper from "react-easy-crop";
import { ArrowLeft, Crop, ImagePlus, Loader2, Maximize2, RefreshCw, Trash2, ZoomIn, ZoomOut } from "lucide-react";

import { api, toBackendError, type PhotoCrop, type ProfilePhoto } from "@/lib/api";
import { defaultCrop, profilePhotoUrl, storeProfilePhoto, useProfilePhoto } from "@/lib/profile-photo";
import { t } from "@/i18n";
import { ConfirmDeleteDialog } from "@/components/clone/confirm-delete-dialog";
import { PhotoGuide } from "@/components/face-photo-checks";
import { FacePhotoCapture, type CapturedPhoto } from "@/components/face-photo-capture";
import { CroppedPhoto } from "@/components/profile-avatar";
import { ProfilePhotoViewer, useTalkSample } from "@/components/profile/profile-photo-viewer";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Text } from "@/components/ui/typography";

type Mode = "add" | "change" | "crop";

const MAX_ZOOM = 4;

function ProfileGuide() {
  const g = t.account.photo.dialog.guide;
  return (
    <PhotoGuide
      items={[
        { ok: true, text: g.frontal },
        { ok: true, text: g.background },
        { ok: true, text: g.light },
        { ok: true, text: g.expression },
        { ok: false, text: g.cover },
        { ok: false, text: g.filter },
        { ok: false, text: g.others },
      ]}
    />
  );
}

function CropStep({ src, initial, disabled, onChange }: { src: string; initial: PhotoCrop; disabled: boolean; onChange: (crop: PhotoCrop) => void }) {
  const copy = t.account.photo.dialog;
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [area, setArea] = useState(initial);
  const [ready, setReady] = useState(false);
  const step = (delta: number) => setZoom((z) => Math.min(MAX_ZOOM, Math.max(1, Math.round((z + delta) * 10) / 10)));

  return (
    <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_auto]">
      <div className="min-w-0 space-y-4">
        <div className="relative h-[min(52vh,380px)] overflow-hidden rounded-2xl bg-black/50 ring-1 ring-inset ring-border/70">
          {!ready && (
            <div className="absolute inset-0 grid place-items-center">
              <span className="flex items-center gap-2 text-[13px] text-muted-foreground">
                <Loader2 className="size-4 animate-spin text-brand-cyan" /> {copy.loading}
              </span>
            </div>
          )}
          <Cropper
            image={src}
            crop={position}
            zoom={zoom}
            aspect={1}
            minZoom={1}
            maxZoom={MAX_ZOOM}
            zoomSpeed={0.4}
            showGrid={false}
            objectFit="contain"
            initialCroppedAreaPercentages={{ x: initial.x * 100, y: initial.y * 100, width: initial.width * 100, height: initial.height * 100 }}
            onMediaLoaded={() => setReady(true)}
            onCropChange={disabled ? () => undefined : setPosition}
            onZoomChange={disabled ? undefined : setZoom}
            onCropComplete={(percent) => {
              const next = { x: percent.x / 100, y: percent.y / 100, width: percent.width / 100, height: percent.height / 100 };
              setArea(next);
              onChange(next);
            }}
            style={{ cropAreaStyle: { borderRadius: "24%", border: "2px solid rgb(255 255 255 / 0.9)", boxShadow: "0 0 0 2400px rgb(7 6 15 / 0.62)" } }}
          />
        </div>
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon-sm" onClick={() => step(-0.25)} disabled={disabled || zoom <= 1} aria-label={copy.zoomOut}>
            <ZoomOut />
          </Button>
          <input
            type="range"
            min={1}
            max={MAX_ZOOM}
            step={0.01}
            value={zoom}
            disabled={disabled}
            aria-label={copy.zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            className="h-1.5 min-w-0 flex-1 cursor-pointer accent-brand-violet disabled:cursor-default"
          />
          <Button variant="ghost" size="icon-sm" onClick={() => step(0.25)} disabled={disabled || zoom >= MAX_ZOOM} aria-label={copy.zoomIn}>
            <ZoomIn />
          </Button>
        </div>
      </div>
      <div className="flex flex-row items-end gap-4 md:flex-col md:items-start">
        <Text variant="label" className="max-md:hidden">
          {copy.preview}
        </Text>
        <CroppedPhoto src={src} crop={area} className="size-20 rounded-2xl" />
        <CroppedPhoto src={src} crop={area} className="size-11" />
        <CroppedPhoto src={src} crop={area} className="size-7 rounded-lg" />
      </div>
    </div>
  );
}

function ProfilePhotoDialog({ mode, profileId, photo, onClose }: { mode: Mode; profileId: string; photo: ProfilePhoto | null; onClose: () => void }) {
  const copy = t.account.photo.dialog;
  const [step, setStep] = useState<"pick" | "crop">(mode === "crop" ? "crop" : "pick");
  const [captured, setCaptured] = useState<CapturedPhoto | null>(null);
  const [crop, setCrop] = useState<PhotoCrop | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => {
    if (captured) URL.revokeObjectURL(captured.url);
  }, [captured]);

  const source = mode === "crop" ? (photo ? { src: profilePhotoUrl(photo), initial: photo.crop } : null) : captured ? { src: captured.url, initial: defaultCrop(captured.width, captured.height) } : null;
  const title = mode === "crop" ? copy.cropTitle : mode === "change" ? copy.changeTitle : copy.addTitle;

  async function save() {
    if (!crop || saving) return;
    setSaving(true);
    setError(null);
    try {
      const saved =
        mode === "crop"
          ? await api.setProfilePhotoCrop(crop)
          : captured
            ? await api.saveProfilePhoto({
                bytes: new Uint8Array(await captured.blob.arrayBuffer()),
                url: captured.url,
                crop,
                quality: captured.quality,
                source: captured.source === "camera" ? "camera" : "upload",
              })
            : null;
      if (saved) storeProfilePhoto(profileId, saved);
      onClose();
    } catch (err) {
      setError(toBackendError(err).message);
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent hideClose={saving} onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{step === "pick" ? copy.pickDescription : copy.cropDescription}</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-5">
          {step === "pick" ? (
            <>
              <div className="space-y-3 rounded-2xl bg-brand-violet/[0.05] p-5 ring-1 ring-inset ring-brand-violet/25">
                <Text variant="label">{copy.guideTitle}</Text>
                <ProfileGuide />
              </div>
              <FacePhotoCapture photo={captured} onPhoto={setCaptured} reviewBody={copy.reviewBody} />
            </>
          ) : (
            source && <CropStep key={source.src} src={source.src} initial={source.initial} disabled={saving} onChange={setCrop} />
          )}
          {error && (
            <Alert tone="destructive" onDismiss={() => setError(null)}>
              <span className="whitespace-pre-line">{error}</span>
            </Alert>
          )}
        </DialogBody>
        <DialogFooter>
          <div>
            {step === "crop" && mode !== "crop" && (
              <Button
                variant="ghost"
                onClick={() => {
                  setError(null);
                  setCrop(null);
                  setStep("pick");
                }}
                disabled={saving}
              >
                <ArrowLeft /> {copy.back}
              </Button>
            )}
          </div>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose} disabled={saving}>
              {t.common.cancel}
            </Button>
            {step === "pick" ? (
              <Button onClick={() => setStep("crop")} disabled={!captured}>
                {copy.next}
              </Button>
            ) : (
              <Button onClick={() => void save()} disabled={!crop || saving}>
                {saving && <Loader2 className="animate-spin" />} {copy.save}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ProfilePhotoRow({ profileId, faceReady, onOpenFace }: { profileId: string; faceReady: boolean | null; onOpenFace?: () => void }) {
  const copy = t.account.photo;
  const { photo, loaded } = useProfilePhoto(profileId);
  const [dialog, setDialog] = useState<Mode | null>(null);
  const [viewing, setViewing] = useState(false);
  const talk = useTalkSample(photo, viewing);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setConfirmRemove(false);
    setRemoving(true);
    setError(null);
    try {
      await api.deleteProfilePhoto();
      storeProfilePhoto(profileId, null);
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setRemoving(false);
    }
  }

  return (
    <div className="space-y-3 border-b border-border/50 py-4">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 items-center gap-3.5">
          {photo ? (
            <button
              type="button"
              onClick={() => setViewing(true)}
              aria-label={copy.enlarge}
              title={copy.enlarge}
              className="group relative shrink-0 cursor-zoom-in rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <CroppedPhoto src={profilePhotoUrl(photo)} crop={photo.crop} className="size-11 transition-[filter] duration-200 group-hover:brightness-75" />
              <span className="pointer-events-none absolute inset-0 grid place-items-center rounded-xl text-white opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100">
                <Maximize2 className="size-4 drop-shadow" />
              </span>
            </button>
          ) : (
            <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-dashed border-border bg-background/40 text-muted-foreground">
              <ImagePlus className="size-[18px]" />
            </span>
          )}
          <div className="min-w-0 space-y-1">
            <Text variant="label">{copy.label}</Text>
            <Text variant="caption">{photo ? copy.hint : copy.hintEmpty}</Text>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {photo ? (
            <>
              <Button variant="ghost" size="sm" onClick={() => setConfirmRemove(true)} disabled={removing} className="hover:text-destructive">
                {removing ? <Loader2 className="animate-spin" /> : <Trash2 />} {copy.remove}
              </Button>
              <Button variant="outline" size="sm" onClick={() => setDialog("crop")} disabled={removing}>
                <Crop /> {copy.crop}
              </Button>
              <Button variant="outline" size="sm" onClick={() => setDialog("change")} disabled={removing}>
                <RefreshCw /> {copy.change}
              </Button>
            </>
          ) : (
            <Button variant="outline" size="sm" onClick={() => setDialog("add")} disabled={!loaded}>
              <ImagePlus /> {copy.add}
            </Button>
          )}
        </div>
      </div>
      {error && (
        <Alert tone="destructive" onDismiss={() => setError(null)}>
          {error}
        </Alert>
      )}
      {viewing && photo && (
        <ProfilePhotoViewer
          photo={photo}
          faceReady={faceReady}
          talk={talk}
          onClose={() => setViewing(false)}
          onOpenFace={
            onOpenFace &&
            (() => {
              setViewing(false);
              onOpenFace();
            })
          }
        />
      )}
      {dialog && <ProfilePhotoDialog mode={dialog} profileId={profileId} photo={photo} onClose={() => setDialog(null)} />}
      <ConfirmDeleteDialog
        open={confirmRemove}
        title={copy.confirm.title}
        body={copy.confirm.body}
        cancelLabel={copy.confirm.cancel}
        confirmLabel={copy.confirm.confirm}
        onCancel={() => setConfirmRemove(false)}
        onConfirm={() => void remove()}
      />
    </div>
  );
}
