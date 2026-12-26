use std::sync::atomic::{AtomicU64, Ordering};

use crate::error::AppError;

static FAILURES: AtomicU64 = AtomicU64::new(0);

pub trait Kind {
    fn kind(&self) -> &'static str;
}

impl Kind for AppError {
    fn kind(&self) -> &'static str {
        self.code()
    }
}

impl Kind for rusqlite::Error {
    fn kind(&self) -> &'static str {
        "db"
    }
}

impl Kind for String {
    fn kind(&self) -> &'static str {
        "other"
    }
}

impl Kind for std::io::Error {
    fn kind(&self) -> &'static str {
        "io"
    }
}

pub fn kept<T, E: Kind>(site: &'static str, result: Result<T, E>) -> Option<T> {
    match result {
        Ok(done) => Some(done),
        Err(e) => {
            failed(site, e.kind());
            None
        }
    }
}

pub fn failed(site: &'static str, kind: &str) {
    FAILURES.fetch_add(1, Ordering::SeqCst);
    crate::logs::line("store_failed", &[("site", site.into()), ("kind", kind.into())]);
}

#[cfg(test)]
pub fn failures() -> u64 {
    FAILURES.load(Ordering::SeqCst)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_failed_write_is_counted_by_site_and_a_good_one_passes_through() {
        let before = failures();
        assert_eq!(kept("noted_test", Ok::<_, AppError>(3)), Some(3));
        assert_eq!(failures(), before);
        assert_eq!(kept("noted_test", Err::<i32, _>(rusqlite::Error::InvalidQuery)), None);
        assert!(failures() > before);
        assert_eq!(AppError::Validation("x".into()).kind(), "validation");
    }
}
