import { useState } from "react";
import { ChevronDown, FileText, ShieldCheck } from "lucide-react";

import licenseText from "../../../LICENSE?raw";
import noticeText from "../../../NOTICE?raw";
import thirdPartyText from "../../../THIRD_PARTY_NOTICES.md?raw";
import { t } from "@/i18n";
import type { LegalBlock, LegalDoc } from "@/i18n/locales/tr/legal";
import { APP_VERSION } from "@/lib/version";
import { cn } from "@/lib/utils";
import { Markdown } from "@/components/chat/markdown";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Segmented } from "@/components/ui/segmented";

export type LegalKind = "terms" | "privacy";

function Block({ block }: { block: LegalBlock }) {
  if (typeof block === "string") return <p className="text-[13.5px] leading-[1.7] text-foreground/85">{block}</p>;
  return (
    <ul className="space-y-1.5 pl-1">
      {block.map((item) => (
        <li key={item} className="flex gap-2.5 text-[13.5px] leading-[1.65] text-foreground/85">
          <span aria-hidden="true" className="mt-[0.6rem] size-1 shrink-0 rounded-full bg-brand-lavender/70" />
          <span className="min-w-0">{item}</span>
        </li>
      ))}
    </ul>
  );
}

function Licenses() {
  const R = t.legal.reader;
  const [open, setOpen] = useState(false);
  return (
    <section className="space-y-4 border-t border-border/60 pt-6">
      <h3 className="text-[15px] font-semibold text-foreground">{R.licenseTitle}</h3>
      <p className="text-[12.5px] leading-5 text-muted-foreground">{R.licenseNote}</p>
      <div className="space-y-2">
        <h4 className="text-[13px] font-medium text-foreground">{R.notice}</h4>
        <pre className="overflow-x-auto rounded-xl bg-background/50 px-4 py-3 font-mono text-[12px] leading-5 whitespace-pre-wrap text-muted-foreground ring-1 ring-inset ring-border/60">{noticeText.trim()}</pre>
      </div>
      <div className="space-y-2">
        <h4 className="text-[13px] font-medium text-foreground">{R.thirdParty}</h4>
        <div className="rounded-xl bg-background/40 px-4 py-3 ring-1 ring-inset ring-border/60">
          <Markdown text={thirdPartyText.replace(/^# .*\n/, "")} document />
        </div>
      </div>
      <div className="space-y-2">
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl bg-background/40 px-4 py-3 text-left ring-1 ring-inset ring-border/60 hover:bg-accent/40">
          <span className="text-[13px] font-medium text-foreground">{R.apache}</span>
          <span className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
            {open ? R.hide : R.show}
            <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
          </span>
        </button>
        {open && <pre className="max-h-[420px] overflow-auto rounded-xl bg-background/50 px-4 py-3 font-mono text-[11.5px] leading-5 whitespace-pre-wrap text-muted-foreground ring-1 ring-inset ring-border/60 scrollbar-thin">{licenseText.trim()}</pre>}
      </div>
    </section>
  );
}

function Document({ doc, licenses, prefix }: { doc: LegalDoc; licenses: boolean; prefix: string }) {
  const R = t.legal.reader;
  const jump = (i: number) => document.getElementById(`${prefix}-${i}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  return (
    <article className="space-y-7">
      <p className="text-[14px] leading-[1.7] text-foreground">{doc.lead}</p>
      <nav aria-label={R.contents} className="rounded-2xl bg-background/40 p-4 ring-1 ring-inset ring-border/60">
        <p className="mb-2.5 text-[12.5px] font-medium text-muted-foreground">{R.contents}</p>
        <ol className="grid gap-x-6 gap-y-0.5 sm:grid-cols-2">
          {doc.sections.map((section, i) => (
            <li key={section.heading}>
              <button type="button" onClick={() => jump(i)} className="flex w-full cursor-pointer gap-2.5 rounded-lg px-2 py-1.5 text-left text-[13px] leading-5 text-foreground/85 outline-none transition-colors hover:bg-accent/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                <span className="w-5 shrink-0 text-right tabular-nums text-brand-lavender">{i + 1}.</span>
                <span className="min-w-0">{section.heading}</span>
              </button>
            </li>
          ))}
        </ol>
      </nav>
      {doc.sections.map((section, i) => (
        <section key={section.heading} id={`${prefix}-${i}`} className="scroll-mt-4 space-y-2.5">
          <h3 className="flex gap-2.5 text-[15px] font-semibold text-foreground">
            <span className="tabular-nums text-brand-lavender">{i + 1}.</span>
            {section.heading}
          </h3>
          <div className="space-y-2.5">
            {section.body.map((block, j) => (
              <Block key={j} block={block} />
            ))}
          </div>
        </section>
      ))}
      {licenses && <Licenses />}
    </article>
  );
}

export function LegalReader({ open, kind, onKindChange, onClose }: { open: boolean; kind: LegalKind; onKindChange: (kind: LegalKind) => void; onClose: () => void }) {
  const R = t.legal.reader;
  const doc = kind === "terms" ? t.legal.terms : t.legal.privacy;
  const Icon = kind === "terms" ? FileText : ShieldCheck;
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-[860px]" onOpenAutoFocus={(event) => event.preventDefault()}>
        <div className="space-y-4 border-b border-border/60 px-5 pt-5 pb-4 pr-14 sm:px-7 sm:pt-6 sm:pb-5">
          <div className="flex items-center gap-3.5 sm:gap-4">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30 sm:size-11">
              <Icon className="size-5" />
            </span>
            <div className="min-w-0">
              <DialogTitle className="text-[18px]">{doc.title}</DialogTitle>
              <DialogDescription className="mt-0.5 tabular-nums">{R.version(APP_VERSION)}</DialogDescription>
            </div>
          </div>
          <div className="sm:pl-[60px]">
            <Segmented
              label={doc.title}
              value={kind}
              onChange={onKindChange}
              options={[
                { value: "terms", label: R.terms },
                { value: "privacy", label: R.privacy },
              ]}
            />
          </div>
        </div>
        <div key={kind} className="min-h-0 flex-1 overflow-y-auto px-5 py-5 scrollbar-thin sm:px-7 sm:py-6">
          <Document doc={doc} licenses={kind === "terms"} prefix={`legal-${kind}`} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
