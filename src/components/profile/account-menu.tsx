import { useEffect, useState } from "react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { ArrowLeftRight, Globe, Lock, Power, Smartphone, UserRound, type LucideIcon } from "lucide-react";

import { leaveAfterSync } from "@/lib/leave";
import { api, toBackendError, type Profile } from "@/lib/api";
import type { ProfileRuntime } from "@/lib/api/profiles";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { ProfileAvatar, ProfileCardAvatar } from "@/components/profile-avatar";
import { LockProfileDialog } from "@/components/profile/lock-profile-dialog";
import { MobileDialog } from "@/components/profile/mobile-dialog";
import { isRemote } from "@/lib/preview-flag";
import { PHONE_SWITCH_EVENT } from "@/lib/open-page";
import { useIsPhone } from "@/lib/use-phone";
import { OPEN_MOBILE_EVENT } from "@/lib/open-page";
import { BadgeAnchor, NavDot } from "@/components/ui/nav-badge";
import { initialOf } from "@/lib/people";
import { MenuContent } from "@/components/ui/menu-content";

function Badge({ count, className }: { count: number; className?: string }) {
  return (
    <span className={cn("grid h-[18px] min-w-[18px] place-items-center rounded-full bg-brand-pink-deep px-1 text-[10px] leading-none font-semibold text-white tabular-nums", className)}>
      {count > 9 ? "9+" : count}
    </span>
  );
}

function Item({ icon: Icon, label, onSelect, disabled }: { icon: LucideIcon; label: string; onSelect: () => void; disabled?: boolean }) {
  return (
    <Menu.Item
      onSelect={onSelect}
      disabled={disabled}
      className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] text-foreground/90 outline-none select-none transition-colors data-[disabled]:cursor-default data-[disabled]:opacity-40 data-[highlighted]:bg-accent data-[highlighted]:text-foreground"
    >
      <Icon className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 truncate">{label}</span>
    </Menu.Item>
  );
}

interface Props {
  profile: Profile;
  current: boolean;
  disabled: boolean;
  onOpenAccount: () => void;
  onLeave: (next?: string) => void;
  onError: (message: string) => void;
}

