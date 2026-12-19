import { useEffect, useRef, useState } from "react";

export function useCopy(): [boolean, (text: string) => void, boolean] {
  const [result, setResult] = useState<"copied" | "failed" | null>(null);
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
  const copy = (text: string) => {
    void Promise.resolve()
      .then(() => navigator.clipboard.writeText(text))
      .then(
        () => show("copied"),
        () => show("failed"),
      );
  };
  return [result === "copied", copy, result === "failed"];
}
