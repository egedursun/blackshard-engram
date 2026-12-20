import { useState } from "react";
import { Loader2, UserPlus, X } from "lucide-react";

import type { Specter, SpecterPerson } from "@/lib/api";
import { t } from "@/i18n";
import { formatCredits } from "@/lib/format";
import { initialOf } from "@/lib/people";
import { errorText } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { usePaged } from "@/lib/use-paged";
import { LIST_PAGE, ListFooter } from "@/components/chat/settings/list-footer";
import { PersonPicker } from "@/components/chat/collective/person-picker";
import { Toggle } from "@/components/chat/toggle";
import { ShardAvatar } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { PriceInput } from "./specter-price";
import { lookupProfile, useProfiles } from "./use-specters";

type Choice = "everyone" | "chosen";

export function SpecterAccess({ specter, step, synced, busy, onChange }: { specter: Specter; step: number; synced: boolean; busy: boolean; onChange: (patch: { everyone?: boolean; people?: SpecterPerson[] }) => Promise<boolean> }) {
  const A = t.collective.specters.access;
  const [advanced, setAdvanced] = useState(() => specter.people.some((p) => p.priceMicro !== null));
  const [badPrice, setBadPrice] = useState(false);
  const pages = usePaged(specter.people, LIST_PAGE);
  const known = useProfiles(
    pages.visible.map((p) => p.id),
    synced,
  );
  const choice: Choice = specter.everyone ? "everyone" : "chosen";
  const specterPrice = specter.priceMicro === 0 ? t.collective.specters.price.free : t.collective.credits(formatCredits(specter.priceMicro));

  async function add(peer: string) {
    const wanted = peer.trim().toLowerCase();
    if (specter.people.some((p) => p.id === wanted)) throw new Error(A.already);
    await lookupProfile(wanted);
    if (await onChange({ people: [...specter.people, { id: wanted, priceMicro: null }] })) {
      pages.setPage(Math.ceil((specter.people.length + 1) / LIST_PAGE));
    }
  }

  const empty = specter.people.length === 0;

  return (
    <div className="space-y-3">
      <Segmented<Choice>
        label={A.label}
        value={choice}
        disabled={busy}
        options={[
          { value: "everyone", label: A.everyone },
          { value: "chosen", label: A.chosen },
        ]}
        onChange={(next) => void onChange({ everyone: next === "everyone" })}
        fill
      />
      <p className="text-[12.5px] leading-5 text-muted-foreground">{choice === "everyone" ? A.everyoneBody : A.chosenBody}</p>

      <div className="overflow-hidden rounded-xl ring-1 ring-inset ring-border/70">
        {empty ? (
          <p className={cn("px-3.5 py-3 text-[12.5px] leading-5", choice === "chosen" ? "text-warning" : "text-muted-foreground")}>{choice === "chosen" ? A.empty : A.emptyEveryone}</p>
        ) : (
          <ul className="divide-y divide-border/50">
            {pages.visible.map((person) => {
              const found = known[person.id];
              const profile = found && found !== "failed" ? found : null;
              const name = profile?.name ?? null;
              return (
                <li key={person.id} className="flex items-center gap-3 px-3.5 py-2.5">
                  {profile?.photo ? <img src={profile.photo} alt="" className="size-9 shrink-0 rounded-lg object-cover ring-1 ring-inset ring-white/10" /> : <ShardAvatar seed={person.id} initial={initialOf(name ?? "?")} className="size-9 text-[12px]" />}
                  <div className="min-w-0 flex-1">
                    <p className={cn("truncate text-[13px] font-medium", name ? "text-foreground" : "text-muted-foreground")}>
                      {name ?? (found === "failed" || !synced ? A.unresolved : <Loader2 className="inline size-3.5 animate-spin" aria-label={t.common.loading} />)}
                    </p>
                    <p className="truncate font-mono text-[11px] text-muted-foreground">{person.id}</p>
                  </div>
                  {advanced && (
                    <PriceInput
                      id={`specter-${specter.id}-price-${person.id}`}
                      micro={person.priceMicro}
                      step={step}
                      placeholder={specterPrice}
                      label={`${A.advanced}: ${name ?? person.id}`}
                      disabled={busy}
                      onInvalid={setBadPrice}
                      onCommit={(micro) => void onChange({ people: specter.people.map((p) => (p.id === person.id ? { ...p, priceMicro: micro } : p)) })}
                      className="w-32"
                    />
                  )}
                  <Button type="button" variant="ghost" size="icon" disabled={busy} aria-label={A.remove(name ?? person.id)} title={A.remove(name ?? person.id)} onClick={() => void onChange({ people: specter.people.filter((p) => p.id !== person.id) })} className="size-8 shrink-0 text-muted-foreground hover:text-foreground">
                    <X className="size-4" />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
        {!empty && (
          <ListFooter count={specter.people.length} page={pages.page} pageCount={pages.pageCount} onPageChange={pages.setPage} />
        )}
        <div className="border-t border-border/50 bg-background/30 px-3.5 py-3">
          <PersonPicker
            inputId={`specter-${specter.id}-person`}
            label={A.idLabel}
            action={A.add}
            actionIcon={<UserPlus />}
            disabled={!synced || busy}
            hint={synced ? A.idHint : A.needsSync}
            include={(p) => !specter.people.some((x) => x.id === p.peer)}
            onPick={(peer) => add(peer).catch((err) => Promise.reject(new Error(errorText(err))))}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Toggle checked={advanced} onChange={setAdvanced} label={A.advanced} description={A.advancedBody} />
        {advanced && <p className={cn("pl-12 text-[11.5px] leading-4", badPrice ? "text-destructive" : "text-muted-foreground")}>{badPrice ? t.collective.specters.price.bad : A.specterPrice(specterPrice)}</p>}
      </div>
    </div>
  );
}
