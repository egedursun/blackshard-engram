import { useEffect, useState } from "react";

function awakeNow(): boolean {
  return !document.hidden && document.hasFocus();
}

export function useAwake(): boolean {
  const [awake, setAwake] = useState(awakeNow);
  useEffect(() => {
    const update = () => setAwake(awakeNow());
    document.addEventListener("visibilitychange", update);
    window.addEventListener("focus", update);
    window.addEventListener("blur", update);
    return () => {
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("focus", update);
      window.removeEventListener("blur", update);
    };
  }, []);
  return awake;
}
