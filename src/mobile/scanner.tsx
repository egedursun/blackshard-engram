import { useEffect, useRef, useState } from "react";
import { CameraOff, Flashlight, FlashlightOff, X } from "lucide-react";

import { t } from "@/i18n";
import { Button } from "@/components/ui/button";

import { bestDecode, CAMERA, CROP_EDGE, fit, FULL_EDGE, FULL_EVERY, scanRegion, type Decode, type Region } from "./qr-decode";

type Capabilities = MediaTrackCapabilities & { torch?: boolean; focusMode?: string[] };
type Advanced = MediaTrackConstraintSet & { torch?: boolean; focusMode?: string };

export function Scanner({ onCode, onCancel, message }: { onCode: (text: string) => void; onCancel: () => void; message: string | null }) {
  const P = t.mobile.phone;
  const video = useRef<HTMLVideoElement | null>(null);
  const frame = useRef<HTMLDivElement | null>(null);
  const track = useRef<MediaStreamTrack | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [torch, setTorch] = useState<boolean | null>(null);
  const done = useRef(onCode);
  done.current = onCode;

  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let alive = true;
    let turn = 0;
    let decode: Decode | null = null;
    void bestDecode().then((found) => {
      decode = found;
    });
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { willReadFrequently: true });
    const read = async () => {
      const element = video.current;
      if (!element || !context || !decode || element.readyState < element.HAVE_ENOUGH_DATA || element.videoWidth === 0) return;
      const source = { width: element.videoWidth, height: element.videoHeight };
      const full = turn++ % FULL_EVERY === FULL_EVERY - 1;
      const box = frame.current?.getBoundingClientRect().width || Math.min(window.innerWidth, window.innerHeight);
      const region: Region = full ? { x: 0, y: 0, ...source } : scanRegion(source, { width: element.clientWidth || window.innerWidth, height: element.clientHeight || window.innerHeight }, box);
      const size = fit(region, full ? FULL_EDGE : CROP_EDGE);
      canvas.width = size.width;
      canvas.height = size.height;
      context.drawImage(element, region.x, region.y, region.width, region.height, 0, 0, size.width, size.height);
      const text = await decode(context.getImageData(0, 0, size.width, size.height)).catch(() => null);
      if (text && alive) done.current(text);
    };
    const tick = () => {
      if (!alive) return;
      void read().finally(() => {
        if (alive) raf = requestAnimationFrame(tick);
      });
    };
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setProblem(P.cameraMissing);
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: CAMERA, audio: false });
        if (!alive) return;
        const element = video.current;
        if (!element) return;
        const camera = stream.getVideoTracks?.()[0] ?? null;
        track.current = camera;
        const can = (camera?.getCapabilities?.() ?? {}) as Capabilities;
        if (can.focusMode?.includes("continuous")) await camera?.applyConstraints({ advanced: [{ focusMode: "continuous" } as Advanced] }).catch(() => undefined);
        if (can.torch) setTorch(false);
        element.srcObject = stream;
        await element.play().catch(() => undefined);
        raf = requestAnimationFrame(tick);
      } catch (err) {
        const name = err instanceof DOMException ? err.name : "";
        setProblem(name === "NotFoundError" || name === "OverconstrainedError" ? P.cameraMissing : P.cameraDenied);
      }
    })();
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      track.current = null;
      stream?.getTracks().forEach((each) => each.stop());
    };
  }, [P.cameraDenied, P.cameraMissing]);

  const light = async () => {
    const next = !torch;
    await track.current?.applyConstraints({ advanced: [{ torch: next } as Advanced] }).then(() => setTorch(next)).catch(() => setTorch(null));
  };

  if (problem) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-background px-8 text-center">
        <span className="grid size-[76px] place-items-center rounded-[26px] bg-gradient-to-br from-brand-violet/25 via-brand-violet/10 to-brand-cyan/15 ring-1 ring-inset ring-brand-violet/35">
          <CameraOff className="size-7 text-brand-lavender" aria-hidden="true" />
        </span>
        <h1 className="mt-7 text-[22px] leading-tight font-semibold tracking-[-0.02em] text-foreground">{P.scannerTitle}</h1>
        <p role="alert" className="mt-3 max-w-[20rem] text-[14.5px] leading-6 text-muted-foreground">{problem}</p>
        <Button size="lg" variant="outline" className="mt-8 h-12 w-full max-w-[22rem] rounded-xl text-[15px]" onClick={onCancel}>
          {P.cancel}
        </Button>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black">
      <video ref={video} playsInline muted className="absolute inset-0 size-full object-cover" />
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid place-items-center">
        <div ref={frame} className="size-[min(80vw,340px)] rounded-[28px] shadow-[0_0_0_200vmax_rgba(0,0,0,.55)] ring-2 ring-white/85" />
      </div>
      <div className="relative flex items-center justify-between px-5 pt-[max(var(--safe-head),1.25rem)]">
        <p className="text-[15px] font-semibold text-white">{P.scannerTitle}</p>
        <div className="flex items-center gap-1">
          {torch !== null && (
            <Button variant="ghost" size="icon" aria-label={torch ? P.torchOff : P.torchOn} aria-pressed={torch} onClick={() => void light()} className="text-white hover:bg-white/10 hover:text-white">
              {torch ? <FlashlightOff /> : <Flashlight />}
            </Button>
          )}
          <Button variant="ghost" size="icon" aria-label={P.cancel} onClick={onCancel} className="text-white hover:bg-white/10 hover:text-white">
            <X />
          </Button>
        </div>
      </div>
      <div className="relative mt-auto px-6 pb-[max(var(--safe-bottom),1.5rem)] text-center">
        <p role="status" className="text-[14px] leading-6 text-white/85">{message ?? P.scannerHint}</p>
      </div>
    </div>
  );
}
