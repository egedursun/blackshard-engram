import { useEffect, useRef, useState } from "react";

export type CopySource = string | (() => Promise<string>);

export function useCopy(): [boolean, (source: CopySource) => void, boolean, boolean] {
  const [result, setResult] = useState<"busy" | "copied" | "failed" | null>(null);
  const timer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );
  const show = (next: "copied" | "failed") => {
    setResult(next);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setResult(null), 1400);
  };
  const copy = (source: CopySource) => {
    if (typeof source !== "string") setResult("busy");
    void Promise.resolve()
      .then(() => (typeof source === "string" ? source : source()))
      .then((text) => navigator.clipboard.writeText(text))
      .then(
        () => show("copied"),
        () => show("failed"),
      );
  };
  return [result === "copied", copy, result === "failed", result === "busy"];
}
