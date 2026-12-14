import { useState } from "react";
import { FileText, ShieldCheck } from "lucide-react";

import { t } from "@/i18n";
import { LegalReader, type LegalKind } from "./legal-reader";

export function LegalLinks() {
  const [reading, setReading] = useState<LegalKind | null>(null);
  const item = (kind: LegalKind, label: string, Icon: typeof FileText) => (
    <button type="button" onClick={() => setReading(kind)} className="flex cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 text-[12.5px] text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
      <Icon className="size-3.5" /> {label}
    </button>
  );
  return (
    <nav aria-label={t.legal.reader.terms} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border/60 pt-5">
      {item("terms", t.legal.reader.terms, FileText)}
      {item("privacy", t.legal.reader.privacy, ShieldCheck)}
      <LegalReader open={reading !== null} kind={reading ?? "terms"} onKindChange={setReading} onClose={() => setReading(null)} />
    </nav>
  );
}
