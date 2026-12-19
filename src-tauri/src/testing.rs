use std::ops::Deref;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use crate::user_data::UserData;

pub const PROFILE: &str = "0123456789abcdef0123456789abcdef";

static NEXT: AtomicU64 = AtomicU64::new(0);

#[derive(Debug)]
pub struct TempDir {
    path: PathBuf,
}

impl TempDir {
    pub fn new(tag: &str) -> TempDir {
        let n = NEXT.fetch_add(1, Ordering::Relaxed);
        let unique = &uuid::Uuid::new_v4().simple().to_string()[..8];
        let path = std::env::temp_dir().join(format!("bs-{tag}-{}-{n}-{unique}", std::process::id()));
        std::fs::create_dir_all(&path).expect("a test temp dir can be created");
        TempDir { path }
    }

    pub fn claim(path: PathBuf) -> TempDir {
        TempDir { path }
    }

    pub fn path(&self) -> &Path {
        &self.path
    }
}

impl Deref for TempDir {
    type Target = Path;

    fn deref(&self) -> &Path {
        &self.path
    }
}

impl AsRef<Path> for TempDir {
    fn as_ref(&self) -> &Path {
        &self.path
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.path);
    }
}

pub struct TempData {
    data: Arc<UserData>,
    dir: TempDir,
}

impl TempData {
    pub fn new(tag: &str) -> TempData {
        let dir = TempDir::new(tag);
        let data = Arc::new(UserData::open(dir.path(), PROFILE, crate::vault::Vault::for_tests(PROFILE)).expect("test user data opens"));
        TempData { data, dir }
    }

    pub fn arc(&self) -> Arc<UserData> {
        self.data.clone()
    }

    pub fn root(&self) -> &Path {
        self.dir.path()
    }
}

impl Deref for TempData {
    type Target = Arc<UserData>;

    fn deref(&self) -> &Arc<UserData> {
        &self.data
    }
}

pub fn temp_data(tag: &str) -> TempData {
    TempData::new(tag)
}

#[cfg(test)]
mod tests {
    mod integration {
        use super::super::*;

        #[test]
        fn a_temp_dir_is_unique_and_gone_after_drop_even_with_contents() {
            let (a, b) = (TempDir::new("t"), TempDir::new("t"));
            assert_ne!(a.path(), b.path());
            std::fs::create_dir_all(a.join("x/y")).unwrap();
            std::fs::write(a.join("x/y/z.txt"), "z").unwrap();
            let kept = a.path().to_path_buf();
            drop(a);
            assert!(!kept.exists());
            assert!(b.is_dir());
        }

        #[test]
        fn a_temp_dir_is_removed_when_the_test_panics() {
            let kept = std::sync::Mutex::new(PathBuf::new());
            let result = std::panic::catch_unwind(|| {
                let dir = TempDir::new("panic");
                *kept.lock().unwrap() = dir.path().to_path_buf();
                panic!("boom");
            });
            assert!(result.is_err());
            assert!(!kept.lock().unwrap().exists());
        }

        #[test]
        fn a_claimed_path_is_removed_on_drop_but_not_created() {
            let base = TempDir::new("claim");
            let claimed = base.join("later");
            let guard = TempDir::claim(claimed.clone());
            assert!(!claimed.exists());
            std::fs::create_dir_all(claimed.join("inner")).unwrap();
            drop(guard);
            assert!(!claimed.exists() && base.is_dir());
        }

        #[test]
        fn temp_data_removes_the_profile_tree_with_it() {
            let data = temp_data("data");
            let root = data.root().to_path_buf();
            assert!(data.profile_dir.starts_with(&root) && data.profile_dir.is_dir());
            let held = data.arc();
            drop(data);
            assert!(!root.exists());
            drop(held);
        }
    }
}
