use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use sha2::{Digest, Sha256};

use crate::error::{AppError, AppResult};

fn marker(dir: &Path, name: &str) -> PathBuf {
    dir.join(".verified").join(name)
}

fn stamp(file: &Path) -> Option<String> {
    let meta = fs::metadata(file).ok()?;
    let modified = meta.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_nanos();
    Some(format!("{} {modified}", meta.len()))
}

pub fn sha256_of(file: &Path) -> AppResult<String> {
    let mut input = File::open(file)?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 1 << 20];
    loop {
        let n = input.read(&mut buffer)?;
        if n == 0 {
            break;
        }
        hasher.update(&buffer[..n]);
    }
    Ok(hex::encode(hasher.finalize()))
}

pub fn record(dir: &Path, name: &str, file: &Path, sha256: &str) -> AppResult<()> {
    let Some(stamp) = stamp(file) else { return Ok(()) };
    let path = marker(dir, name);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(path, format!("{sha256} {stamp}"))?;
    Ok(())
}

pub fn ensure(dir: &Path, name: &str, file: &Path, sha256: &str) -> AppResult<()> {
    let current = stamp(file).ok_or_else(|| AppError::Validation(crate::t!("core.fetch.verify_failed")))?;
    if fs::read_to_string(marker(dir, name)).is_ok_and(|saved| saved == format!("{sha256} {current}")) {
        return Ok(());
    }
    if sha256_of(file)? != sha256 {
        let _ = fs::remove_file(file);
        let _ = fs::remove_file(marker(dir, name));
        return Err(AppError::Validation(crate::t!("core.fetch.verify_failed")));
    }
    record(dir, name, file, sha256)
}

#[cfg(test)]
mod tests {
    use super::*;

    mod integration {
        use super::*;

        #[test]
        fn a_placed_file_is_hashed_once_and_a_changed_or_foreign_file_is_thrown_away() {
            let dir = crate::testing::TempDir::new("verify");
            let file = dir.join("model.bin");
            fs::write(&file, b"model bytes").unwrap();
            let good = sha256_of(&file).unwrap();
            ensure(&dir, "model", &file, &good).unwrap();
            assert!(marker(&dir, "model").is_file(), "a verified file is remembered");
            ensure(&dir, "model", &file, &good).unwrap();
            fs::write(&file, b"model bytez").unwrap();
            assert!(matches!(ensure(&dir, "model", &file, &good), Err(AppError::Validation(_))), "a file changed after it was verified is checked again");
            assert!(!file.exists() && !marker(&dir, "model").exists(), "a file that does not match is removed so it downloads again");
            fs::write(&file, b"other").unwrap();
            assert!(ensure(&dir, "model", &file, &good).is_err());
            assert!(ensure(&dir, "model", &dir.join("missing"), &good).is_err());
            fs::write(&file, b"model bytes").unwrap();
            record(&dir, "model", &file, &good).unwrap();
            ensure(&dir, "model", &file, &good).unwrap();
        }
    }
}
