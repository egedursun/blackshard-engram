import { useMemo, useState } from "react";
import { Loader2, Plug, Plus } from "lucide-react";

import { t } from "@/i18n";
import type { ToolsState } from "@/lib/use-tools";
import { Button } from "@/components/ui/button";
import { draftFrom, EMPTY_DRAFT, type Draft } from "@/components/chat/tools/mcp-config";
import { ServerCard } from "@/components/chat/tools/server-card";
import { ServerEditor } from "@/components/chat/tools/server-editor";
import { Field } from "@/components/chat/settings/fields";
import { EmptyHint, ErrorNote, SuccessNote } from "@/components/chat/shared";

export function ToolsPanel({ tools }: { tools: ToolsState }) {
  const L = t.chat.tools;
  const [editing, setEditing] = useState<Draft | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const builtins = useMemo(() => (tools.servers ?? []).filter((s) => s.builtin), [tools.servers]);
  const custom = useMemo(() => (tools.servers ?? []).filter((s) => !s.builtin), [tools.servers]);

  if (tools.servers === null) {
    return tools.error ? (
      <ErrorNote>{tools.error}</ErrorNote>
    ) : (
      <div className="flex items-center gap-2 text-[12.5px] text-muted-foreground" role="status">
        <Loader2 className="size-3.5 animate-spin" /> {L.loading}
      </div>
    );
  }

  return (
    <div className="space-y-7">
      <Field title={L.builtinTitle} description={L.builtinHint}>
        <div className="grid gap-2.5">
          {builtins.map((s) => (
            <ServerCard key={s.id} server={s} tools={tools} />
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
