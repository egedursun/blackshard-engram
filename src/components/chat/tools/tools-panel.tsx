import { useMemo, useState } from "react";
import { Ghost, Plug, Plus } from "lucide-react";

import { t } from "@/i18n";
import type { ToolsState } from "@/lib/use-tools";
import { Button } from "@/components/ui/button";
import { draftFrom, EMPTY_DRAFT, type Draft } from "@/components/chat/tools/mcp-config";
import { ServerCard } from "@/components/chat/tools/server-card";
import { ServerEditor } from "@/components/chat/tools/server-editor";
import { Field } from "@/components/chat/settings/fields";
import { EmptyHint, SuccessNote } from "@/components/chat/shared";
import { Delayed, ListSkeleton } from "@/components/ui/skeleton";
import { LoadNotice } from "@/components/ui/load-error";

export function ToolsPanel({ tools, specterName = null }: { tools: ToolsState; specterName?: string | null }) {
  const L = t.chat.tools;
  const [editing, setEditing] = useState<Draft | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const builtins = useMemo(() => (tools.servers ?? []).filter((s) => s.builtin), [tools.servers]);
  const custom = useMemo(() => (tools.servers ?? []).filter((s) => !s.builtin), [tools.servers]);

  if (tools.servers === null) {
    return tools.error ? (
      <LoadNotice title={t.ui.loadError.section} detail={tools.error} />
    ) : (
      <Delayed>
        <ListSkeleton rows={5} lines={2} lead className="-mx-3.5" />
      </Delayed>
    );
  }

  return (
    <div className="space-y-7">
      {specterName && (
        <p className="flex items-start gap-2.5 rounded-xl bg-brand-violet/[0.07] px-3.5 py-2.5 text-[12.5px] leading-5 text-foreground/85 ring-1 ring-inset ring-brand-violet/30">
          <Ghost className="mt-0.5 size-4 shrink-0 text-brand-lavender" /> {L.specterBanner(specterName)}
        </p>
      )}
      <Field title={L.builtinTitle} description={L.builtinHint}>
        <div className="grid gap-2.5">
          {builtins.map((s) => (
            <ServerCard key={s.id} server={s} tools={tools} specterName={specterName} />
          ))}
        </div>
      </Field>

      <Field title={L.servicesTitle} description={L.servicesHint}>
        {editing ? (
          <ServerEditor
            key={editing.id ?? "new"}
            initial={editing}
            tools={tools}
            onClose={() => setEditing(null)}
            onSaved={(message) => {
              setEditing(null);
              setNotice(message);
            }}
          />
        ) : (
          <>
            {custom.length === 0 ? (
              <EmptyHint icon={Plug} title={L.emptyTitle} body={L.emptyBody} />
            ) : (
              <div className="grid gap-2.5">
                {custom.map((s) => (
                  <ServerCard
                    key={s.id}
                    server={s}
                    tools={tools}
                    specterName={specterName}
                    onEdit={() => {
                      setNotice(null);
                      setEditing(draftFrom(s));
                    }}
                  />
                ))}
              </div>
            )}
            {notice && <SuccessNote>{notice}</SuccessNote>}
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setNotice(null);
                setEditing({ ...EMPTY_DRAFT });
              }}
            >
              <Plus /> {L.addService}
            </Button>
          </>
        )}
      </Field>
    </div>
  );
}
