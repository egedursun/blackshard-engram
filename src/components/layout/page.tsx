import type { ReactNode, Ref } from "react";

import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";

export const PAGE_CONTAINER = "mx-auto w-full max-w-6xl px-10";
const ASIDE_WIDTH = "grid-cols-[320px_minmax(0,1fr)]";

interface HeaderProps {
  title: string;
  description?: ReactNode;
}

const SCROLL_FADE = "[mask-image:linear-gradient(to_bottom,transparent,black_16px)]";

export function Page({
  title,
  description,
  scrollRef,
  children,
  contentClassName,
}: HeaderProps & {
  scrollRef?: Ref<HTMLDivElement>;
  children: ReactNode;
  contentClassName?: string;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className={cn(PAGE_CONTAINER, "shrink-0 pt-12")}>
        <PageHeader title={title} description={description} />
      </div>
      <div ref={scrollRef} className={cn("min-h-0 flex-1 overflow-y-auto scrollbar-thin", SCROLL_FADE)}>
        <div className={cn(PAGE_CONTAINER, "flex flex-col gap-10 pt-4 pb-16", contentClassName)}>{children}</div>
      </div>
    </div>
  );
}

export function SplitPage({
  title,
  description,
  aside,
  children,
  mainKey,
  mainRef,
  footer,
  framed,
  expanded,
  banner,
}: HeaderProps & {
  banner?: ReactNode;
  aside: ReactNode;
  children: ReactNode;
  mainKey?: string;
  mainRef?: Ref<HTMLDivElement>;
  footer?: ReactNode;
  framed?: boolean;
  expanded?: boolean;
}) {
  const container = expanded ? "mx-auto w-full max-w-[1760px] px-10" : PAGE_CONTAINER;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className={cn(container, "shrink-0 pt-12")}>
        <PageHeader title={title} description={description} />
      </div>
      {banner && <div className={cn(container, "shrink-0 pt-4")}>{banner}</div>}
      <div className={cn(container, "grid min-h-0 flex-1 gap-10 pt-4 pb-8", expanded ? "grid-cols-1" : ASIDE_WIDTH)}>
        {!expanded && <aside className="flex min-h-0 flex-col gap-4">{aside}</aside>}
        <section className="flex min-h-0 min-w-0 flex-col">
          {framed ? (
            children
          ) : (
            <>
          <div key={mainKey} ref={mainRef} className="min-h-0 flex-1 overflow-y-auto pr-3 scrollbar-thin">
            <div className={footer ? "pb-6" : "pb-12"}>{children}</div>
          </div>
          {footer && <div className="shrink-0 pr-3">{footer}</div>}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
