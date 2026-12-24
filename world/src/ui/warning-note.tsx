import type { ReactNode } from "react";
import { TriangleAlert } from "lucide-react";

import type { DataAttributes } from "./confirm-action";

export function WarningNote({ children, ...data }: { children: ReactNode } & DataAttributes) {
  return (
    <p {...data} className="flex items-start gap-2 rounded-lg bg-warning/[0.07] px-3 py-2 text-[12.5px] leading-5 text-warning ring-1 ring-inset ring-warning/25" role="status">
      <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
    </p>
  );
}
