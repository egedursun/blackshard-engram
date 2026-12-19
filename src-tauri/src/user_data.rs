
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

use parking_lot::{ReentrantMutex, ReentrantMutexGuard};
use rusqlite::Connection;

use crate::db;
use crate::error::{AppError, AppResult};
use crate::profiles;

pub struct Conn<'a> {
    guard: ReentrantMutexGuard<'a, Connection>,
}

impl std::ops::Deref for Conn<'_> {
    type Target = Connection;
    fn deref(&self) -> &Connection {
        &self.guard
    }
}

pub struct UserData {
    pub profile_id: String,
    pub recordings_dir: PathBuf,
    pub photos_dir: PathBuf,
    pub media_dir: PathBuf,
    pub voice_dir: PathBuf,
    pub face_dir: PathBuf,
    pub body_dir: PathBuf,
    pub dna_dir: PathBuf,
    pub profile_dir: PathBuf,
    pub vault: crate::vault::Vault,
    db: ReentrantMutex<Connection>,
}

impl UserData {
    pub fn engines_dir(&self) -> PathBuf {
        self.profile_dir.parent().map(|root| root.join("engines")).unwrap_or_else(|| self.profile_dir.join("engines"))
    }

    pub fn open(users_root: &Path, profile_id: &str, vault: crate::vault::Vault) -> AppResult<Self> {
        if !profiles::is_valid_id(profile_id) {
            return Err(AppError::Internal(crate::t!("core.user_data.invalid_profile_id")));
        }
        let root = users_root.join(profile_id);
        let recordings_dir = root.join("recordings");
        let photos_dir = root.join("photos");
        fs::create_dir_all(&recordings_dir)?;
        fs::create_dir_all(&photos_dir)?;
        let media_dir = root.join("media");
        fs::create_dir_all(&media_dir)?;
        let voice_dir = root.join("voice");
        fs::create_dir_all(voice_dir.join("samples"))?;
        let face_dir = root.join("face");
        fs::create_dir_all(face_dir.join("expressions"))?;
        let body_dir = root.join("body");
        fs::create_dir_all(&body_dir)?;
        let dna_dir = root.join("dna");
        fs::create_dir_all(dna_dir.join("files"))?;
        let profile_dir = root.join("profile");
        fs::create_dir_all(&profile_dir)?;
        let conn = db::open(&root.join("blackshard.db"))?;
        Ok(Self {
            profile_id: profile_id.to_string(),
            recordings_dir,
            photos_dir,
            media_dir,
            voice_dir,
            face_dir,
            body_dir,
            dna_dir,
            profile_dir,
            vault,
            db: ReentrantMutex::new(conn),
        })
    }

