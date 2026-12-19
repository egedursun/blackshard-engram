use std::borrow::Cow;
use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager, Runtime};

#[cfg(test)]
const MIRROR: &str = "https://huggingface.co/";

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

pub fn download_url(url: &str) -> Cow<'_, str> {
    #[cfg(test)]
    if let Some(base) = test::get(|s| s.mirror.clone()) {
        if let Some(rest) = url.strip_prefix(MIRROR) {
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
        assert_eq!(download_url(url), "http://127.0.0.1:9/egedursun/blackshard-models/resolve/abc/x.bin");
        assert_eq!(download_url("https://example.com/x.bin"), "https://example.com/x.bin", "only the model host is redirected");
        assert_eq!(free_space(|| Some(1)), Some(7));
        seams.update(|s| s.free_space = None);
        assert_eq!(free_space(|| Some(1)), Some(1));
        drop(seams);
        assert_eq!(download_url(url), url);
    }
}
