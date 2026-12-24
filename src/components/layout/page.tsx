import { forwardRef, createContext, useCallback, useContext, useEffect, useRef, useState, type CSSProperties, type MutableRefObject, type ReactNode, type Ref } from "react";
import { ChevronLeft } from "lucide-react";

import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { useIsPhone } from "@/lib/use-phone";
import { PageHeader } from "@/components/page-header";
import { useKesitSlot } from "@/components/post/kesit";

export const PAGE_CONTAINER = "mx-auto w-full max-w-6xl px-4 md:px-10";
const ASIDE_WIDTH = "grid-cols-[320px_minmax(0,1fr)]";

interface HeaderProps {
  title: string;
  description?: ReactNode;
}

const PICK_WINDOW_MS = 1500;

const OpenDetail = createContext<() => void>(() => undefined);

const CloseDetail = createContext<{ close: () => void; title: string } | null>(null);

export function DetailBack() {
  const detail = useContext(CloseDetail);
  if (!detail) return null;
  return (
    <button type="button" onClick={detail.close} aria-label={`${t.common.back}: ${detail.title}`} className="-ml-1.5 grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg text-brand-lavender outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring">
      <ChevronLeft className="size-5" aria-hidden="true" />
    </button>
  );
}

export function useOpenDetail(): () => void {
  return useContext(OpenDetail);
}

export function OpensDetail({ children }: { children: ReactNode }) {
  const open = useContext(OpenDetail);
  return (
    <span className="contents" onClickCapture={open}>
      {children}
    </span>
  );
}

const SCROLL_FADE = "[mask-image:linear-gradient(to_bottom,transparent,black_16px)]";
const EDGE = 24;

export function edgeMask(top: boolean, bottom: boolean): string {
  return `linear-gradient(to bottom, ${top ? `transparent 0, black ${EDGE}px` : "black 0"}, ${bottom ? `black calc(100% - ${EDGE}px), transparent 100%` : "black 100%"})`;
}

