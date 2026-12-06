import { useState } from "react";
import { Wand2 } from "lucide-react";

import { t } from "@/i18n";
import { ConsentCheck } from "@/components/clone/consent-check";
import { Button } from "@/components/ui/button";

export function CreateRow({ disabled, onCreate }: { disabled: boolean; onCreate: () => void }) {
  const [consent, setConsent] = useState(false);
  return (
    <div className="flex flex-col gap-4 rounded-xl bg-background/40 p-4 ring-1 ring-inset ring-border/70 md:flex-row md:items-center md:justify-between">
      <ConsentCheck checked={consent} onChange={setConsent}>
        {t.face.section.consent}
      </ConsentCheck>
      <Button onClick={onCreate} disabled={!consent || disabled} className="shrink-0">
        <Wand2 /> {t.face.section.create}
      </Button>
    </div>
  );
}
