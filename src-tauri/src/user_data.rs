
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use rusqlite::Connection;

use crate::db;
use crate::error::{AppError, AppResult};
use crate::profiles;

thread_local! {
    static HELD: std::cell::RefCell<Vec<usize>> = const { std::cell::RefCell::new(Vec::new()) };
}

pub struct Conn<'a> {
    guard: MutexGuard<'a, Connection>,
    key: usize,
}

impl std::ops::Deref for Conn<'_> {
    type Target = Connection;
    fn deref(&self) -> &Connection {
        &self.guard
    }
}

impl std::ops::DerefMut for Conn<'_> {
    fn deref_mut(&mut self) -> &mut Connection {
        &mut self.guard
    }
}

impl Drop for Conn<'_> {
    fn drop(&mut self) {
        HELD.with(|held| {
            let mut held = held.borrow_mut();
            if let Some(i) = held.iter().rposition(|k| *k == self.key) {
                held.remove(i);
            }
        });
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
    pub profile_dir: PathBuf,
    pub vault: crate::vault::Vault,
    db: Mutex<Connection>,
}

impl UserData {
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
            profile_dir,
            vault,
            db: Mutex::new(conn),
        })
    }

    pub fn conn(&self) -> AppResult<Conn<'_>> {
        let key = &self.db as *const Mutex<Connection> as usize;
        if HELD.with(|held| held.borrow().contains(&key)) {
            #[cfg(debug_assertions)]
            eprintln!("database connection taken twice:\n{}", std::backtrace::Backtrace::force_capture());
            debug_assert!(false, "the database connection is already held on this thread; taking it again would deadlock");
            return Err(AppError::Internal(crate::t!("core.db.busy")));
        }
        let guard = crate::state::lock(&self.db);
        HELD.with(|held| held.borrow_mut().push(key));
        Ok(Conn { guard, key })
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