export function AccountMenu({ profile, current, disabled, onOpenAccount, onLeave, onError }: Props) {
  const M = t.shell.accountMenu;
  const [others, setOthers] = useState<{ profile: Profile; runtime: ProfileRuntime }[]>([]);
  const [waiting, setWaiting] = useState<Profile[]>([]);
  const [confirmLock, setConfirmLock] = useState(false);
  const [pairing, setPairing] = useState(false);
  useEffect(() => {
    if (isRemote) return;
    const open = () => setPairing(true);
    window.addEventListener(OPEN_MOBILE_EVENT, open);
    return () => window.removeEventListener(OPEN_MOBILE_EVENT, open);
  }, []);
  const phone = useIsPhone();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isRemote) return;
    let alive = true;
    const refresh = () =>
      void Promise.all([api.listProfiles(), api.profileRuntimes()])
        .then(([profiles, runtimes]) => {
          if (!alive) return;
          const open = new Map(runtimes.filter((r) => r.open && r.id !== profile.id).map((r) => [r.id, r]));
          const waited = new Set(runtimes.filter((r) => r.worldWaiting && !r.open && r.id !== profile.id).map((r) => r.id));
          setOthers(profiles.filter((p) => open.has(p.id)).map((p) => ({ profile: p, runtime: open.get(p.id)! })));
          setWaiting(profiles.filter((p) => waited.has(p.id)));
        })
        .catch(() => undefined);
    refresh();
    let off: (() => void) | undefined;
    api
      .onProfilesChanged(refresh)
      .then((fn) => {
        if (alive) off = fn;
        else fn();
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      off?.();
    };
  }, [profile.id]);

  const unseen = others.reduce((sum, o) => sum + o.runtime.unseen, 0);

  async function leave(lock: boolean, next?: string) {
    setBusy(true);
    try {
      if (lock) await leaveAfterSync("lock", () => api.collectiveLeaveSync(false), () => api.lockProfile());
      else await api.signOut();
      onLeave(next);
    } catch (err) {
      onError(toBackendError(err).message);
      setBusy(false);
    }
  }

  return (
    <>
      <Menu.Root modal={false}>
        <Menu.Trigger asChild>
          <button
            type="button"
            disabled={disabled || busy}
            aria-label={M.label}
            title={M.label}
            className={cn(
              "relative shrink-0 cursor-pointer rounded-xl p-1 md:mt-5 outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:opacity-40",
              current ? "ring-2 ring-brand-violet/70" : "hover:ring-1 hover:ring-border data-[state=open]:ring-1 data-[state=open]:ring-border",
            )}
          >
            <BadgeAnchor className="grid">
              <ProfileAvatar seed={profile.id} initial={initialOf(profile.displayName)} className="size-10 rounded-lg shadow-none ring-0" />
              {unseen > 0 ? <NavDot label={t.profiles.users.unseen(unseen)} /> : waiting.length > 0 && <NavDot tone="cyan" pulse label={M.worldWaitingFor(waiting.map((p) => p.displayName).join(", "))} />}
            </BadgeAnchor>
          </button>
        </Menu.Trigger>
        <Menu.Portal>
          <MenuContent
            side={phone ? "bottom" : "right"}
            align="end"
            sideOffset={10}
            className="w-64 p-1"
          >
            <div className="flex items-center gap-3 px-2.5 pt-2 pb-2.5">
              <ProfileAvatar seed={profile.id} initial={initialOf(profile.displayName)} className="size-9 rounded-xl text-[14px]" />
              <div className="min-w-0">
                <p className="truncate text-[13.5px] font-medium text-foreground">{profile.displayName}</p>
                <p className="truncate text-[12px] text-muted-foreground">{M.onScreen}</p>
              </div>
            </div>
            <Menu.Separator className="mx-1.5 my-1 h-px bg-border/70" />
            <Item icon={UserRound} label={M.account} onSelect={onOpenAccount} />
            {!isRemote && <Item icon={Smartphone} label={t.mobile.menu} onSelect={() => setPairing(true)} />}
            {others.length > 0 && (
              <>
                <Menu.Separator className="mx-1.5 my-1 h-px bg-border/70" />
                <Menu.Label className="px-2.5 pt-1.5 pb-1 text-[11.5px] font-medium text-muted-foreground">{M.openProfiles}</Menu.Label>
                {others.map(({ profile: other, runtime }) => (
                  <Menu.Item
                    key={other.id}
                    onSelect={() => void leave(false, other.id)}
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] text-foreground/90 outline-none select-none transition-colors data-[highlighted]:bg-accent data-[highlighted]:text-foreground"
                  >
                    <ProfileCardAvatar profileId={other.id} initial={initialOf(other.displayName)} className="size-6 rounded-md text-[10.5px]" />
                    <span className="min-w-0 flex-1 truncate">{other.displayName}</span>
                    {runtime.unseen > 0 && <Badge count={runtime.unseen} />}
                  </Menu.Item>
                ))}
              </>
            )}
            {waiting.length > 0 && (
              <>
                <Menu.Separator className="mx-1.5 my-1 h-px bg-border/70" />
                <Menu.Label className="px-2.5 pt-1.5 pb-1 text-[11.5px] font-medium text-muted-foreground">{M.worldWaiting}</Menu.Label>
                {waiting.map((other) => (
                  <Menu.Item
                    key={other.id}
                    data-world-waiting={other.id}
                    onSelect={() => void leave(false, other.id)}
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] text-foreground/90 outline-none select-none transition-colors data-[highlighted]:bg-accent data-[highlighted]:text-foreground"
                  >
                    <ProfileCardAvatar profileId={other.id} initial={initialOf(other.displayName)} className="size-6 rounded-md text-[10.5px]" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{other.displayName}</span>
                      <span className="mt-0.5 flex min-w-0 items-start gap-1 text-[11.5px] leading-4 font-medium text-brand-cyan">
                        <Globe aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
                        <span className="min-w-0">{t.profiles.users.worldWaiting}</span>
                      </span>
                    </span>
                    <Lock aria-label={t.profiles.users.locked} className="size-3.5 shrink-0 text-muted-foreground" />
                  </Menu.Item>
                ))}
              </>
            )}
            <Menu.Separator className="mx-1.5 my-1 h-px bg-border/70" />
            <Item icon={ArrowLeftRight} label={M.switchProfile} onSelect={() => (isRemote ? window.dispatchEvent(new Event(PHONE_SWITCH_EVENT)) : void leave(false))} />
            <Item icon={Lock} label={M.lock} onSelect={() => setConfirmLock(true)} />
            {!isRemote && (
              <>
                <Menu.Separator className="mx-1.5 my-1 h-px bg-border/70" />
                <Item icon={Power} label={M.quit} onSelect={() => void api.quitApp().catch((err) => onError(toBackendError(err).message))} />
              </>
            )}
            <p className="px-2.5 pt-2 pb-1 text-[10.5px] text-muted-foreground/60 tabular-nums select-text">{M.build(__APP_VERSION__, __BUILD_ID__)}</p>
          </MenuContent>
        </Menu.Portal>
      </Menu.Root>
      <LockProfileDialog open={confirmLock} onOpenChange={setConfirmLock} onConfirm={() => void leave(true)} />
      {!isRemote && <MobileDialog open={pairing} onClose={() => setPairing(false)} />}
    </>
  );
}
