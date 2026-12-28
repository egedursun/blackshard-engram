import { Code2, FileText, LayoutTemplate, Presentation, Shapes, Sheet, type LucideIcon } from "lucide-react";

import { t } from "../blackshard/i18n";
import type { ArtifactKind } from "../blackshard/api";
import { cn } from "../../utils";

const ICONS: Record<ArtifactKind, LucideIcon> = { document: FileText, code: Code2, html: LayoutTemplate, svg: Shapes, slides: Presentation, sheet: Sheet };

export function kindLabel(kind: ArtifactKind, language?: string | null): string {
  const label = (t.chat.artifacts.kinds as Record<string, string>)[kind] ?? kind;
  return kind === "code" && language ? `${label} · ${language}` : label;
}

export function KindIcon({ kind, className }: { kind: ArtifactKind; className?: string }) {
  const Icon = ICONS[kind] ?? FileText;
  return (
    <span className={cn("grid shrink-0 place-items-center rounded-lg bg-gradient-to-br from-brand-violet/25 to-brand-cyan/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/25", className)}>
      <Icon className="size-[55%]" />
    </span>
  );
}
