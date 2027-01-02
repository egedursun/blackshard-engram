pub mod cards;
pub mod chunks;
pub mod discovery;
pub mod client;
pub mod keys;
pub mod letters;
pub mod online;
pub mod open;
pub mod payouts;
pub mod presence;
pub mod ratings;
pub mod recovery;
pub mod server_setting;
pub mod setup;
pub mod sync;
pub mod talk;
pub mod threads;
pub mod turns;
pub mod incoming;
pub mod outgoing;
pub mod pane;
pub mod work;
pub mod offers;
pub mod rooms;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod offer_tests;
#[cfg(test)]
mod key_tests;
#[cfg(test)]
mod room_tests;
#[cfg(test)]
pub mod testkit;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use crate::error::AppResult;
use crate::state::AppState;

pub const LOCAL_DIR: &str = "sync";
pub const SYNC_EVENT: &str = "collective://sync";
pub const SYNC_EVERY_MS: i64 = crate::rules::LOCAL.sync_every_ms();
pub const MANIFEST_FORMAT: u16 = 1;

pub fn changed_in(data: &crate::user_data::UserData, sessions: &[&str]) {
    let Ok(conn) = data.conn() else { return };
    let mut told: Vec<&str> = Vec::new();
    for session in sessions.iter().copied().filter(|s| !s.is_empty()) {
        if !told.contains(&session) && crate::serve::store::chat_owner(&conn, session).is_some() && crate::serve::surface::engram_chat(&conn, session) {
            crate::serve::feed::collective_changed(&data.profile_id, session);
            told.push(session);
        }
    }
}

