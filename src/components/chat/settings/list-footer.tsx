import { t } from "@/i18n";
import { Pagination } from "@/components/ui/pagination";

export const LIST_PAGE = 8;

export function ListFooter({
  count,
  page,
  pageCount,
  onPageChange,
}: {
  count: number;
  page: number;
  pageCount: number;
  onPageChange: (page: number) => void;
}) {
  if (pageCount <= 1) return null;
  const from = (page - 1) * LIST_PAGE + 1;
  const to = Math.min(count, page * LIST_PAGE);
  return (
    <div className="flex items-center justify-between gap-3 border-t border-border/60 px-3.5 py-2 max-md:h-auto max-md:flex-col max-md:items-center max-md:gap-2 max-md:py-2.5">
      <span className="text-[11.5px] text-muted-foreground tabular-nums">
        {t.common.range(from, to, count)}
      </span>
      <Pagination
        page={page}
        pageCount={pageCount}
        onPageChange={onPageChange}
        className="scale-90"
      />
    </div>
  );
}
