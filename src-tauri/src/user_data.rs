
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use rusqlite::Connection;

use crate::db;
use crate::error::{AppError, AppResult};
use crate::profiles;

pub struct UserData {
    pub profile_id: String,
    pub recordings_dir: PathBuf,
    pub photos_dir: PathBuf,
    pub voice_dir: PathBuf,
    pub face_dir: PathBuf,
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
        let voice_dir = root.join("voice");
        fs::create_dir_all(voice_dir.join("samples"))?;
        let face_dir = root.join("face");
        fs::create_dir_all(face_dir.join("expressions"))?;
        let conn = db::open(&root.join("blackshard.db"))?;
        Ok(Self {
            profile_id: profile_id.to_string(),
            recordings_dir,
            photos_dir,
            voice_dir,
            face_dir,
            vault,
            db: Mutex::new(conn),
        })
    }

    pub fn conn(&self) -> AppResult<MutexGuard<'_, Connection>> {
        Ok(crate::state::lock(&self.db))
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
