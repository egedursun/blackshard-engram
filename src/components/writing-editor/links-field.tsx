import { ExternalLink, Link2, Plus, X } from "lucide-react";

import { api, toBackendError } from "@/lib/api";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/typography";
import { MAX_LINKS, isValidLink } from "@/components/writing-editor/form";

export function LinksField({ links, onChange, onError }: { links: string[]; onChange: (links: string[]) => void; onError: (message: string) => void }) {
  return (
    <section className="space-y-3 border-t border-border pt-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5">
          <Text as="h3" variant="h3">
            {t.writings.editor.links}
          </Text>
          <Text variant="small">{t.writings.editor.linksHint(MAX_LINKS)}</Text>
        </div>
        <Button variant="secondary" size="sm" onClick={() => onChange([...links, ""])} disabled={links.length >= MAX_LINKS}>
          <Plus /> {t.writings.editor.addLink}
        </Button>
      </div>
      {links.length > 0 && (
        <ul className="space-y-2">
          {links.map((link, i) => {
            const valid = isValidLink(link);
            const filled = link.trim().length > 0;
            return (
              <li key={i} className="space-y-1">
                <div className="flex items-center gap-2">
                  <div className="relative min-w-0 flex-1">
                    <Link2 className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={link}
                      onChange={(e) => onChange(links.map((l, j) => (j === i ? e.target.value : l)))}
                      placeholder="https://"
                      inputMode="url"
                      autoComplete="off"
                      spellCheck={false}
                      aria-label={t.writings.editor.linkN(i + 1)}
                      aria-invalid={!valid}
                      className={cn("pl-9", !valid && "ring-destructive/70 focus-visible:ring-destructive")}
                    />
                  </div>
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label={t.writings.editor.openLink}
                    title={t.writings.editor.openLink}
                    disabled={!filled || !valid}
                    onClick={() => void api.openExternal(link.trim()).catch((err) => onError(toBackendError(err).message))}
                  >
                    <ExternalLink />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t.writings.editor.removeLink}
                    title={t.writings.editor.removeLink}
                    onClick={() => onChange(links.filter((_, j) => j !== i))}
                    className="hover:text-destructive"
                  >
                    <X />
                  </Button>
                </div>
                {!valid && (
                  <Text variant="caption" className="text-destructive">
                    {t.writings.editor.invalidLink}
                  </Text>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
