
use std::collections::HashMap;
use std::ops::Deref;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError, RwLock, RwLockReadGuard, RwLockWriteGuard};

use rusqlite::Connection;
use whisper_rs::WhisperContext;

use crate::error::{AppError, AppResult};
use crate::model;
use crate::profiles::{self, Profile};
use crate::user_data::UserData;

const WHISPER_IDLE: std::time::Duration = crate::pyengine::ACTIVE_IDLE;
const WHISPER_CHECK: std::time::Duration = std::time::Duration::from_secs(30);

pub struct Runtime {
    pub data: Arc<UserData>,
    pub tools: crate::tools::Hub,
    lang: AtomicU8,
}

impl Runtime {
    fn new(data: Arc<UserData>, lang: crate::i18n::Lang, tools: crate::tools::Hub) -> Self {
        Self { data, tools, lang: AtomicU8::new(lang.index() as u8) }
    }

    pub fn lang(&self) -> crate::i18n::Lang {
        crate::i18n::Lang::ALL.get(self.lang.load(Ordering::Relaxed) as usize).copied().unwrap_or(crate::i18n::DEFAULT)
    }

    fn set_lang(&self, lang: crate::i18n::Lang) {
        self.lang.store(lang.index() as u8, Ordering::Relaxed);
    }
}

pub struct Inner {
    pub registry: Mutex<Connection>,
    pub users_root: PathBuf,
    pub models_dir: PathBuf,
    pub active: RwLock<Option<Arc<UserData>>>,
    runtimes: RwLock<HashMap<String, Arc<Runtime>>>,
    unseen: Mutex<HashMap<String, u32>>,
    pub whisper: Mutex<Option<Arc<WhisperContext>>>,
    pub whisper_used: Mutex<std::time::Instant>,
    pub transcribe_gate: Mutex<()>,
    pub unlock_gate: Mutex<()>,
    opening: Mutex<()>,
    pub pending: Mutex<Option<String>>,
    pub downloading: AtomicBool,
    pub voice_installing: AtomicBool,
    pub voice_engine: crate::tts_engine::Engine,
    pub face_engine: crate::face::Engine,
    pub talk_engine: crate::talk::Engine,
    pub talk_run: std::sync::atomic::AtomicU64,
    pub talk_job: Mutex<()>,
    pub face_installing: AtomicBool,
    pub body_engine: crate::body::Engine,
    pub body_installing: AtomicBool,
    pub body_transfer: Arc<crate::fetch::Transfer>,
    pub dna_engine: crate::dna::Engine,
    pub dna_installing: AtomicBool,
    pub dna_transfer: Arc<crate::fetch::Transfer>,
    pub image_engine: crate::imagegen::Engine,
    pub image_installing: AtomicBool,
    pub image_transfer: Arc<crate::fetch::Transfer>,
    pub music_engine: crate::musicgen::Engine,
    pub music_installing: AtomicBool,
    pub music_transfer: Arc<crate::fetch::Transfer>,
    pub perception_engine: crate::perception::Engine,
    pub perception_installing: AtomicBool,
    pub perception_transfer: Arc<crate::fetch::Transfer>,
    pub vcard_import: std::sync::Mutex<Option<(String, String, Vec<crate::vcard::Card>)>>,
    pub media_pick: std::sync::Mutex<Option<(String, Vec<std::path::PathBuf>)>>,
    pub speech_transfer: Arc<crate::fetch::Transfer>,
    pub voice_transfer: Arc<crate::fetch::Transfer>,
    pub face_transfer: Arc<crate::fetch::Transfer>,
    pub search: crate::search::Service,
    pub chat: Arc<crate::chat::Chat>,
    pub engrave: crate::engrave::Engraver,
    pub tools: crate::tools::Hub,
    pub experiences: crate::experience::Worker,
    pub serve: crate::serve::Server,
    pub summaries: crate::agent::summary::Summarizer,
    pub triggers: crate::agent::triggers::Runner,
}

#[derive(Clone)]
pub struct AppState {
    inner: Arc<Inner>,
}

impl Deref for AppState {
    type Target = Inner;
    fn deref(&self) -> &Inner {
        &self.inner
    }
}

pub const PROFILES_EVENT: &str = "profiles://changed";

#[derive(Clone, Copy, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Startup {
    pub newer_data: bool,
}

pub fn lang_of<R: tauri::Runtime>(app: &tauri::AppHandle<R>, profile_id: &str) -> crate::i18n::Lang {
    use tauri::Manager;
    app.try_state::<AppState>().and_then(|state| state.runtime(profile_id)).map(|runtime| runtime.lang()).unwrap_or_else(crate::i18n::interface)
}

pub fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

fn read<T>(lock: &RwLock<T>) -> RwLockReadGuard<'_, T> {
    lock.read().unwrap_or_else(PoisonError::into_inner)
}

fn write<T>(lock: &RwLock<T>) -> RwLockWriteGuard<'_, T> {
    lock.write().unwrap_or_else(PoisonError::into_inner)
}