pub fn random<const N: usize>() -> [u8; N] {
    use chacha20poly1305::aead::{rand_core::RngCore, OsRng};
    let mut out = [0u8; N];
    OsRng.fill_bytes(&mut out);
    out
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Note {
    RemoteDeleted,
    AncestorDeleted,
    Expired,
    KeyNotEntered,
    Removed,
    BalanceOut,
    ReservationShort,
    KeyRotated,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct Local {
    pub started: bool,
    pub last_sync_at: Option<i64>,
    pub generation: u64,
    pub bytes: u64,
    pub note: Option<Note>,
    pub last_error: Option<String>,
    pub interrupted: bool,
    #[serde(default)]
    pub specters_pending: bool,
    #[serde(default)]
    pub profile_pending: bool,
    #[serde(default)]
    pub specters_off: bool,
    #[serde(default)]
    pub profile_sent: bool,
    #[serde(default)]
    pub model_sent: Option<String>,
    #[serde(default)]
    pub blocks_pending: bool,
    #[serde(default)]
    pub limits_pending: bool,
    #[serde(default)]
    pub admin_locks: Vec<collective_protocol::api::SpecterLock>,
    #[serde(default)]
    pub suspension: Option<collective_protocol::api::Suspension>,
    #[serde(default)]
    pub dropped_pending: Vec<DroppedConversation>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DroppedConversation {
    pub peer: String,
    pub conversation: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Piece {
    pub id: String,
    pub size: u64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct ManifestEntry {
    pub name: String,
    #[serde(default)]
    pub dir: bool,
    #[serde(default)]
    pub pieces: Vec<Piece>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Manifest {
    pub format: u16,
    pub app_version: String,
    pub db_version: i64,
    pub synced_at: i64,
    pub profile_id: String,
    pub name: String,
    pub birth_date: Option<String>,
    pub created_at: i64,
    pub language: String,
    pub gender: String,
    pub ancestors: Vec<String>,
    pub bytes: u64,
    pub entries: Vec<ManifestEntry>,
}

#[derive(Serialize, Clone, Copy, Debug)]
#[serde(rename_all = "camelCase")]
pub struct BalanceView {
    pub balance_micro: i64,
    pub reserved_micro: i64,
    pub available_micro: i64,
    pub copies: u64,
    pub bytes: u64,
    pub index_bytes: u64,
    pub purchased_micro: i64,
    pub withdrawable_micro: i64,
    pub blocked_micro: i64,
    pub next_release_at: Option<i64>,
    pub next_release_micro: i64,
    pub gift_micro: i64,
    pub gift_reserved_micro: i64,
}

#[derive(Serialize, Clone, Copy, Debug)]
#[serde(rename_all = "camelCase")]
pub struct GiftView {
    pub credits_micro: i64,
    pub balance: BalanceView,
}

impl From<collective_protocol::gifts::GiftRedeemed> for GiftView {
    fn from(g: collective_protocol::gifts::GiftRedeemed) -> Self {
        Self { credits_micro: g.credits_micro, balance: g.balance.into() }
    }
}

impl From<collective_protocol::api::Balance> for BalanceView {
    fn from(b: collective_protocol::api::Balance) -> Self {
        Self {
            balance_micro: b.balance_micro,
            reserved_micro: b.reserved_micro,
            available_micro: b.available_micro,
            copies: b.copies,
            bytes: b.bytes,
            index_bytes: b.index_bytes,
            purchased_micro: b.purchased_micro,
            withdrawable_micro: b.withdrawable_micro,
            blocked_micro: b.blocked_micro,
            next_release_at: b.next_release_at,
            next_release_micro: b.next_release_micro,
            gift_micro: b.gift_micro,
            gift_reserved_micro: b.gift_reserved_micro,
        }
    }
}

#[derive(Serialize, Clone, Copy, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PricesView {
    pub storage_month_micro_per_gb: i64,
    pub server_share_month_micro: i64,
    pub traffic_micro_per_gb: i64,
    pub reservation_micro_per_gb: i64,
    pub index_month_micro_per_gb: i64,
    pub index_reservation_micro_per_gb: i64,
    pub index_disk_ppm: i64,
}

impl From<collective_protocol::api::Prices> for PricesView {
    fn from(p: collective_protocol::api::Prices) -> Self {
        Self {
            storage_month_micro_per_gb: p.storage_month_micro_per_gb,
            server_share_month_micro: p.server_share_month_micro,
            traffic_micro_per_gb: p.traffic_micro_per_gb,
            reservation_micro_per_gb: p.reservation_micro_per_gb,
            index_month_micro_per_gb: p.index_month_micro_per_gb,
            index_reservation_micro_per_gb: p.index_reservation_micro_per_gb,
            index_disk_ppm: p.index_disk_ppm,
        }
    }
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PackageView {
    pub id: String,
    pub credits: i64,
    pub price_cents: i64,
    pub currency: String,
}

impl From<collective_protocol::api::Package> for PackageView {
    fn from(p: collective_protocol::api::Package) -> Self {
        Self { id: p.id, credits: p.credits, price_cents: p.price_cents, currency: p.currency }
    }
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PackagesView {
    pub packages: Vec<PackageView>,
    pub checkout: collective_protocol::api::Checkout,
    pub custom_amounts: bool,
}

impl From<collective_protocol::api::Packages> for PackagesView {
    fn from(p: collective_protocol::api::Packages) -> Self {
        Self { packages: p.packages.into_iter().map(Into::into).collect(), checkout: p.checkout, custom_amounts: p.custom_amounts }
    }
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PurchaseView {
    pub id: String,
    pub status: collective_protocol::api::PurchaseStatus,
    pub package: PackageView,
    pub checkout_url: Option<String>,
    pub declined: Option<collective_protocol::api::Decline>,
}

impl From<collective_protocol::api::Purchase> for PurchaseView {
    fn from(p: collective_protocol::api::Purchase) -> Self {
        Self { id: p.id, status: p.status, package: p.package.into(), checkout_url: p.checkout_url, declined: p.declined }
    }
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LedgerItem {
    pub at: i64,
    pub kind: collective_protocol::api::LedgerKind,
    pub amount_micro: i64,
    pub copy: Option<String>,
    pub offer: Option<String>,
    pub person: Option<String>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LedgerView {
    pub items: Vec<LedgerItem>,
    pub next_offset: Option<u64>,
    pub total: u64,
    pub page_size: u64,
}

impl From<collective_protocol::api::LedgerPage> for LedgerView {
    fn from(page: collective_protocol::api::LedgerPage) -> Self {
        Self { items: page.items.into_iter().map(|e| LedgerItem { at: e.at, kind: e.kind, amount_micro: e.amount_micro, copy: e.copy, offer: e.offer, person: None }).collect(), next_offset: page.next_offset, total: page.total, page_size: page.page_size }
    }
}

impl LedgerView {
    pub fn named(mut self, data: &crate::user_data::UserData) -> Self {
        let Ok(conn) = data.conn() else { return self };
        for item in self.items.iter_mut() {
            let Some(kept) = item.offer.as_deref().and_then(|id| offers::get(&conn, id).ok().flatten()) else { continue };
            let peer = kept.peer_of(&data.profile_id).to_string();
            item.person = threads::name_of(&conn, &peer).filter(|n| !n.trim().is_empty()).or(Some(peer));
        }
        self
    }
}

pub fn local_dir(state: &AppState, profile: &str) -> PathBuf {
    state.users_root.join(profile).join(LOCAL_DIR)
}

pub fn load_for(data: &crate::user_data::UserData) -> Local {
    let Some(root) = data.profile_dir.parent() else { return Local::default() };
    std::fs::read(root.join(LOCAL_DIR).join("state.json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

pub fn load(state: &AppState, profile: &str) -> Local {
    std::fs::read(local_dir(state, profile).join("state.json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

pub fn save(state: &AppState, profile: &str, local: &Local) -> AppResult<()> {
    if !state.users_root.join(profile).is_dir() {
        return Ok(());
    }
    write_json(&local_dir(state, profile).join("state.json"), local)
}

pub fn write_json<T: Serialize>(path: &std::path::Path, value: &T) -> AppResult<()> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let partial = path.with_extension("partial");
    std::fs::write(&partial, serde_json::to_vec(value).map_err(|e| crate::error::AppError::Internal(e.to_string()))?)?;
    std::fs::rename(&partial, path)?;
    Ok(())
}

#[derive(Default)]
struct Runs {
    active: HashMap<String, bool>,
    cancelled: std::collections::HashSet<String>,
}

static RUNS: std::sync::LazyLock<Mutex<Runs>> = std::sync::LazyLock::new(|| Mutex::new(Runs::default()));

fn runs() -> std::sync::MutexGuard<'static, Runs> {
    RUNS.lock().unwrap_or_else(|e| e.into_inner())
}

pub fn running(profile: &str) -> bool {
    runs().active.contains_key(profile)
}

pub fn any_running() -> bool {
    !runs().active.is_empty()
}

pub fn wait_stopped(profile: Option<&str>, limit: std::time::Duration) -> bool {
    let deadline = std::time::Instant::now() + limit;
    loop {
        let busy = match profile {
            Some(profile) => running(profile),
            None => !runs().active.is_empty(),
        };
        if !busy {
            return true;
        }
        if std::time::Instant::now() >= deadline {
            return false;
        }
        std::thread::sleep(std::time::Duration::from_millis(20));
    }
}

pub fn cancelled(profile: &str) -> bool {
    runs().cancelled.contains(profile)
}

pub fn cancel(profile: &str) {
    let mut runs = runs();
    if runs.active.contains_key(profile) {
        runs.cancelled.insert(profile.to_string());
    }
}

pub fn resume_after_credits<R: tauri::Runtime>(state: &AppState, app: &tauri::AppHandle<R>, profile: &str) {
    let local = load(state, profile);
    if local.started && matches!(local.note, Some(Note::BalanceOut | Note::ReservationShort | Note::KeyRotated)) {
        request(app, profile);
    }
}

pub fn request<R: tauri::Runtime>(app: &tauri::AppHandle<R>, profile: &str) {
    {
        let mut runs = runs();
        if let Some(again) = runs.active.get_mut(profile) {
            *again = true;
            return;
        }
        runs.active.insert(profile.to_string(), false);
        runs.cancelled.remove(profile);
    }
    let app = app.clone();
    let profile = profile.to_string();
    tauri::async_runtime::spawn(async move {
        loop {
            crate::kept::step("collective_sync", &profile, sync::run_logged(&app, &profile)).await;
            let mut runs = runs();
            let again = runs.active.get(&profile).copied().unwrap_or(false) && !runs.cancelled.contains(&profile);
            if again {
                runs.active.insert(profile.clone(), false);
                continue;
            }
            runs.active.remove(&profile);
            runs.cancelled.remove(&profile);
            break;
        }
    });
}

pub const LEAVE_EVENT: &str = "collective://leave";

pub fn syncing_on_leave(state: &AppState, profiles: impl IntoIterator<Item = String>) -> Vec<String> {
    if client::server_url().is_err() {
        return Vec::new();
    }
    profiles.into_iter().filter(|p| load(state, p).started).collect()
}

pub fn spawn_scheduler<R: tauri::Runtime>(app: tauri::AppHandle<R>) {
    use tauri::Manager;
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(std::time::Duration::from_secs(60)).await;
            let Some(state) = app.try_state::<AppState>() else { continue };
            let now = crate::commands::now_ms();
            for runtime in state.open_runtimes() {
                let scope = runtime.data.profile_id.clone();
                crate::kept::step("collective_schedule", &scope, async {
                    let profile = runtime.data.profile_id.clone();
                    let local = load(&state, &profile);
                    turns::resume(&app, &runtime.data);
                    if local.started {
                        online::ensure(&app, &profile);
                        if !local.dropped_pending.is_empty() || runtime.data.conn().ok().and_then(|c| offers::pending_deliveries(&c).ok()).is_some_and(|d| !d.is_empty()) {
                            incoming::kick(&app, std::sync::Arc::clone(&runtime.data));
                        }
                        if !offers::synced_once(&profile) || runtime.data.conn().is_ok_and(|c| offers::any_live(&c)) {
                            offers::kick(&app, std::sync::Arc::clone(&runtime.data));
                        }
                    }
                    let due = local.started && (local.interrupted || local.last_sync_at.is_none_or(|at| now - at >= SYNC_EVERY_MS));
                    if (due || sync::password_waiting(&state, &profile)) && !running(&profile) {
                        request(&app, &profile);
                    }
                })
                .await;
            }
        }
    });
}

pub fn format_credits(micro: i64) -> String {
    let whole = micro as f64 / collective_protocol::api::MICRO_PER_CREDIT as f64;
    let text = format!("{whole:.2}");
    let text = text.trim_end_matches('0').trim_end_matches('.').to_string();
    if crate::i18n::current() == crate::i18n::Lang::Tr { text.replace('.', ",") } else { text }
}

pub fn format_score(score: f64) -> String {
    let text = format!("{score:.1}");
    if crate::i18n::current() == crate::i18n::Lang::Tr { text.replace('.', ",") } else { text }
}
