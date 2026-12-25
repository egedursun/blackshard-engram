import { Loader2, Pause, Volume2 } from "lucide-react";

import { t } from "@/i18n";
import { IconButton } from "./controls";
import type { SpeechPhase } from "./use-speech";

export function ListenButton({ speech, onClick }: { speech: SpeechPhase | null; onClick: () => void }) {
  const P = t.chat.page;
  const speaking = speech !== null;
  return (
    <IconButton label={speaking ? (speech === "play" ? P.stopSpeech : P.preparing) : P.listen} onClick={onClick} active={speaking}>
      {speech === "play" ? <Pause className="size-3.5" /> : speaking ? <Loader2 className="size-3.5 animate-spin" /> : <Volume2 className="size-3.5" />}
    </IconButton>
  );
}
