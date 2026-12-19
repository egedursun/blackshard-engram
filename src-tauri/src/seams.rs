use std::borrow::Cow;
use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager, Runtime};

pub fn resource_dir<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    #[cfg(test)]
    if let Some(dir) = test::get(|s| s.resources.clone()) {
        return Some(dir);
    }
    app.path().resource_dir().ok()
}

pub fn exe_dir() -> Option<PathBuf> {
    #[cfg(test)]
    if let Some(dir) = test::get(|s| s.exe_dir.clone()) {
        return Some(dir);
    }
    std::env::current_exe().ok()?.parent().map(Path::to_path_buf)
}

pub fn command(program: &Path) -> std::process::Command {
    #[cfg(test)]
    if let Some((exe, args)) = test::get(|s| s.programs.get(program).cloned()) {
        let mut command = std::process::Command::new(exe);
        command.args(args);
        return command;
    }
    std::process::Command::new(program)
}

pub fn download_url(url: &str) -> Cow<'_, str> {
    #[cfg(test)]
    if let Some(base) = test::get(|s| s.mirror.clone()) {
        if let Some(rest) = url.strip_prefix("https://") {
            return Cow::Owned(format!("{}/{rest}", base.trim_end_matches('/')));
        }
    }
    Cow::Borrowed(url)
}

pub fn java(real: impl FnOnce() -> Option<PathBuf>) -> Option<PathBuf> {
    #[cfg(test)]
    if let Some(java) = test::get(|s| s.java.clone()) {
        return Some(java);
    }
    real()
}

pub fn free_space(real: impl FnOnce() -> Option<u64>) -> Option<u64> {
    #[cfg(test)]
    if let Some(free) = test::get(|s| s.free_space) {
        return free;
    }
    real()
}

#[cfg(test)]
pub mod test {
    use std::path::PathBuf;
    use std::sync::{Mutex, MutexGuard, PoisonError};

    #[derive(Default, Clone)]
    pub struct Seams {
        pub resources: Option<PathBuf>,
        pub exe_dir: Option<PathBuf>,
        pub mirror: Option<String>,
        pub free_space: Option<Option<u64>>,
        pub java: Option<PathBuf>,
        pub programs: std::collections::HashMap<PathBuf, (PathBuf, Vec<String>)>,
    }

    static CURRENT: Mutex<Option<Seams>> = Mutex::new(None);
    static OWNER: Mutex<()> = Mutex::new(());

    pub(super) fn get<T>(pick: impl FnOnce(&Seams) -> Option<T>) -> Option<T> {
        CURRENT.lock().unwrap_or_else(PoisonError::into_inner).as_ref().and_then(pick)
    }

    pub struct Installed {
        _owner: MutexGuard<'static, ()>,
    }

    impl Installed {
        pub fn update(&self, change: impl FnOnce(&mut Seams)) {
            let mut current = CURRENT.lock().unwrap_or_else(PoisonError::into_inner);
            change(current.get_or_insert_with(Seams::default));
        }
    }

    impl Drop for Installed {
        fn drop(&mut self) {
            *CURRENT.lock().unwrap_or_else(PoisonError::into_inner) = None;
        }
    }

    pub fn run_instead(program: &std::path::Path, exe: &std::path::Path, args: &[String]) {
        let mut current = CURRENT.lock().unwrap_or_else(PoisonError::into_inner);
        let seams = current.as_mut().expect("seams are installed before a fake program is registered");
        seams.programs.insert(program.to_path_buf(), (exe.to_path_buf(), args.to_vec()));
    }

    pub fn install(seams: Seams) -> Installed {
        let owner = OWNER.lock().unwrap_or_else(PoisonError::into_inner);
        *CURRENT.lock().unwrap_or_else(PoisonError::into_inner) = Some(seams);
        Installed { _owner: owner }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_mirror_addresses_are_redirected_and_only_while_a_test_holds_the_seams() {
        let url = "https://huggingface.co/egedursun/blackshard-models/resolve/abc/x.bin";
        assert_eq!(download_url(url), url);
        let seams = test::install(test::Seams { mirror: Some("http://127.0.0.1:9/".into()), free_space: Some(Some(7)), ..Default::default() });
        assert_eq!(download_url(url), "http://127.0.0.1:9/huggingface.co/egedursun/blackshard-models/resolve/abc/x.bin");
        assert_eq!(download_url("http://example.com/x.bin"), "http://example.com/x.bin", "only secure addresses are redirected");
        assert_eq!(free_space(|| Some(1)), Some(7));
        seams.update(|s| s.free_space = None);
        assert_eq!(free_space(|| Some(1)), Some(1));
        drop(seams);
        assert_eq!(download_url(url), url);
    }

    #[test]
    fn every_model_and_runtime_download_comes_from_the_pinned_mirror() {
        let sources = [
            include_str!("model.rs"),
            include_str!("voice.rs"),
            include_str!("talk.rs"),
            include_str!("face.rs"),
            include_str!("body.rs"),
            include_str!("imagegen.rs"),
            include_str!("musicgen.rs"),
            include_str!("perception/mod.rs"),
            include_str!("vision/mod.rs"),
            include_str!("dna/mod.rs"),
        ];
        let flame_academic_licence_forbids_redistribution = ["https://huggingface.co/3DAIGC/LAM-assets/resolve/284d3198e8a89cefba386ef83cb5f19034ff3910/LAM_human_model.tar", "https://huggingface.co/3DAIGC/LAM-assets/resolve/284d3198e8a89cefba386ef83cb5f19034ff3910/thirdparty_models.tar"];
        for source in sources {
            let mut seen = 0;
            for (at, _) in source.match_indices("\"https://") {
                let url = source[at + 1..].split('"').next().unwrap();
                if url.contains("{") || url.ends_with("/resolve/") || !url.contains("/resolve/") && !url.contains("/releases/") {
                    continue;
                }
                seen += 1;
                if flame_academic_licence_forbids_redistribution.contains(&url) {
                    continue;
                }
                let commit = url.strip_prefix("https://huggingface.co/egedursun/blackshard-models/resolve/").and_then(|rest| rest.split('/').next());
                assert!(commit.is_some_and(|c| c.len() == 40 && c.chars().all(|ch| ch.is_ascii_hexdigit())), "{url} is not on the mirror at a pinned commit");
            }
            assert!(seen > 0 || source.contains("{COMMIT}"), "every installer names where its files come from");
        }
    }
}
