import { Suspense, lazy, useEffect, useState } from "react";
import { BrandLoader } from "@/components/brand-loader";

import { api, type Profile } from "@/lib/api";
import { resetCloneJobs } from "@/lib/clone-jobs";
import { resetComposerDrafts } from "@/components/chat/composer-drafts";
import { resetExperienceImport } from "@/lib/experience-import";
import { I18nRoot, setLanguage, t, useLanguage } from "@/i18n";
import { ProfilesScreen } from "@/screens/ProfilesScreen";
import { ErrorBoundary } from "@/shell/error-boundary";
import { syncUiLanguage } from "@/lib/ui-language-sync";
import { errorText } from "@/lib/use-action";
import { InlineError } from "@/components/ui/inline-error";
import { LeaveSyncDialog } from "@/components/profile/leave-sync-dialog";
import { ConsentGate } from "@/components/legal/consent-gate";
import { UpdateGate } from "@/screens/UpdateRequiredScreen";
import { UpdateNotice } from "@/components/update-notice";
import { isRemote } from "@/lib/preview-flag";
import { PHONE_SIGNED_OUT_EVENT } from "@/lib/open-page";

const AppShell = lazy(() => import("@/shell/app-shell").then((m) => ({ default: m.AppShell })));

const DESKTOP = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

function WindowDragStrip() {
  if (!DESKTOP) return null;
  return <div data-tauri-drag-region aria-hidden="true" className="titlebar-drag fixed inset-x-0 top-0 z-40 h-[var(--titlebar-inset)]" />;
}

export default function App() {
  return (
    <>
      <WindowDragStrip />
      <LanguageSync />
      <I18nRoot>
        <ErrorBoundary fullScreen>
          <UpdateGate>
            <ConsentGate>
              <Screens />
            </ConsentGate>
            <LeaveSyncDialog />
            <UpdateNotice />
          </UpdateGate>
        </ErrorBoundary>
      </I18nRoot>
    </>
  );
}

function LanguageSync() {
  const lang = useLanguage();
  useEffect(() => {
    syncUiLanguage(lang);
  }, [lang]);
  return null;
}

let lastProfile: Profile | null = null;
let signInTo: string | null = null;

function resetProfileState() {
  resetCloneJobs();
  resetComposerDrafts();
  resetExperienceImport();
}

export function expectProfile(profileId: string) {
  if (!lastProfile || lastProfile.id === profileId) return;
  lastProfile = null;
  resetProfileState();
}

function Screens() {
  const [ready, setReady] = useState(lastProfile !== null);
  const [profile, setProfileState] = useState<Profile | null>(lastProfile);
  const setProfile = (next: Profile | null) => {
    if (lastProfile?.id !== next?.id) resetProfileState();
    lastProfile = next;
    setLanguage(next?.language);
    setProfileState(next);
  };

  useEffect(() => {
    let off: (() => void) | undefined;
    let alive = true;
    api
      .onSignedIn((signed) => {
        if (lastProfile) return;
        setProfile(signed);
        setReady(true);
      })
      .then((fn) => {
        if (alive) off = fn;
        else fn();
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      off?.();
    };
  }, []);

  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (lastProfile) return;
    let alive = true;
    setLoadError(null);
    api.activeProfile().then(
      (active) => {
        if (!alive) return;
        setProfile(active);
        setReady(true);
      },
      (err) => alive && setLoadError(errorText(err)),
    );
    return () => {
      alive = false;
    };
  }, [attempt]);

  if (!ready) return <Splash error={loadError} onRetry={() => setAttempt((n) => n + 1)} />;

  if (!profile && isRemote) return <PhoneSignedOut />;

  if (!profile) {
    return (
      <ProfilesScreen
        onSignedIn={setProfile}
        signInTo={signInTo}
        onTargetUsed={() => {
          signInTo = null;
        }}
      />
    );
  }

  return (
    <Suspense fallback={<Splash />}>
      <AppShell key={profile.id} profile={profile} onProfileChange={setProfile} onSignedOut={(next) => {
        signInTo = next ?? null;
        setProfile(null);
      }} />
    </Suspense>
  );
}

function PhoneSignedOut() {
  useEffect(() => {
    window.dispatchEvent(new Event(PHONE_SIGNED_OUT_EVENT));
  }, []);
  return <Splash />;
}

function Splash({ error = null, onRetry }: { error?: string | null; onRetry?: () => void }) {
  if (error) {
    return (
      <div className="grid h-full place-items-center px-6">
        <InlineError message={error} onRetry={onRetry} className="max-w-md justify-center text-center text-[13.5px]" />
      </div>
    );
  }
  return (
    <div role="status" className="grid h-full place-items-center">
      <BrandLoader />
      <span className="sr-only">{t.common.loading}</span>
    </div>
  );
}