    pub fn conn(&self) -> AppResult<Conn<'_>> {
        Ok(Conn { guard: self.db.lock() })
    }

    pub fn sweep_orphan_photos(&self) -> AppResult<()> {
        let known: HashSet<String> = {
            let conn = self.conn()?;
            db::list_photo_file_names(&conn)?.into_iter().collect()
        };
        for entry in fs::read_dir(&self.photos_dir)? {
            let entry = entry?;
            let name = entry.file_name().to_string_lossy().into_owned();
            if !known.contains(&name) {
                let _ = fs::remove_file(entry.path());
            }
        }
        Ok(())
    }

    pub fn sweep_orphan_media(&self) -> AppResult<()> {
        let known: HashSet<String> = {
            let conn = self.conn()?;
            db::list_media_file_names(&conn)?.into_iter().collect()
        };
        for entry in fs::read_dir(&self.media_dir)? {
            let entry = entry?;
            let name = entry.file_name().to_string_lossy().into_owned();
            if entry.path().is_file() && !known.contains(&name) && !crate::media::is_importing(&name) {
                let _ = fs::remove_file(entry.path());
            }
        }
        Ok(())
    }

    pub fn sweep_orphan_recordings(&self) -> AppResult<()> {
        let _ = fs::remove_dir_all(self.voice_dir.join("jobs"));
        let known: HashSet<String> = {
            let conn = self.conn()?;
            db::list_audio_file_names(&conn)?.into_iter().collect()
        };
        for entry in fs::read_dir(&self.recordings_dir)? {
            let entry = entry?;
            let name = entry.file_name().to_string_lossy().into_owned();
            if !known.contains(&name) {
                let _ = fs::remove_file(entry.path());
            }
        }
        Ok(())
    }

    pub fn remove_all(root_users: &Path, profile_id: &str) -> AppResult<()> {
        if !profiles::is_valid_id(profile_id) {
            return Err(AppError::Internal(crate::t!("core.user_data.invalid_profile_id")));
        }
        let root = root_users.join(profile_id);
        if root.exists() {
            fs::remove_dir_all(root)?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    mod integration {
        use super::*;
        use crate::testdir::TempDir;

        const PROFILE: &str = "0123456789abcdef0123456789abcdef";

        #[test]
        fn the_connection_can_be_taken_again_on_one_thread_while_other_threads_wait() {
            let root = TempDir::new("conn");
            let data = std::sync::Arc::new(UserData::open(root.path(), PROFILE, crate::vault::Vault::for_tests(PROFILE)).unwrap());
            let outer = data.conn().unwrap();
            let inner = data.conn().unwrap();
            inner.execute_batch("CREATE TABLE twice (x INTEGER)").unwrap();
            outer.execute("INSERT INTO twice VALUES (1)", []).unwrap();
            let probe = std::sync::Arc::clone(&data);
            let blocked = std::thread::spawn(move || probe.db.try_lock().is_none()).join().unwrap();
            assert!(blocked, "another thread cannot take the connection while this one holds it");
            let (started_tx, started_rx) = std::sync::mpsc::channel();
            let other = {
                let data = std::sync::Arc::clone(&data);
                std::thread::spawn(move || {
                    started_tx.send(()).unwrap();
                    data.conn().unwrap().query_row("SELECT count(*) FROM twice", [], |r| r.get::<_, i64>(0)).unwrap()
                })
            };
            started_rx.recv().unwrap();
            drop(inner);
            let probe = std::sync::Arc::clone(&data);
            assert!(std::thread::spawn(move || probe.db.try_lock().is_none()).join().unwrap(), "one release of a twice-taken connection keeps it held");
            drop(outer);
            assert_eq!(other.join().unwrap(), 1);
        }

        #[test]
        fn a_profile_folder_is_made_only_for_a_real_id_and_removed_whole() {
            let root = TempDir::new("user-data");
            for bad in ["", "../x", "0123456789ABCDEF0123456789ABCDEF", "0123456789abcdef0123456789abcde", "0123456789abcdef0123456789abcdeg"] {
                assert!(UserData::open(root.path(), bad, crate::vault::Vault::for_tests(PROFILE)).is_err(), "{bad}");
                assert!(UserData::remove_all(root.path(), bad).is_err(), "{bad}");
            }
            assert_eq!(std::fs::read_dir(root.path()).unwrap().count(), 0, "a refused id leaves nothing behind");
            let data = UserData::open(root.path(), PROFILE, crate::vault::Vault::for_tests(PROFILE)).unwrap();
            for dir in [&data.recordings_dir, &data.photos_dir, &data.media_dir, &data.voice_dir.join("samples"), &data.face_dir.join("expressions"), &data.body_dir, &data.dna_dir.join("files"), &data.profile_dir] {
                assert!(dir.is_dir(), "{}", dir.display());
            }
            assert_eq!(data.engines_dir(), root.join(PROFILE).join("engines"));
            drop(data);
            UserData::remove_all(root.path(), PROFILE).unwrap();
            assert!(!root.join(PROFILE).exists());
            UserData::remove_all(root.path(), PROFILE).unwrap();
        }

        #[test]
        fn sweeps_drop_only_files_the_database_does_not_know() {
            let root = TempDir::new("sweep");
            let data = UserData::open(root.path(), PROFILE, crate::vault::Vault::for_tests(PROFILE)).unwrap();
            {
                let conn = data.conn().unwrap();
                crate::db::upsert_recording(&conn, "C01-001", "kept.wav", 1000, 1).unwrap();
                let id = "a".repeat(32);
                crate::db::insert_standalone_photo(&conn, &crate::db::PhotoFile { id: &id, file_name: "kept.jpg", mime: "image/jpeg", byte_size: 1 }, None, None, 1).unwrap();
            }
            for (dir, name) in [(&data.recordings_dir, "kept.wav"), (&data.recordings_dir, "stray.wav"), (&data.photos_dir, "kept.jpg"), (&data.photos_dir, "stray.jpg"), (&data.media_dir, "stray.mp4")] {
                std::fs::write(dir.join(name), b"x").unwrap();
            }
            std::fs::create_dir_all(data.media_dir.join("folder")).unwrap();
            std::fs::create_dir_all(data.voice_dir.join("jobs").join("old")).unwrap();
            data.sweep_orphan_recordings().unwrap();
            data.sweep_orphan_photos().unwrap();
            data.sweep_orphan_media().unwrap();
            assert!(data.recordings_dir.join("kept.wav").exists() && !data.recordings_dir.join("stray.wav").exists());
            assert!(data.photos_dir.join("kept.jpg").exists() && !data.photos_dir.join("stray.jpg").exists());
            assert!(!data.media_dir.join("stray.mp4").exists() && data.media_dir.join("folder").is_dir(), "media folders are left alone");
            assert!(!data.voice_dir.join("jobs").exists(), "unfinished voice jobs are cleared");
        }

        #[test]
        fn a_corrupt_database_file_is_an_error_and_not_a_panic() {
            let root = TempDir::new("corrupt");
            std::fs::create_dir_all(root.join(PROFILE)).unwrap();
            std::fs::write(root.join(PROFILE).join("blackshard.db"), vec![0x5au8; 8192]).unwrap();
            assert!(UserData::open(root.path(), PROFILE, crate::vault::Vault::for_tests(PROFILE)).is_err());
        }
    }
}
