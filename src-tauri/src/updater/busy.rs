use std::sync::atomic::Ordering;

use super::machine::Job;
use crate::state::AppState;

pub fn first(jobs: &[(Job, bool)]) -> Option<Job> {
    jobs.iter().find(|(_, on)| *on).map(|(job, _)| *job)
}

pub fn running_in(state: &AppState) -> Option<Job> {
    let inner = state.clone_inner();
    let flag = |f: &std::sync::atomic::AtomicBool| f.load(Ordering::SeqCst);
    first(&[
        (Job::Engrave, inner.engrave.any_running()),
        (Job::Dna, crate::dna::store::any_running() || inner.dna_engine.busy()),
        (Job::Generation, inner.image_engine.busy() || inner.music_engine.busy()),
        (Job::Clone, inner.voice_engine.busy() || inner.face_engine.busy() || inner.body_engine.busy() || inner.talk_engine.busy()),
        (Job::Import, inner.experiences.busy() || crate::engram::busy() || inner.perception_engine.busy()),
        (Job::Sync, crate::collective::any_running()),
        (
            Job::Download,
            flag(&inner.downloading)
                || flag(&inner.voice_installing)
                || flag(&inner.face_installing)
                || flag(&inner.body_installing)
                || flag(&inner.dna_installing)
                || flag(&inner.image_installing)
                || flag(&inner.music_installing)
                || flag(&inner.perception_installing)
                || inner.search.vision_installing(),
        ),
    ])
}

pub fn running<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> Option<Job> {
    use tauri::Manager;
    app.try_state::<AppState>().and_then(|state| running_in(&state))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_first_running_job_is_named() {
        assert_eq!(first(&[(Job::Engrave, false), (Job::Download, false)]), None);
        assert_eq!(first(&[(Job::Engrave, false), (Job::Clone, true), (Job::Download, true)]), Some(Job::Clone));
    }

    #[test]
    fn an_idle_app_runs_nothing_and_each_flag_names_its_job() {
        let app = crate::testing::TestApp::new("updater-busy");
        let state = app.state();
        assert_eq!(running_in(&state), None);
        assert_eq!(running(app.handle()), None);
        let inner = state.clone_inner();
        for (flag, job) in [(&inner.downloading, Job::Download), (&inner.voice_installing, Job::Download), (&inner.music_installing, Job::Download), (&inner.perception_installing, Job::Download)] {
            flag.store(true, Ordering::SeqCst);
            assert_eq!(running_in(&state), Some(job));
            flag.store(false, Ordering::SeqCst);
        }
        assert_eq!(running_in(&state), None);
    }

    #[test]
    fn an_app_without_profiles_state_is_never_busy() {
        let app = tauri::test::mock_builder().build(tauri::test::mock_context(tauri::test::noop_assets())).expect("mock app builds");
        assert_eq!(running(app.handle()), None);
    }
}