export function useEdgeFade(enabled: boolean, outer?: Ref<HTMLDivElement>): [(node: HTMLDivElement | null) => void, CSSProperties | undefined] {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [edges, setEdges] = useState({ top: false, bottom: false });
  useEffect(() => {
    if (!enabled || !el) return;
    const update = () => setEdges({ top: el.scrollTop > 1, bottom: el.scrollTop + el.clientHeight < el.scrollHeight - 1 });
    update();
    el.addEventListener("scroll", update, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(el);
    if (el.firstElementChild) observer?.observe(el.firstElementChild);
    return () => {
      el.removeEventListener("scroll", update);
      observer?.disconnect();
    };
  }, [enabled, el]);
  const ref = useCallback(
    (node: HTMLDivElement | null) => {
      setEl(node);
      if (typeof outer === "function") outer(node);
      else if (outer) (outer as MutableRefObject<HTMLDivElement | null>).current = node;
    },
    [outer],
  );
  if (!enabled) return [ref, undefined];
  const mask = edgeMask(edges.top, edges.bottom);
  return [ref, { maskImage: mask, WebkitMaskImage: mask }];
}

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
  const phone = useIsPhone();
  const [fadeRef, fadeStyle] = useEdgeFade(!phone, scrollRef);
  if (phone) {
    return (
      <div ref={scrollRef} className="h-full min-h-0 overflow-y-auto scrollbar-thin">
        <div className={cn(PAGE_CONTAINER, "pt-5")}>
          <PageHeader title={title} description={description} />
        </div>
        <div className={cn(PAGE_CONTAINER, "flex flex-col gap-8 pt-1 pb-10", contentClassName)}>{children}</div>
      </div>
    );
  }
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className={cn(PAGE_CONTAINER, "shrink-0 pt-5 md:pt-12 short:pt-5")}>
        <PageHeader title={title} description={description} />
      </div>
      <div ref={fadeRef} style={fadeStyle} className="min-h-0 flex-1 overflow-y-auto scrollbar-thin">
        <div className={cn(PAGE_CONTAINER, "flex flex-col gap-8 pt-4 pb-10 md:gap-10 md:pb-16", contentClassName)}>{children}</div>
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
  fade,
}: HeaderProps & {
  banner?: ReactNode;
  aside: ReactNode;
  children: ReactNode;
  mainKey?: string;
  mainRef?: Ref<HTMLDivElement>;
  footer?: ReactNode;
  framed?: boolean;
  expanded?: boolean;
  fade?: boolean;
}) {
  const container = PAGE_CONTAINER;
  const phone = useIsPhone();
  const kesit = useKesitSlot();
  const [scrollRef, fadeStyle] = useEdgeFade(Boolean(fade), mainRef);
  const [detail, setDetail] = useState(false);
  const shownKey = useRef(mainKey);
  const pickedAt = useRef(0);
  useEffect(() => {
    if (shownKey.current === mainKey) return;
    shownKey.current = mainKey;
    if (Date.now() - pickedAt.current < PICK_WINDOW_MS) setDetail(true);
  }, [mainKey]);

  if (phone) {
    const main = framed ? (
      children
    ) : (
      <>
        <div key={mainKey} ref={scrollRef} style={fadeStyle} className="-mx-4 min-h-0 flex-1 overflow-y-auto px-4 scrollbar-thin">
          <div className={footer ? "pb-6" : "pb-10"}>{children}</div>
        </div>
        {footer && <div className="shrink-0">{footer}</div>}
      </>
    );
    if (detail && framed) {
      return (
        <CloseDetail.Provider value={{ close: () => setDetail(false), title }}>
          <section className="flex h-full min-h-0 w-full min-w-0 flex-col">{main}</section>
        </CloseDetail.Provider>
      );
    }
    return detail ? (
      <div className="flex h-full min-h-0 flex-col">
        <div className={cn(container, "flex shrink-0 items-center gap-1 pt-1.5 pb-1.5")}>
          <button type="button" onClick={() => setDetail(false)} aria-label={`${t.common.back}: ${title}`} className="-ml-2 inline-flex h-10 cursor-pointer items-center gap-1 rounded-lg pr-3 pl-1 text-[15px] font-medium text-brand-lavender outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring">
            <ChevronLeft className="size-5" aria-hidden="true" />
            {title}
          </button>
        </div>
        <section className={cn(container, "flex min-h-0 min-w-0 flex-1 flex-col pb-3")}>{main}</section>
      </div>
    ) : (
      <OpenDetail.Provider value={() => setDetail(true)}>
      <div className="flex h-full min-h-0 flex-col">
        <div className={cn(container, "min-h-0 flex-1 overflow-y-auto scrollbar-thin", SCROLL_FADE)}>
          <div className="pt-5">
            <PageHeader title={title} description={description} extra={kesit} />
          </div>
          {banner && <div className="pb-4">{banner}</div>}
          <aside
            className="flex flex-col gap-4 pb-10"
            onClickCapture={(event) => {
              pickedAt.current = Date.now();
              const target = event.target as HTMLElement;
              if (!target.closest("[data-pagination]") && target.closest('[aria-current]:not([aria-current="false"]), [aria-selected="true"]')) setDetail(true);
            }}
          >
            {aside}
          </aside>
        </div>
      </div>
      </OpenDetail.Provider>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className={cn(container, "shrink-0 pt-5 md:pt-12 short:pt-5")}>
        <PageHeader title={title} description={description} extra={kesit} />
      </div>
      {banner && <div className={cn(container, "shrink-0 pt-4")}>{banner}</div>}
      <div className={cn(container, "grid min-h-0 flex-1 gap-10 pt-4 pb-8", expanded ? "grid-cols-1" : ASIDE_WIDTH)}>
        {!expanded && <aside className="flex min-h-0 flex-col gap-4">{aside}</aside>}
        <section className="flex min-h-0 min-w-0 flex-col">
          {framed ? (
            children
          ) : (
            <>
          <div key={mainKey} ref={scrollRef} style={fadeStyle} className="min-h-0 flex-1 overflow-y-auto pr-3 scrollbar-thin">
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

export const FadeScroll = forwardRef<HTMLDivElement, { className?: string; children: ReactNode }>(function FadeScroll({ className, children }, ref) {
  const [node, style] = useEdgeFade(true, ref);
  return (
    <div ref={node} style={style} className={className}>
      {children}
    </div>
  );
});
