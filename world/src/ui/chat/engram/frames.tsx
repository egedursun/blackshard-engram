import { isFailed } from "../tool-describe";
import { InspectFrame } from "./inspect-frame";
import { SearchFrame, type FrameStep } from "./search-frame";

import { FRAME_TOOLS } from "./frame-tools";

export { FRAME_TOOLS };

export function EngramFrames({ steps }: { steps: (FrameStep & { id: number })[] }) {
  const shown = steps.filter((s) => FRAME_TOOLS.includes(s.name) && !isFailed(s.status));
  if (!shown.length) return null;
  return (
    <div data-engram-frames className="flex flex-col gap-2">
      {shown.map((s) => (s.name === "engram_search" ? <SearchFrame key={s.id} step={s} /> : <InspectFrame key={s.id} step={s} />))}
    </div>
  );
}
