import { useEffect, useState } from "react";
import { Archive } from "lucide-react";
import { displayName, memoPreview } from "@/lib/human-text";

import { api, type ForgottenPage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { t } from "@/i18n";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Pagination } from "@/components/ui/pagination";
import { ListSkeleton } from "@/components/ui/skeleton";
import { Text } from "@/components/ui/typography";

export const FORGOTTEN_PAGE = 20;

export function ForgottenDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ForgottenPage | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    void api.postForgotten((page - 1) * FORGOTTEN_PAGE, FORGOTTEN_PAGE).then((next) => live && setData(next)).catch(() => live && setData({ items: [], total: 0 }));
    return () => {
      live = false;
    };
  }, [open, page]);
  const F = t.post.forgotten;
  const M = t.post.meta;
  const pageCount = Math.max(1, Math.ceil((data?.total ?? 0) / FORGOTTEN_PAGE));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{data && data.total > 0 ? t.post.list.forgotten(data.total) : F.title}</DialogTitle>
          <DialogDescription>{F.description}</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          {!data ? (
            <ListSkeleton rows={3} />
          ) : data.items.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-8 text-center">
              <Archive className="size-5 text-muted-foreground" aria-hidden="true" />
              <Text variant="small">{F.empty}</Text>
            </div>
          ) : (
            <ul className="max-h-[26rem] divide-y divide-border/50 overflow-y-auto pb-4 scrollbar-thin [mask-image:linear-gradient(to_bottom,black_calc(100%-28px),transparent)]">
              {data.items.map((f) => (
                <li key={`${f.recordKey}-${f.forgottenAt}`} className="space-y-1 py-2.5">
                  <p className="line-clamp-2 text-[13.5px] leading-5 text-foreground/85">{memoPreview(f.summary) ?? t.post.list.untitled}</p>
                  <p className="text-[12px] text-muted-foreground tabular-nums">
                    {f.actor === "owner" ? F.by.owner : f.actor === "rewind" ? F.by.rewind : F.by.clone} · {f.speaker ? M.with(displayName(f.speaker)) : M.nobody} · {formatDateTime(f.forgottenAt)}
                  </p>
                </li>
              ))}
            </ul>
          )}
          {pageCount > 1 && <Pagination page={page} pageCount={pageCount} onPageChange={setPage} />}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
