import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { Pagination } from "@/components/ui/pagination";

export const LIST_PAGE = 10;

export function MasterDetail({ toolbar, list, footer, detail }: { toolbar: ReactNode; list: ReactNode; footer?: ReactNode; detail: ReactNode }) {
  return (
    <div className="grid overflow-hidden rounded-2xl bg-card/30 ring-1 ring-inset ring-border/70 lg:min-h-[600px] lg:grid-cols-[minmax(300px,360px)_minmax(0,1fr)]">
      <div className="flex min-h-0 flex-col border-b border-border/60 lg:border-r lg:border-b-0">
        <div className="space-y-2.5 border-b border-border/60 p-3">{toolbar}</div>
        <div className="max-h-[520px] min-h-[160px] flex-1 overflow-y-auto p-2 scrollbar-thin">{list}</div>
        {footer && <div className="border-t border-border/60 px-3 py-2">{footer}</div>}
      </div>
      <div className="flex min-w-0 flex-col">{detail}</div>
    </div>
  );
}

export function ListFooter({ range, page, pageCount, onPage }: { range: string; page: number; pageCount: number; onPage: (page: number) => void }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-[11.5px] text-muted-foreground tabular-nums">{range}</span>
      <Pagination page={page} pageCount={pageCount} onPageChange={onPage} className="[&_button]:h-7 [&_button]:min-w-7 [&_button]:text-[12px]" />
    </div>
  );
}

export function ListRow({ selected, onSelect, children, lead, aside }: { selected: boolean; onSelect: () => void; children: ReactNode; lead?: ReactNode; aside?: ReactNode }) {
  return (
    <li className={cn("group flex items-start rounded-lg transition-colors", selected ? "bg-accent ring-1 ring-inset ring-border" : "hover:bg-accent/50", aside && "items-center pr-2")}>
      {lead && <div className="shrink-0 py-2.5 pl-3">{lead}</div>}
      <button type="button" onClick={onSelect} aria-current={selected || undefined} className={cn("flex min-w-0 flex-1 cursor-pointer items-start gap-3 rounded-lg py-2.5 pr-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring", lead ? "pl-3" : "pl-3")}>
        {children}
      </button>
      {aside}
    </li>
  );
}

export function EmptyState({ icon: Icon, title, body, action }: { icon: LucideIcon; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 px-8 py-16 text-center">
      <span className="grid size-11 place-items-center rounded-2xl bg-brand-violet/10 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
        <Icon className="size-5" />
      </span>
      <p className="mt-1 text-[14px] font-medium text-foreground/90">{title}</p>
      {body && <p className="max-w-sm text-[12.5px] leading-5 text-muted-foreground">{body}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function DetailHeader({ icon, title, meta, actions }: { icon: ReactNode; title: ReactNode; meta?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="border-b border-border/60 px-6 py-5">
      <div className="flex items-start gap-3.5">
        {icon}
        <div className="min-w-0 flex-1">
          <h3 className="text-[17px] leading-7 font-semibold text-foreground [overflow-wrap:anywhere]">{title}</h3>
          {meta && <div className="mt-1 flex flex-wrap items-center gap-2">{meta}</div>}
        </div>
      </div>
      {actions && <div className="mt-4 flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Facts({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <dl className={cn("grid gap-x-6 gap-y-4 sm:grid-cols-2", items.length % 3 === 0 || items.length === 5 ? "xl:grid-cols-3" : "xl:grid-cols-4")}>
      {items.map((item) => (
        <div key={item.label} className="min-w-0">
          <dt className="text-[11.5px] text-muted-foreground">{item.label}</dt>
          <dd className="mt-0.5 text-[13px] text-foreground/90 tabular-nums [overflow-wrap:anywhere]">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Block({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <h4 className="text-[12.5px] font-medium text-foreground/90">{title}</h4>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function pageOf<T>(items: T[], page: number): { visible: T[]; pageCount: number; current: number; first: number; last: number } {
  const pageCount = Math.max(1, Math.ceil(items.length / LIST_PAGE));
  const current = Math.min(page, pageCount);
  const first = items.length ? (current - 1) * LIST_PAGE + 1 : 0;
  const last = Math.min(items.length, current * LIST_PAGE);
  return { visible: items.slice((current - 1) * LIST_PAGE, current * LIST_PAGE), pageCount, current, first, last };
}