impl Inner {
    pub fn registry_conn(&self) -> AppResult<MutexGuard<'_, Connection>> {
        Ok(lock(&self.registry))
    }

    pub fn transcribe_lock(&self) -> MutexGuard<'_, ()> {
        lock(&self.transcribe_gate)
    }

    fn try_transcribe_lock(&self, busy: impl FnOnce() -> String) -> AppResult<MutexGuard<'_, ()>> {
        match self.transcribe_gate.try_lock() {
            Ok(guard) => Ok(guard),
            Err(std::sync::TryLockError::Poisoned(poisoned)) => Ok(poisoned.into_inner()),
            Err(std::sync::TryLockError::WouldBlock) => Err(AppError::Validation(busy())),
        }
    }

    pub fn active_data(&self) -> AppResult<Arc<UserData>> {
        let data = match crate::caller::profile() {
            Some(profile) => self.runtime(&profile).map(|runtime| Arc::clone(&runtime.data)),
            None => read(&self.active).as_ref().map(Arc::clone),
        };
        data.ok_or_else(|| AppError::Validation(crate::t!("core.profile.select_user")))
    }

    pub fn active_profile_id(&self) -> AppResult<Option<String>> {
        Ok(match crate::caller::profile() {
            Some(profile) => self.runtime(&profile).map(|_| profile),
            None => read(&self.active).as_ref().map(|u| u.profile_id.clone()),
        })
    }

    pub fn screen_profile_id(&self) -> Option<String> {
        read(&self.active).as_ref().map(|u| u.profile_id.clone())
    }

    pub fn runtime(&self, profile_id: &str) -> Option<Arc<Runtime>> {
        read(&self.runtimes).get(profile_id).map(Arc::clone)
    }

    pub fn open_runtimes(&self) -> Vec<Arc<Runtime>> {
        let mut open: Vec<Arc<Runtime>> = read(&self.runtimes).values().map(Arc::clone).collect();
        open.sort_by(|a, b| a.data.profile_id.cmp(&b.data.profile_id));
        open
    }

    pub fn note_unseen(&self, profile_id: &str) {
        let count = {
            let mut unseen = lock(&self.unseen);
            let count = unseen.entry(profile_id.to_string()).or_default();
            *count += 1;
            *count
        };
        if cfg!(debug_assertions) {
            eprintln!("unseen notifications of {profile_id}: {count}");
        }
        self.profiles_event();
    }

    fn profiles_event(&self) {
        if let Some(app) = self.search.app() {
            crate::alerts::emit_global(&app, PROFILES_EVENT, ());
        }
    }

    pub fn unseen(&self, profile_id: &str) -> u32 {
        lock(&self.unseen).get(profile_id).copied().unwrap_or(0)
    }

    pub fn tools_for(&self, profile_id: &str) -> AppResult<crate::tools::Hub> {
        self.runtime(profile_id).map(|r| r.tools.clone()).ok_or_else(|| AppError::Validation(crate::t!("core.profile.select_user")))
    }

    pub fn active_tools(&self) -> AppResult<crate::tools::Hub> {
        let profile = self.active_profile_id()?.ok_or_else(|| AppError::Validation(crate::t!("core.profile.select_user")))?;
        self.tools_for(&profile)
    }

    pub fn list_profiles(&self) -> AppResult<Vec<Profile>> {
        let conn = self.registry_conn()?;
        profiles::list(&conn)
    }

    pub fn create_profile(&self, raw_name: &str, birth_date: &str, gender: profiles::Gender, password: &str, language: crate::i18n::Lang, now_ms: i64) -> AppResult<Profile> {
        let name = profiles::normalize_name(raw_name)?;
        crate::memory::validate_birth_date(birth_date)?;
        crate::vault::validate_password(password)?;
        if password == crate::vault::LEGACY_PASSWORD {
            return Err(AppError::Validation(crate::t!("core.state.public_temp_password")));
        }
        let id = uuid::Uuid::new_v4().simple().to_string();
        let vault = crate::vault::Vault::generate(&id);
        let sealed = vault.reseal(password)?;
        let identity = crate::identity::create(&vault)?;
        let conn = self.registry_conn()?;
        profiles::insert(
            &conn,
            &profiles::NewProfile { id: &id, display_name: &name, birth_date: Some(birth_date), created_at: now_ms, kdf: crate::vault::KDF, sealed: &sealed, language, gender, ancestors: &[], identity: &identity },
        )
    }

    pub fn unlock(&self, profile_id: &str, password: &str, now_ms: i64) -> AppResult<crate::vault::Vault> {
        let _serial = lock(&self.unlock_gate);
        let creds = {
            let conn = self.registry_conn()?;
            profiles::get(&conn, profile_id)?.ok_or_else(|| AppError::Validation(crate::t!("core.profile.not_found")))?;
            profiles::credentials(&conn, profile_id)?.ok_or_else(|| AppError::Internal(crate::t!("core.state.credentials_missing")))?
        };
        if let Some(until) = creds.locked_until.filter(|u| *u > now_ms) {
            return Err(AppError::Validation(profiles::lock_message(until, now_ms)));
        }
        match crate::vault::open(profile_id, password, &creds.kdf, &creds.sealed)? {
            Some(vault) => {
                let conn = self.registry_conn()?;
                profiles::clear_failures(&conn, profile_id)?;
                if !profiles::has_identity(&conn, profile_id)? {
                    profiles::store_identity(&conn, profile_id, &crate::identity::create(&vault)?)?;
                }
                if creds.kdf != crate::vault::KDF {
                    if let (Ok(sealed), Ok(Some(profile))) = (vault.reseal(password), profiles::get(&conn, profile_id)) {
                        profiles::store_credentials(&conn, profile_id, &sealed, profile.password_change_required)?;
                    }
                }
                Ok(vault)
            }
            None => {
                let conn = self.registry_conn()?;
                Err(AppError::Validation(profiles::record_failure(&conn, profile_id, now_ms)?))
            }
        }
    }

    pub fn change_password(&self, current: &str, next: &str, now_ms: i64) -> AppResult<Profile> {
        let pending = lock(&self.pending).clone();
        let profile_id = match self.active_profile_id()? {
            Some(id) => id,
            None => pending.clone().ok_or_else(|| AppError::Validation(crate::t!("core.profile.select_user")))?,
        };
        crate::vault::validate_password(next)?;
        if next == current {
            return Err(AppError::Validation(crate::t!("core.state.same_password")));
        }
        if next == crate::vault::LEGACY_PASSWORD {
            return Err(AppError::Validation(crate::t!("core.state.temp_password")));
        }
        let vault = self.unlock(&profile_id, current, now_ms)?;
        let sealed = vault.reseal(next)?;
        {
            let conn = self.registry_conn()?;
            profiles::store_credentials(&conn, &profile_id, &sealed, false)?;
        }
        if pending.as_deref() == Some(profile_id.as_str()) {
            *lock(&self.pending) = None;
            return self.sign_in(&profile_id, next, now_ms);
        }
        let conn = self.registry_conn()?;
        profiles::get(&conn, &profile_id)?.ok_or_else(|| AppError::Validation(crate::t!("core.profile.not_found")))
    }

    pub fn set_profile_language(&self, language: crate::i18n::Lang) -> AppResult<Profile> {
        let Some(profile_id) = self.active_profile_id()? else {
            return Err(AppError::Validation(crate::t!("core.profile.select_user")));
        };
        let conn = self.registry_conn()?;
        let previous = profiles::get(&conn, &profile_id)?.map(|p| p.language);
        profiles::set_language(&conn, &profile_id, language)?;
        crate::i18n::set(language);
        if let Some(runtime) = self.runtime(&profile_id) {
            runtime.set_lang(language);
        }
        self.search.set_profile_lang(&profile_id, language);
        if previous.as_deref() != Some(language.code()) {
            self.search.poke();
        }
        profiles::get(&conn, &profile_id)?.ok_or_else(|| AppError::Validation(crate::t!("core.profile.not_found")))
    }

    pub fn active_birth_date(&self) -> AppResult<Option<String>> {
        let Some(profile_id) = self.active_profile_id()? else {
            return Err(AppError::Validation(crate::t!("core.profile.select_user")));
        };
        let conn = self.registry_conn()?;
        Ok(profiles::get(&conn, &profile_id)?.and_then(|p| p.birth_date))
    }

    pub fn sign_in(&self, profile_id: &str, password: &str, now_ms: i64) -> AppResult<Profile> {
        let vault = self.unlock(profile_id, password, now_ms)?;
        let profile = {
            let conn = self.registry_conn()?;
            profiles::get(&conn, profile_id)?
                .ok_or_else(|| AppError::Validation(crate::t!("core.profile.not_found")))?
        };
        if profile.password_change_required {
            self.sign_out()?;
            *lock(&self.pending) = Some(profile_id.to_string());
            return Ok(profile);
        }
        *lock(&self.pending) = None;

        let mut slot = write(&self.active);
        if slot.as_ref().is_some_and(|current| current.profile_id == profile_id) {
            crate::i18n::set(crate::i18n::parse_or_default(&profile.language));
            return Ok(profile);
        }
        if slot.take().is_some() {
            self.leave_screen();
        }
        let runtime = self.runtime_or_open(&profile, vault, now_ms)?;
        crate::i18n::set(runtime.lang());
        lock(&self.unseen).remove(profile_id);
        *slot = Some(Arc::clone(&runtime.data));
        if let Some(app) = self.search.app() {
            crate::dna::store::kick(app, Arc::clone(&runtime.data));
        }
        self.search.set_active(Some(Arc::clone(&runtime.data)));
        Ok(Profile {
            last_signed_in_at: Some(now_ms),
            ..profile
        })
    }

    fn open_runtime(&self, profile: &Profile, vault: crate::vault::Vault, now_ms: i64) -> AppResult<Arc<Runtime>> {
        let profile_id = profile.id.as_str();
        let data = UserData::open(&self.users_root, profile_id, vault)?;
        data.sweep_orphan_photos()?;
        data.sweep_orphan_recordings()?;
        data.sweep_orphan_media()?;
        {
            let conn = self.registry_conn()?;
            profiles::touch_sign_in(&conn, profile_id, now_ms)?;
        }
        if let Ok(conn) = data.conn() {
            crate::noted::kept("chat_recover_streaming", crate::chat::store::recover_streaming(&conn));
        }
        let _ = crate::chat::adopt_legacy(&data);
        let _ = crate::chat::adopt_media(&data);
        crate::chat::clear_staging(&data, None);
        if let Ok(conn) = data.conn() {
            let _ = crate::agent::artifacts::mirror_all(&data, &conn);
            let _ = crate::post::capture::carry_over(&conn, crate::tools::registry::agent_memory_enabled(&data), now_ms);
            let _ = crate::agent::drawings::sweep_orphan_files(&data, &conn);
            let _ = crate::agent::songs::sweep_orphan_files(&data, &conn);
            let _ = crate::tools::computer::checkpoints::sweep_held(&data, &conn);
            let _ = crate::agent::sweep_orphan_files(&data, &conn);
            for scope in [crate::perception::store::Scope::Engram, crate::perception::store::Scope::Agent] {
                let _ = crate::perception::store::sweep(&data, &conn, scope);
            }
        }
        crate::dna::store::sweep(&data);
        if let Ok(conn) = data.conn() {
            let _ = crate::dna::store::requeue_stale(&conn);
        }
        let lang = crate::i18n::parse_or_default(&profile.language);
        let data = Arc::new(data);
        let tools = self.tools.fork(&data);
        let runtime = Arc::new(Runtime::new(data, lang, tools));
        write(&self.runtimes).insert(profile_id.to_string(), Arc::clone(&runtime));
        self.search.open_profile(Arc::clone(&runtime.data), lang);
        crate::desktop::awake::nudge();
        crate::mobile::profile_opened(profile_id);
        self.profiles_event();
        Ok(runtime)
    }

    pub fn open_in_background(&self, profile_id: &str, password: &str, now_ms: i64) -> AppResult<Arc<Runtime>> {
        let vault = self.unlock(profile_id, password, now_ms)?;
        let profile = {
            let conn = self.registry_conn()?;
            profiles::get(&conn, profile_id)?.ok_or_else(|| AppError::Validation(crate::t!("core.profile.not_found")))?
        };
        if profile.password_change_required {
            return Err(AppError::Validation(crate::t!("core.mobile.password_change_on_desktop")));
        }
        self.runtime_or_open(&profile, vault, now_ms)
    }

    fn runtime_or_open(&self, profile: &Profile, vault: crate::vault::Vault, now_ms: i64) -> AppResult<Arc<Runtime>> {
        let _opening = lock(&self.opening);
        match self.runtime(&profile.id) {
            Some(open) => Ok(open),
            None => self.open_runtime(profile, vault, now_ms),
        }
    }

    fn close_runtime(&self, profile_id: &str) {
        let _opening = lock(&self.opening);
        crate::desktop::awake::nudge();
        self.release_profile_work(profile_id);
        if let Some(runtime) = write(&self.runtimes).remove(profile_id) {
            runtime.tools.reset();
        }
        self.triggers.reset(profile_id);
        self.experiences.stop(profile_id);
        self.engrave.stop(profile_id);
        crate::dna::store::stop(&self.dna_engine, profile_id);
        self.search.close_profile(profile_id);
        crate::mobile::profile_closed(profile_id);
        self.profiles_event();
    }

    pub fn sign_out(&self) -> AppResult<()> {
        *lock(&self.pending) = None;
        let mut slot = write(&self.active);
        if slot.take().is_some() {
            self.leave_screen();
        }
        self.search.set_active(None);
        Ok(())
    }

    pub fn lock_profile(&self) -> AppResult<()> {
        if let Some(profile) = crate::caller::profile() {
            let _gate = self.try_transcribe_lock(|| crate::t!("core.state.busy_lock"))?;
            let mut slot = write(&self.active);
            if slot.as_ref().is_some_and(|current| current.profile_id == profile) {
                slot.take();
                self.leave_screen();
                self.search.set_active(None);
            }
            drop(slot);
            self.close_runtime(&profile);
            return Ok(());
        }
        *lock(&self.pending) = None;
        let _gate = self.try_transcribe_lock(|| crate::t!("core.state.busy_lock"))?;
        let mut slot = write(&self.active);
        let Some(current) = slot.take() else { return Ok(()) };
        self.leave_screen();
        self.close_runtime(&current.profile_id);
        self.search.set_active(None);
        Ok(())
    }

    pub fn lock_all(&self) {
        *lock(&self.pending) = None;
        let mut slot = write(&self.active);
        if slot.take().is_some() {
            self.leave_screen();
        }
        for runtime in self.open_runtimes() {
            self.close_runtime(&runtime.data.profile_id);
        }
        self.search.set_active(None);
    }

    pub fn shut_down(&self) {
        self.stop_all();
        self.search.shutdown();
    }

    fn stop_all(&self) {
        self.voice_engine.shutdown();
        self.face_engine.shutdown();
        self.talk_engine.shutdown();
        self.body_engine.shutdown();
        self.dna_engine.shutdown();
        self.image_engine.shutdown();
        self.music_engine.shutdown();
        self.perception_engine.shutdown();
        self.lock_all();
        self.engrave.stop_all();
        self.serve.stop();
        self.chat.stop_all();
        self.chat.claude_login.cancel();
        self.chat.codex_login.cancel();
        self.chat.grok_login.cancel();
        match self.list_profiles() {
            Ok(profiles) => profiles.iter().for_each(|p| crate::tools::running::cancel_profile(&p.id)),
            Err(_) => crate::tools::running::cancel_all(),
        }
        crate::tools::hook::wait_all(crate::tools::hook::drain_time());
    }

    #[cfg(test)]
    pub fn release_files(&self) {
        self.stop_all();
        self.search.close_down();
        crate::collective::wait_stopped(None, std::time::Duration::from_secs(10));
        if let Ok(memory) = Connection::open_in_memory() {
            *lock(&self.registry) = memory;
        }
    }

    fn leave_screen(&self) {
        self.chat.claude_login.cancel();
        self.chat.codex_login.cancel();
        self.chat.grok_login.cancel();
        *lock(&self.media_pick) = None;
        *lock(&self.vcard_import) = None;
    }

    fn release_profile_work(&self, profile_id: &str) {
        crate::collective::cancel(profile_id);
        crate::collective::online::stop(profile_id);
        self.serve.stop_profile(profile_id);
        self.chat.stop_profile(profile_id);
        let chat = Arc::clone(&self.chat);
        let profile = profile_id.to_string();
        tauri::async_runtime::spawn(async move { chat.gateway.stop_profile(&profile).await });
    }

    pub fn delete_profile(&self, profile_id: &str, password: &str, now_ms: i64) -> AppResult<()> {
        self.unlock(profile_id, password, now_ms)?;
        self.erase_profile(profile_id)
    }

    pub fn erase_profile(&self, profile_id: &str) -> AppResult<()> {
        let _gate = self.try_transcribe_lock(|| crate::t!("core.state.busy_delete"))?;
        let user_root = self.users_root.join(profile_id);
        let engines = rusqlite::Connection::open_with_flags(user_root.join("blackshard.db"), rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
            .ok()
            .and_then(|c| crate::chat::store::all_engine_sessions(&c).ok())
            .unwrap_or_default();
        let workdir = user_root.join("chat").join("workspace");
        for dir in crate::chat::engine::legacy_claude_transcripts(&workdir) {
            let _ = std::fs::remove_dir_all(dir);
        }
        let shared = rusqlite::Connection::open_with_flags(user_root.join("blackshard.db"), rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
            .ok()
            .and_then(|c| crate::db::get_setting(&c, "computer").ok().flatten())
            .map(|raw| crate::tools::computer::parse(Some(&raw)).workspace());
        tauri::async_runtime::spawn(crate::chat::engine::forget(engines, [Some(workdir), shared].into_iter().flatten().collect(), crate::chat::engine::Home::at(user_root.join("engines"))));
        {
            let mut pending = lock(&self.pending);
            if pending.as_deref() == Some(profile_id) {
                *pending = None;
            }
        }
        let mut slot = write(&self.active);
        if slot.as_ref().map(|u| u.profile_id.as_str()) == Some(profile_id) {
            *slot = None;
            self.leave_screen();
            self.search.set_active(None);
        }
        if self.runtime(profile_id).is_some() {
            self.close_runtime(profile_id);
        }
        drop(slot);
        crate::collective::cancel(profile_id);
        crate::collective::wait_stopped(Some(profile_id), std::time::Duration::from_secs(10));
        let mut removed = UserData::remove_all(&self.users_root, profile_id);
        for _ in 0..20 {
            if removed.is_ok() {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(250));
            removed = UserData::remove_all(&self.users_root, profile_id);
        }
        removed?;
        {
            let conn = self.registry_conn()?;
            crate::collective::keys::forget(&conn, profile_id)?;
            crate::mobile::forget_profile(&conn, profile_id);
            profiles::delete(&conn, profile_id)?;
        }
        self.search.profiles_changed();
        Ok(())
    }

    pub fn whisper_context(&self) -> AppResult<Arc<WhisperContext>> {
        let mut slot = lock(&self.whisper);
        *lock(&self.whisper_used) = std::time::Instant::now();
        if let Some(ctx) = slot.as_ref() {
            return Ok(Arc::clone(ctx));
        }
        let status = model::status(&self.models_dir);
        if !status.ready {
            return Err(AppError::Model(crate::t!("core.state.model_missing")));
        }
        let ctx = Arc::new(crate::transcribe::load(&model::model_path(&self.models_dir))?);
        *slot = Some(Arc::clone(&ctx));
        Ok(ctx)
    }
}

impl AppState {
    pub fn open(data_dir: PathBuf) -> AppResult<Self> {
        let users_root = data_dir.join("users");
        crate::engram::sweep_temp(&users_root);
        let models_dir = data_dir.join("models");
        std::fs::create_dir_all(&users_root)?;
        std::fs::create_dir_all(&models_dir)?;
        let retired = models_dir.clone();
        std::thread::spawn(move || crate::voice::remove_retired(&retired));
        let registry = profiles::open(&data_dir.join("profiles.db"))?;
        let state = Self {
            inner: Arc::new(Inner {
                registry: Mutex::new(registry),
                users_root,
                models_dir,
                active: RwLock::new(None),
                runtimes: RwLock::new(HashMap::new()),
                unseen: Mutex::new(HashMap::new()),
                whisper: Mutex::new(None),
                whisper_used: Mutex::new(std::time::Instant::now()),
                transcribe_gate: Mutex::new(()),
                unlock_gate: Mutex::new(()),
                opening: Mutex::new(()),
                pending: Mutex::new(None),
                downloading: AtomicBool::new(false),
                voice_installing: AtomicBool::new(false),
                voice_engine: crate::tts_engine::Engine::new(),
                face_engine: crate::face::engine(),
                talk_engine: crate::talk::engine(),
                talk_run: std::sync::atomic::AtomicU64::new(0),
                talk_job: Mutex::new(()),
                face_installing: AtomicBool::new(false),
                body_engine: crate::body::engine(),
                body_installing: AtomicBool::new(false),
                body_transfer: Arc::default(),
                dna_engine: crate::dna::engine(),
                dna_installing: AtomicBool::new(false),
                dna_transfer: Arc::default(),
                image_engine: crate::imagegen::engine(),
                image_installing: AtomicBool::new(false),
                image_transfer: Arc::default(),
                music_engine: crate::musicgen::engine(),
                music_installing: AtomicBool::new(false),
                music_transfer: Arc::default(),
                perception_engine: crate::perception::engine(),
                perception_installing: AtomicBool::new(false),
                perception_transfer: Arc::default(),
                vcard_import: std::sync::Mutex::new(None),
                media_pick: std::sync::Mutex::new(None),
                speech_transfer: Arc::default(),
                voice_transfer: Arc::default(),
                face_transfer: Arc::default(),
                search: crate::search::Service::default(),
                chat: Arc::new(crate::chat::Chat::default()),
                engrave: crate::engrave::Engraver::default(),
                tools: crate::tools::Hub::default(),
                experiences: crate::experience::Worker::default(),
                serve: crate::serve::Server::default(),
                summaries: crate::agent::summary::Summarizer::default(),
                triggers: crate::agent::triggers::Runner::default(),
            }),
        };
        let weak = Arc::downgrade(&state.inner);
        std::thread::spawn(move || loop {
            std::thread::sleep(WHISPER_CHECK);
            let Some(inner) = weak.upgrade() else { break };
            if lock(&inner.whisper_used).elapsed() >= WHISPER_IDLE {
                let mut slot = lock(&inner.whisper);
                if slot.as_ref().is_some_and(|ctx| Arc::strong_count(ctx) == 1) {
                    *slot = None;
                }
            }
        });
        Ok(state)
    }

    pub fn clone_inner(&self) -> Arc<Inner> {
        Arc::clone(&self.inner)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    mod integration {
        use super::*;

        #[test]
        fn a_profile_without_an_identity_gets_one_the_next_time_it_is_unlocked() {
            let dir = crate::testing::TempDir::new("state-identity");
            let state = AppState::open(dir.path().to_path_buf()).unwrap();
            let ali = state.create_profile("Ali", "1990-01-01", crate::profiles::Gender::Male, "gizli-sifre-1", crate::i18n::Lang::Tr, 1).unwrap();
            let public = || state.registry_conn().unwrap().query_row("SELECT identity_public FROM profiles WHERE id = ?1", [&ali.id], |r| r.get::<_, Option<Vec<u8>>>(0)).unwrap();
            let born = public().expect("a new profile is born with its key pair");
            state.registry_conn().unwrap().execute("UPDATE profiles SET identity_public = NULL, identity_nonce = NULL, identity_secret = NULL WHERE id = ?1", [&ali.id]).unwrap();
            assert!(state.unlock(&ali.id, "yanlis-sifre-9", 2).is_err());
            assert!(public().is_none(), "a wrong password creates nothing");
            state.unlock(&ali.id, "gizli-sifre-1", 3).unwrap();
            let later = public().expect("the key pair is created at unlock");
            assert_ne!(later, born);
            state.unlock(&ali.id, "gizli-sifre-1", 4).unwrap();
            assert_eq!(public(), Some(later), "an existing key pair is never replaced");
        }

        #[test]
        fn a_sync_that_finishes_after_its_profile_was_deleted_writes_nothing_back() {
            let dir = crate::testing::TempDir::new("state-erased-sync");
            let state = AppState::open(dir.path().to_path_buf()).unwrap();
            let ali = state.create_profile("Ali", "1990-01-01", crate::profiles::Gender::Male, "gizli-sifre-1", crate::i18n::Lang::Tr, 1).unwrap();
            state.sign_in(&ali.id, "gizli-sifre-1", 2).unwrap();
            crate::collective::save(&state, &ali.id, &crate::collective::Local::default()).unwrap();
            assert!(crate::collective::local_dir(&state, &ali.id).join("state.json").is_file());
            state.erase_profile(&ali.id).unwrap();
            crate::collective::save(&state, &ali.id, &crate::collective::Local::default()).unwrap();
            assert!(!dir.join("users").join(&ali.id).exists(), "a deleted profile's folder is not created again");
        }

        #[test]
        fn users_are_isolated_and_deletion_removes_data() {
            let dir = crate::testing::TempDir::new("state-users");
            let state = AppState::open(dir.path().to_path_buf()).unwrap();

            assert!(state.active_data().is_err(), "oturum yokken veri erişimi kapalı olmalı");

            assert!(state.create_profile("Ali", "1990-01-01", crate::profiles::Gender::Female, "kisa", crate::i18n::Lang::Tr, 1).is_err(), "kısa şifre reddedilmeli");
            let ali = state.create_profile("Ali", "1990-01-01", crate::profiles::Gender::Male, "gizli-sifre-1", crate::i18n::Lang::Tr, 1).unwrap();
            assert_eq!(ali.gender, crate::profiles::Gender::Male);
            crate::profiles::set_gender(&state.registry_conn().unwrap(), &ali.id, crate::profiles::Gender::Other).unwrap();
            assert_eq!(crate::profiles::get(&state.registry_conn().unwrap(), &ali.id).unwrap().unwrap().gender, crate::profiles::Gender::Other, "the gender can be changed later");
            assert!(crate::profiles::Gender::require("").is_err() && crate::profiles::Gender::require("unknown").is_err(), "a gender must be chosen");
            let ayse = state.create_profile("  Ayşe ", "1995-05-05", crate::profiles::Gender::Female, "ayşenin-şifresi", crate::i18n::Lang::Tr, 2).unwrap();
            assert_eq!(ayse.display_name, "Ayşe", "ad kırpılmalı");
            assert!(state.create_profile("ali", "1990-01-01", crate::profiles::Gender::Female, "gizli-sifre-1", crate::i18n::Lang::Tr, 3).is_err(), "büyük/küçük harf farkı aynı ad sayılmalı");
            assert!(state.create_profile("   ", "1990-01-01", crate::profiles::Gender::Female, "gizli-sifre-1", crate::i18n::Lang::Tr, 3).is_err());
            assert!(state.create_profile("Zeynep", "", crate::profiles::Gender::Female, "gizli-sifre-1", crate::i18n::Lang::Tr, 3).is_err(), "doğum tarihi zorunlu");

            assert!(state.sign_in(&ali.id, "ayşenin-şifresi", 5).is_err(), "başkasının şifresiyle girilmemeli");
            assert!(state.active_data().is_err());
            state.sign_in(&ali.id, "gizli-sifre-1", 10).unwrap();
            {
                let data = state.active_data().unwrap();
                let conn = data.conn().unwrap();
                db::upsert_recording(&conn, "C01-001", "a.wav", 1000, 1).unwrap();
            }
            state.sign_out().unwrap();
            assert!(state.active_data().is_err());

            state.sign_in(&ayse.id, "ayşenin-şifresi", 20).unwrap();
            {
                let data = state.active_data().unwrap();
                let conn = data.conn().unwrap();
                assert!(db::list_answers(&conn).unwrap().is_empty(), "Ali'nin verisi Ayşe'ye sızdı");
            }
            state.sign_out().unwrap();

            state.sign_in(&ayse.id, "ayşenin-şifresi", 24).unwrap();
            assert!(state.change_password("yanlis-sifre", "yeni-sifre-99", 25).is_err());
            state.change_password("ayşenin-şifresi", "yeni-sifre-99", 26).unwrap();
            state.sign_out().unwrap();
            assert!(state.sign_in(&ayse.id, "ayşenin-şifresi", 27).is_err(), "eski şifre geçersiz olmalı");
            state.sign_in(&ayse.id, "yeni-sifre-99", 28).unwrap();
            state.sign_out().unwrap();

            state.sign_in(&ali.id, "gizli-sifre-1", 30).unwrap();
            {
                let data = state.active_data().unwrap();
                let conn = data.conn().unwrap();
                assert_eq!(db::list_answers(&conn).unwrap().len(), 1, "çıkıştan sonra veri kayboldu");
            }

            assert!(state.delete_profile(&ayse.id, "gizli-sifre-1", 31).is_err(), "silme için kendi şifresi gerekmeli");
            state.delete_profile(&ayse.id, "yeni-sifre-99", 32).unwrap();
            assert!(!dir.join("users").join(&ayse.id).exists());
            assert!(state.list_profiles().unwrap().iter().all(|p| p.id != ayse.id));
            assert_eq!(state.active_profile_id().unwrap().as_deref(), Some(ali.id.as_str()));

            for i in 0..5 {
                assert!(state.delete_profile(&ali.id, "hatali-sifre", 40 + i).is_err());
            }
            let locked = crate::i18n::within(crate::i18n::Lang::Tr, || state.delete_profile(&ali.id, "gizli-sifre-1", 50).unwrap_err().to_string());
            assert!(locked.contains("Çok fazla hatalı deneme"), "{locked}");
            state.delete_profile(&ali.id, "gizli-sifre-1", 50 + 31_000).unwrap();
            assert!(state.active_profile_id().unwrap().is_none());

        }

        #[test]
        fn profiles_keep_running_in_the_background_until_they_are_locked_and_then_leave_no_key_in_memory() {
            let dir = crate::testing::TempDir::new("state-runtime");
            let state = AppState::open(dir.path().to_path_buf()).unwrap();
            let ali = state.create_profile("Ali", "1990-01-01", crate::profiles::Gender::Male, "gizli-sifre-1", crate::i18n::Lang::Tr, 1).unwrap();
            let ayse = state.create_profile("Ayşe", "1995-05-05", crate::profiles::Gender::Female, "ayşenin-şifresi", crate::i18n::Lang::Tr, 2).unwrap();

            state.sign_in(&ali.id, "gizli-sifre-1", 10).unwrap();
            let runtime = state.runtime(&ali.id).expect("signing in opens the profile's runtime");
            assert_eq!((runtime.data.profile_id.as_str(), runtime.lang()), (ali.id.as_str(), crate::i18n::Lang::Tr));
            runtime.set_lang(crate::i18n::Lang::En);
            assert_eq!(runtime.lang(), crate::i18n::Lang::En, "the runtime keeps the profile's own language");
            runtime.set_lang(crate::i18n::Lang::Tr);
            let ali_data = Arc::downgrade(&runtime.data);
            drop(runtime);

            assert!(state.sign_in(&ayse.id, "yanlis-sifre", 15).is_err(), "switching to another profile needs its password");
            state.sign_in(&ayse.id, "ayşenin-şifresi", 20).unwrap();
            assert!(state.runtime(&ali.id).is_some() && ali_data.upgrade().is_some(), "switching leaves the previous profile running");
            assert_eq!(state.active_profile_id().unwrap().as_deref(), Some(ayse.id.as_str()));
            state.note_unseen(&ali.id);
            state.note_unseen(&ali.id);
            assert_eq!((state.unseen(&ali.id), state.unseen(&ayse.id)), (2, 0), "notifications of a profile that is not on screen are counted for it");

            state.sign_out().unwrap();
            assert!(state.runtime(&ayse.id).is_some() && state.active_profile_id().unwrap().is_none(), "leaving the screen keeps the profile running");
            assert!(state.sign_in(&ali.id, "yanlis-sifre", 25).is_err(), "a profile running in the background still needs its password on screen");
            state.sign_in(&ali.id, "gizli-sifre-1", 30).unwrap();
            assert!(ali_data.upgrade().is_some(), "coming back uses the same runtime");
            assert_eq!(state.unseen(&ali.id), 0, "entering the profile clears its count");

            state.lock_profile().unwrap();
            assert!(state.runtime(&ali.id).is_none() && ali_data.upgrade().is_none(), "locking leaves no copy of the profile's data, and so of its key");
            assert!(state.runtime(&ayse.id).is_some() && state.active_profile_id().unwrap().is_none(), "and touches no other profile");
            let ayse_data = Arc::downgrade(&state.runtime(&ayse.id).unwrap().data);
            state.lock_all();
            assert!(state.open_runtimes().is_empty() && ayse_data.upgrade().is_none(), "quitting locks every profile");
        }

        #[test]
        fn a_phone_opens_another_profile_only_with_its_password_and_sees_that_profile_while_the_desktop_keeps_its_own() {
            let dir = crate::testing::TempDir::new("state-phone-switch");
            let state = AppState::open(dir.path().to_path_buf()).unwrap();
            let venera = state.create_profile("Venera", "1990-01-01", crate::profiles::Gender::Female, "veneranin-sifresi", crate::i18n::Lang::Tr, 1).unwrap();
            let ege = state.create_profile("Ege", "1991-01-01", crate::profiles::Gender::Male, "egenin-sifresi-1", crate::i18n::Lang::Tr, 2).unwrap();
            state.sign_in(&venera.id, "veneranin-sifresi", 10).unwrap();

            assert!(state.open_in_background(&ege.id, "veneranin-sifresi", 20).is_err(), "another profile's password never opens a locked profile");
            assert!(state.runtime(&ege.id).is_none());
            state.open_in_background(&ege.id, "egenin-sifresi-1", 30).unwrap();

            let rt = tokio::runtime::Builder::new_current_thread().build().unwrap();
            let seen = |profile: &str| rt.block_on(crate::caller::on_behalf_of(Some(profile.to_string()), async { (state.active_profile_id().unwrap(), state.active_data().unwrap().profile_id.clone()) }));
            assert_eq!(seen(&ege.id), (Some(ege.id.clone()), ege.id.clone()), "the phone in Ege is served Ege's profile and data");
            assert_eq!(state.active_profile_id().unwrap().as_deref(), Some(venera.id.as_str()), "the desktop screen stays on Venera");
            assert!(state.runtime(&venera.id).is_some(), "opening Ege for the phone does not lock Venera");
        }

        #[test]
        fn forced_password_change_blocks_activation() {
            let dir = crate::testing::TempDir::new("state-forced");
            let state = AppState::open(dir.path().to_path_buf()).unwrap();
            let p = state.create_profile("Eski", "1980-01-01", crate::profiles::Gender::Female, "gecici-sifre-1", crate::i18n::Lang::Tr, 1).unwrap();
            state.registry_conn().unwrap().execute("UPDATE profiles SET password_change_required = 1 WHERE id = ?1", [&p.id]).unwrap();
            let signed = state.sign_in(&p.id, "gecici-sifre-1", 2).unwrap();
            assert!(signed.password_change_required);
            assert!(state.active_data().is_err(), "şifre değişmeden profil etkinleşmemeli");
            assert!(state.create_profile("Yeni", "1990-01-01", crate::profiles::Gender::Female, crate::vault::LEGACY_PASSWORD, crate::i18n::Lang::Tr, 3).is_err());
            let changed = state.change_password("gecici-sifre-1", "kalici-sifre-2", 4).unwrap();
            assert!(!changed.password_change_required);
            assert!(state.active_data().is_ok());
            state.sign_out().unwrap();
            assert!(state.sign_in(&p.id, "gecici-sifre-1", 5).is_err());
        }

        #[test]
        fn a_phone_locks_only_its_own_profile_and_an_erased_background_profile_leaves_nothing() {
            let signed = crate::testdir::Signed::new("state-phone");
            let state = &signed.state;
            let other = signed.another("Mert", "mertin-sifresi-1");
            state.open_in_background(&other, "mertin-sifresi-1", 5).unwrap();
            assert!(state.open_in_background(&other, "yanlis-sifre-9", 6).is_err());
            let rt = tokio::runtime::Builder::new_current_thread().build().unwrap();
            rt.block_on(crate::caller::on_behalf_of(Some(other.clone()), async { state.lock_profile().unwrap() }));
            assert!(state.runtime(&other).is_none(), "the phone's profile is locked");
            assert_eq!(state.active_profile_id().unwrap().as_deref(), Some(signed.id.as_str()), "the desktop keeps its own profile");
            state.open_in_background(&other, "mertin-sifresi-1", 7).unwrap();
            assert!(rt.block_on(crate::caller::on_behalf_of(Some(other.clone()), async { state.tools_for(&other).is_ok() && state.active_tools().is_ok() })), "the phone gets its own profile's tools");
            let folder = state.users_root.join(&other);
            assert!(folder.is_dir());
            state.erase_profile(&other).unwrap();
            assert!(!folder.exists() && state.runtime(&other).is_none() && state.list_profiles().unwrap().iter().all(|p| p.id != other));
            assert!(state.tools_for(&other).is_err());
            assert!(state.whisper_context().is_err(), "no speech model is installed in a fresh folder");
            let english = state.set_profile_language(crate::i18n::Lang::En).unwrap();
            assert_eq!((english.language.as_str(), state.runtime(&signed.id).unwrap().lang()), ("en", crate::i18n::Lang::En));
            assert_eq!(crate::i18n::interface(), crate::i18n::Lang::En);
            assert_eq!(state.active_birth_date().unwrap().as_deref(), Some("1980-01-01"));
            assert_eq!(state.screen_profile_id().as_deref(), Some(signed.id.as_str()));
            state.sign_out().unwrap();
            assert!(state.set_profile_language(crate::i18n::Lang::Tr).is_err() && state.active_birth_date().is_err());
            assert!(state.change_password(crate::testdir::PASSWORD, "yeni-sifre-77", 9).is_err(), "nobody is signed in");
        }

        #[test]
        fn a_corrupt_registry_is_refused_and_a_password_change_checks_its_rules_first() {
            let dir = crate::testdir::TempDir::new("state-corrupt");
            std::fs::write(dir.join("profiles.db"), vec![0x42u8; 4096]).unwrap();
            assert!(AppState::open(dir.path().to_path_buf()).is_err(), "a damaged profile list is an error, not a panic");
            let signed = crate::testdir::Signed::new("state-rules");
            let state = &signed.state;
            assert!(state.change_password(crate::testdir::PASSWORD, "kisa", 3).is_err());
            assert!(state.change_password(crate::testdir::PASSWORD, crate::testdir::PASSWORD, 3).is_err(), "the same password is not a change");
            assert!(state.change_password(crate::testdir::PASSWORD, crate::vault::LEGACY_PASSWORD, 3).is_err());
            let changed = state.change_password(crate::testdir::PASSWORD, "yepyeni-sifre-1", 4).unwrap();
            assert!(!changed.password_change_required);
            state.lock_all();
            assert!(state.sign_in(&signed.id, "yepyeni-sifre-1", 5).is_ok());
        }

    }
}
