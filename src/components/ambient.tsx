import { useEffect } from "react";

import { useAwake } from "@/lib/use-awake";

export function Aurora() {
  const awake = useAwake();
  useEffect(() => {
    document.documentElement.dataset.awake = awake ? "true" : "false";
  }, [awake]);
  return (
    <div aria-hidden="true" className="aurora">
      <span className="aurora__blob aurora__blob--violet" />
      <span className="aurora__blob aurora__blob--cyan" />
      <span className="aurora__blob aurora__blob--pink" />
    </div>
  );
}
