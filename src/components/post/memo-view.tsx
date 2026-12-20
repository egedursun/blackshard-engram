import { sectionTitle, type MemoSection } from "@/lib/human-text";

export function MemoView({ sections }: { sections: MemoSection[] }) {
  return (
    <div className="space-y-4 rounded-xl bg-card/30 px-4 py-3.5 ring-1 ring-inset ring-border/60">
      {sections.map((section, i) => (
        <div key={`${section.key ?? section.title}-${i}`} className="space-y-1.5">
          {(section.key || section.title) && <h4 className="text-[12px] font-semibold tracking-[0.02em] text-muted-foreground">{sectionTitle(section)}</h4>}
          {section.items.length === 1 ? (
            <p className="text-[14px] leading-6 text-foreground/90">{section.items[0]}</p>
          ) : (
            <ul className="list-disc space-y-1 pl-5 text-[14px] leading-6 text-foreground/90 marker:text-muted-foreground/60">
              {section.items.map((item, j) => (
                <li key={j}>{item}</li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}
