import { Suspense, lazy, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import { api, type Profile } from "@/lib/api";
import { resetCloneJobs } from "@/lib/clone-jobs";
import { resetComposerDrafts } from "@/components/chat/composer-drafts";
import { resetExperienceImport } from "@/lib/experience-import";
import { I18nRoot, setLanguage, t, useLanguage } from "@/i18n";
import { ProfilesScreen } from "@/screens/ProfilesScreen";
import { ErrorBoundary } from "@/shell/error-boundary";

const AppShell = lazy(() => import("@/shell/app-shell").then((m) => ({ default: m.AppShell })));

function WindowDragStrip() {
  return <div data-tauri-drag-region aria-hidden="true" className="titlebar-drag fixed inset-x-0 top-0 z-40 h-[var(--titlebar-inset)]" />;
}

export default function App() {
  return (
    <>
      <WindowDragStrip />
      <LanguageSync />
      <I18nRoot>
        <ErrorBoundary fullScreen>
          <Screens />
        </ErrorBoundary>
      </I18nRoot>
    </>
  );
}

function LanguageSync() {
  const lang = useLanguage();
  useEffect(() => {
    void api.setUiLanguage(lang).catch(() => undefined);
  }, [lang]);
  return null;
}

let lastProfile: Profile | null = null;

function Screens() {
  const [ready, setReady] = useState(lastProfile !== null);
  const [profile, setProfileState] = useState<Profile | null>(lastProfile);
  const setProfile = (next: Profile | null) => {
    if (lastProfile?.id !== next?.id) {
      resetCloneJobs();
      resetComposerDrafts();
      resetExperienceImport();
    }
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

  useEffect(() => {
    if (lastProfile) return;
    let alive = true;
    api
      .activeProfile()
      .catch(() => null)
      .then((active) => {
        if (!alive) return;
        setProfile(active);
        setReady(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  if (!ready) return <Splash />;

  if (!profile) {
    return <ProfilesScreen onSignedIn={setProfile} />;
  }

  return (
    <Suspense fallback={<Splash />}>
      <AppShell key={profile.id} profile={profile} onProfileChange={setProfile} onSignedOut={() => setProfile(null)} />
    </Suspense>
  );
}

function Splash() {
  return (
    <div role="status" className="grid h-full place-items-center">
      <Loader2 className="size-6 animate-spin text-brand-cyan" aria-hidden="true" />
      <span className="sr-only">{t.common.loading}</span>
    </div>
  );
}
