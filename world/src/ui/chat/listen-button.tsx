import { Loader2, Pause, Volume2 } from "lucide-react";

import { useUi } from "../i18n";
import { IconButton } from "./controls";

export type SpeechPhase = "voice" | "play";

export function ListenButton({ speech, onClick }: { speech: SpeechPhase | null; onClick: () => void }) {
  const P = useUi().voice;
  const speaking = speech !== null;
  return (
    <IconButton label={speaking ? (speech === "play" ? P.stopSpeech : P.preparing) : P.listen} onClick={onClick} active={speaking}>
      {speech === "play" ? <Pause className="size-3.5" /> : speaking ? <Loader2 className="size-3.5 animate-spin" /> : <Volume2 className="size-3.5" />}
    </IconButton>
  );
}
