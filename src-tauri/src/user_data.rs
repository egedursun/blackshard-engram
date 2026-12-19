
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

        #[test]
        fn the_connection_can_be_taken_again_on_one_thread_while_other_threads_wait() {
            let root = std::env::temp_dir().join(format!("bs-conn-{}", std::process::id()));
            let _ = fs::remove_dir_all(&root);
            let profile = "0123456789abcdef0123456789abcdef";
            let data = std::sync::Arc::new(UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap());
            let outer = data.conn().unwrap();
            let inner = data.conn().unwrap();
            inner.execute_batch("CREATE TABLE twice (x INTEGER)").unwrap();
            outer.execute("INSERT INTO twice VALUES (1)", []).unwrap();
            let other = {
                let data = std::sync::Arc::clone(&data);
                std::thread::spawn(move || data.conn().unwrap().query_row("SELECT count(*) FROM twice", [], |r| r.get::<_, i64>(0)).unwrap())
            };
            std::thread::sleep(std::time::Duration::from_millis(100));
            assert!(!other.is_finished(), "another thread waits while this one holds the connection");
            drop(inner);
            drop(outer);
            assert_eq!(other.join().unwrap(), 1);
            let _ = fs::remove_dir_all(&root);
        }
    }
}
