import { useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import { CameraOff, X } from "lucide-react";

import { t } from "@/i18n";
import { Button } from "@/components/ui/button";

export function Scanner({ onCode, onCancel, message }: { onCode: (text: string) => void; onCancel: () => void; message: string | null }) {
  const P = t.mobile.phone;
  const video = useRef<HTMLVideoElement | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const done = useRef(onCode);
  done.current = onCode;

  useEffect(() => {
    let stream: MediaStream | null = null;
    let frame = 0;
    let alive = true;
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { willReadFrequently: true });
    const tick = () => {
      const element = video.current;
      if (!alive || !element || !context) return;
      if (element.readyState >= element.HAVE_ENOUGH_DATA && element.videoWidth > 0) {
        const scale = Math.min(1, 720 / Math.max(element.videoWidth, element.videoHeight));
        canvas.width = Math.round(element.videoWidth * scale);
        canvas.height = Math.round(element.videoHeight * scale);
        context.drawImage(element, 0, 0, canvas.width, canvas.height);
        const image = context.getImageData(0, 0, canvas.width, canvas.height);
        const found = jsQR(image.data, image.width, image.height, { inversionAttempts: "dontInvert" });
        if (found?.data) done.current(found.data);
      }
      frame = requestAnimationFrame(tick);
    };
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setProblem(P.cameraMissing);
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
        if (!alive) return;
        const element = video.current;
        if (!element) return;
        element.srcObject = stream;
        await element.play().catch(() => undefined);
        frame = requestAnimationFrame(tick);
      } catch (err) {
        const name = err instanceof DOMException ? err.name : "";
        setProblem(name === "NotFoundError" || name === "OverconstrainedError" ? P.cameraMissing : P.cameraDenied);
      }
    })();
    return () => {
      alive = false;
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [P.cameraDenied, P.cameraMissing]);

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
        <div className="size-[min(72vw,300px)] rounded-[28px] shadow-[0_0_0_200vmax_rgba(0,0,0,.55)] ring-2 ring-white/85" />
      </div>
      <div className="relative flex items-center justify-between px-5 pt-[max(env(safe-area-inset-top),1.25rem)]">
        <p className="text-[15px] font-semibold text-white">{P.scannerTitle}</p>
        <Button variant="ghost" size="icon" aria-label={P.cancel} onClick={onCancel} className="text-white hover:bg-white/10 hover:text-white">
          <X />
        </Button>
      </div>
      <div className="relative mt-auto px-6 pb-[max(env(safe-area-inset-bottom),1.5rem)] text-center">
        <p role="status" className="text-[14px] leading-6 text-white/85">{message ?? P.scannerHint}</p>
      </div>
    </div>
  );
}
