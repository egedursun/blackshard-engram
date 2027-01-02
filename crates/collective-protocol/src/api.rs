use serde::{Deserialize, Serialize};

use crate::rules::RULES;

pub const MICRO_PER_CREDIT: i64 = 1_000_000;
pub const MAX_CHUNK_BYTES: u64 = 16 << 20;
pub const CREDIT_KEY_HEADER: &str = "x-blackshard-credit-key";
pub const RECOVERY_HEADER: &str = "x-blackshard-recovery";
pub const MAX_PROFILE_NAME_CHARS: usize = crate::rules::RULES.name_max_chars as usize;
pub const MAX_SPECTER_NAME_CHARS: usize = crate::rules::RULES.specter_name_max_chars as usize;
pub const MAX_PROFILE_PHOTO_BYTES: usize = 128 << 10;
pub const MAX_SPECTERS: usize = RULES.max_specters as usize;
pub const MAX_CUSTOM: usize = RULES.max_custom as usize;
pub const DESCRIPTION_MIN_CHARS: usize = RULES.description_min_chars as usize;
pub const DESCRIPTION_MAX_CHARS: usize = RULES.description_max_chars as usize;
pub const PRICE_STEP_MICRO: i64 = MICRO_PER_CREDIT * RULES.price_step_hundredths / 100;

pub fn description_fits(text: &str) -> bool {
    let count = text.trim().chars().count();
    (DESCRIPTION_MIN_CHARS..=DESCRIPTION_MAX_CHARS).contains(&count) && !text.chars().any(|c| c.is_control() && c != '\n')
}

const CREDIT_KEY_PREFIX: &str = "BSC";
const CREDIT_KEY_GROUPS: usize = 6;
const CREDIT_KEY_GROUP: usize = 4;
const CROCKFORD: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";

pub mod paths {
    pub const COPIES: &str = "/v1/copies";
    pub const CREDIT_KEYS: &str = "/v1/credit-keys";
    pub const CREDIT_KEYS_VERIFY: &str = "/v1/credit-keys/verify";
    pub const BALANCE: &str = "/v1/credit-keys/balance";
    pub const LEDGER: &str = "/v1/credit-keys/ledger";
    pub const DEV_TOP_UP: &str = "/v1/dev/top-up";
    pub const PRICES: &str = "/v1/prices";
    pub const PACKAGES: &str = "/v1/packages";
    pub const RECOVERY: &str = "/v1/recovery";
    pub const RECOVERY_VERIFY: &str = "/v1/recovery/verify";
    pub const RECOVERY_KEYS: &str = "/v1/recovery/keys";
    pub const RECOVERY_COPIES: &str = "/v1/recovery/copies";
    pub const RECOVERY_ROTATE: &str = "/v1/recovery/rotate";
    pub const EMAIL_CHANGE_START: &str = "/v1/credit-keys/email/start";
    pub const EMAIL_CHANGE: &str = "/v1/credit-keys/email";
    pub const EMAIL_CHANGE_CONFIRM: &str = "/v1/credit-keys/email/confirm";
    pub const PURCHASES: &str = "/v1/purchases";
    pub const PAYMENT_WEBHOOK: &str = "/v1/payments/webhook";
    pub const PROFILES: &str = "/v1/profiles";
    pub const ANNOUNCEMENTS: &str = "/v1/announcements";
    pub const COMPLAINTS: &str = "/v1/complaints";

    pub fn specters(id: &str) -> String {
        format!("{COPIES}/{id}/specters")
    }

    pub fn profile(id: &str) -> String {
        format!("{COPIES}/{id}/profile")
    }

    pub fn public_profile(id: &str) -> String {
        format!("{PROFILES}/{id}")
    }

    pub fn purchase(id: &str) -> String {
        format!("{PURCHASES}/{id}")
    }

    pub fn copy_purchases(id: &str) -> String {
        format!("{COPIES}/{id}/purchases")
    }

    pub fn simulate_payment(id: &str) -> String {
        format!("/v1/dev/purchases/{id}/simulate")
    }

    pub fn copy(id: &str) -> String {
        format!("{COPIES}/{id}")
    }

    pub fn salt(id: &str) -> String {
        format!("{COPIES}/{id}/salt")
    }

    pub fn open(id: &str) -> String {
        format!("{COPIES}/{id}/open")
    }

    pub fn state(id: &str) -> String {
        format!("{COPIES}/{id}/state")
    }

    pub fn chunk(id: &str, chunk: &str) -> String {
        format!("{COPIES}/{id}/chunks/{chunk}")
    }

    pub fn missing(id: &str) -> String {
        format!("{COPIES}/{id}/missing")
    }

    pub fn commit(id: &str) -> String {
        format!("{COPIES}/{id}/commit")
    }

    pub fn password(id: &str) -> String {
        format!("{COPIES}/{id}/password")
    }

    pub fn credit_key(id: &str) -> String {
        format!("{COPIES}/{id}/credit-key")
    }

    pub fn download(id: &str) -> String {
        format!("{COPIES}/{id}/download")
    }

    pub fn descendants(id: &str) -> String {
        format!("{COPIES}/{id}/descendants")
    }

    pub fn top_up(id: &str) -> String {
        format!("{COPIES}/{id}/top-up")
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Sealed {
    pub kdf: String,
    pub salt: String,
    pub nonce: String,
    pub wrapped: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Register {
    pub public_key: String,
    pub ancestors: Vec<String>,
    pub proof_salt: String,
    pub proof: String,
    pub wrapped_key: Sealed,
    pub credit_key: String,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum CopyStatus {
    Active,
    Deleted,
    Expired,
    Removed,
    #[serde(other)]
    Unknown,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum DeletionReason {
    KeyNotEntered,
    #[serde(other)]
    Unknown,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct ChunkRef {
    pub id: String,
    pub size: u64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Chunks {
    pub chunks: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Commit {
    pub base_generation: u64,
    pub manifest: ChunkRef,
    pub chunks: Vec<ChunkRef>,
    #[serde(default)]
    pub index: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cards: Option<Vec<crate::discovery::SpecterCard>>,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct Committed {
    pub generation: u64,
    pub bytes: u64,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct Balance {
    pub balance_micro: i64,
    pub reserved_micro: i64,
    pub available_micro: i64,
    #[serde(default)]
    pub copies: u64,
    #[serde(default)]
    pub bytes: u64,
    #[serde(default)]
    pub index_bytes: u64,
    #[serde(default)]
    pub purchased_micro: i64,
    #[serde(default)]
    pub withdrawable_micro: i64,
    #[serde(default)]
    pub blocked_micro: i64,
    #[serde(default)]
    pub next_release_at: Option<i64>,
    #[serde(default)]
    pub next_release_micro: i64,
    #[serde(default)]
    pub gift_micro: i64,
    #[serde(default)]
    pub gift_reserved_micro: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct CopyState {
    pub status: CopyStatus,
    pub generation: u64,
    pub bytes: u64,
    pub last_sync_at: Option<i64>,
    pub balance: Option<Balance>,
    #[serde(default)]
    pub reservation_micro: i64,
    #[serde(default)]
    pub deleted_by_ancestor: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub deletion: Option<DeletionReason>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub locks: Vec<SpecterLock>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub suspension: Option<Suspension>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct SpecterLock {
    pub specter: String,
    pub reason: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Suspension {
    pub until: i64,
    pub reason: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Announcement {
    pub id: i64,
    pub title: crate::Localized,
    pub body: crate::Localized,
    pub starts_at: i64,
    #[serde(default)]
    pub ends_at: Option<i64>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Announcements {
    pub announcements: Vec<Announcement>,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ComplaintCategory {
    Illegal,
    Impersonation,
    Harassment,
    Fraud,
    Copyright,
    Other,
    #[serde(other)]
    Unknown,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct ComplaintStart {
    pub email: String,
    pub category: ComplaintCategory,
    pub engrams: Vec<String>,
    pub text: String,
    #[serde(default)]
    pub evidence: Vec<crate::letters::LetterProof>,
    #[serde(default)]
    pub language: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct ComplaintOpened {
    pub reference: String,
    pub verified: u32,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct PasswordChange {
    pub proof_salt: String,
    pub proof: String,
    pub wrapped_key: Sealed,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct CreditKeyChange {
    pub credit_key: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct ProofSalt {
    pub salt: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Open {
    pub proof: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Opened {
    pub token: String,
    pub expires_at: i64,
    pub status: CopyStatus,
    pub generation: u64,
    pub manifest: Option<ChunkRef>,
    pub bytes: u64,
    pub last_sync_at: Option<i64>,
    pub wrapped_key: Sealed,
    pub balance: Option<Balance>,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct Count {
    pub copies: u64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct CreditKeyStart {
    pub credit_key: String,
    pub email: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub language: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct CreditKeyVerify {
    pub credit_key: String,
    pub code: String,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum LedgerKind {
    Purchase,
    Storage,
    ServerShare,
    Download,
    Refund,
    Reservation,
    Transfer,
    Message,
    Traffic,
    Earning,
    Commission,
    Withdrawal,
    WithdrawalReturned,
    Chargeback,
    Clawback,
    ChargebackRecovered,
    MobileTraffic,
    Correction,
    Offer,
    Gift,
    #[serde(other)]
    Unknown,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct LedgerEntry {
    pub at: i64,
    pub kind: LedgerKind,
    pub amount_micro: i64,
    pub copy: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub offer: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct LedgerPage {
    pub items: Vec<LedgerEntry>,
    pub next_offset: Option<u64>,
    #[serde(default)]
    pub total: u64,
    #[serde(default)]
    pub page_size: u64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct TopUp {
    pub credit_key: String,
    pub credits: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct CopyTopUp {
    pub credits: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct DownloadStart {
    pub download: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Package {
    pub id: String,
    pub credits: i64,
    pub price_cents: i64,
    pub currency: String,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Checkout {
    Simulated,
    Hosted,
    Unavailable,
    Internal,
    #[serde(other)]
    Unknown,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Packages {
    pub packages: Vec<Package>,
    pub checkout: Checkout,
    #[serde(default)]
    pub custom_amounts: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct PurchaseStart {
    pub package: String,
    pub waive_withdrawal: bool,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum PurchaseStatus {
    Pending,
    Paid,
    Failed,
    #[serde(other)]
    Unknown,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Purchase {
    pub id: String,
    pub status: PurchaseStatus,
    pub package: Package,
    #[serde(default)]
    pub checkout_url: Option<String>,
    #[serde(default)]
    pub declined: Option<Decline>,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Decline {
    Card,
    ThreeDSecure,
    #[serde(other)]
    Unknown,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct SimulateCheckout {
    pub approve: bool,
    #[serde(default)]
    pub authenticated: bool,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct SimulatePayment {
    pub approve: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct RecoveryStart {
    pub email: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub language: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct RecoveryVerify {
    pub email: String,
    pub code: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct RecoveryToken {
    pub token: String,
    pub expires_at: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct RecoveredKey {
    pub key_id: String,
    #[serde(default)]
    pub credit_key: Option<String>,
    pub balance: Balance,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct RecoveredKeys {
    pub keys: Vec<RecoveredKey>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct RecoveredCopy {
    pub id: String,
    pub bytes: u64,
    pub last_sync_at: Option<i64>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct RecoveredCopies {
    pub copies: Vec<RecoveredCopy>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Rotate {
    pub key_id: String,
    pub new_credit_key: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct EmailChangeStart {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub language: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct EmailChange {
    pub code: String,
    pub email: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub language: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct EmailChangeConfirm {
    pub code: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct RecoveryEmail {
    pub masked: String,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct Prices {
    pub storage_month_micro_per_gb: i64,
    pub server_share_month_micro: i64,
    pub traffic_micro_per_gb: i64,
    pub reservation_micro_per_gb: i64,
    #[serde(default)]
    pub index_month_micro_per_gb: i64,
    #[serde(default)]
    pub index_reservation_micro_per_gb: i64,
    #[serde(default)]
    pub index_disk_ppm: i64,
}

pub fn is_chunk_id(text: &str) -> bool {
    text.len() == 64 && text.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

pub fn credit_key_from_bytes(bytes: [u8; 15]) -> String {
    let mut bits: u128 = 0;
    for b in bytes {
        bits = (bits << 8) | u128::from(b);
    }
    let chars: Vec<u8> = (0..CREDIT_KEY_GROUPS * CREDIT_KEY_GROUP).rev().map(|i| CROCKFORD[((bits >> (i * 5)) & 31) as usize]).collect();
    let groups: Vec<&str> = chars.chunks(CREDIT_KEY_GROUP).map(|g| std::str::from_utf8(g).unwrap_or_default()).collect();
    format!("{CREDIT_KEY_PREFIX}-{}", groups.join("-"))
}

pub fn credit_key_digest(normalized: &str) -> [u8; 32] {
    use sha2::{Digest, Sha256};
    let mut hasher = Sha256::new();
    hasher.update(b"blackshard-collective/credit-key/");
    hasher.update(normalized.as_bytes());
    hasher.finalize().into()
}

pub fn normalize_credit_key(text: &str) -> Option<String> {
    let cleaned: String = text.chars().filter(|c| !c.is_whitespace() && *c != '-').map(|c| c.to_ascii_uppercase()).collect();
    let body = cleaned.strip_prefix(CREDIT_KEY_PREFIX)?;
    let mapped: String = body.chars().map(|c| match c {
        'O' => '0',
        'I' | 'L' => '1',
        other => other,
    }).collect();
    if mapped.len() != CREDIT_KEY_GROUPS * CREDIT_KEY_GROUP || !mapped.bytes().all(|b| CROCKFORD.contains(&b)) {
        return None;
    }
    let groups: Vec<&str> = (0..CREDIT_KEY_GROUPS).map(|i| &mapped[i * CREDIT_KEY_GROUP..(i + 1) * CREDIT_KEY_GROUP]).collect();
    Some(format!("{CREDIT_KEY_PREFIX}-{}", groups.join("-")))
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct SpecterPerson {
    pub id: String,
    pub price_micro: Option<i64>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct SpecterSetting {
    pub id: String,
    #[serde(default)]
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    pub on: bool,
    pub price_micro: i64,
    pub everyone: bool,
    pub people: Vec<SpecterPerson>,
    pub workspace: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mode: Option<SpecterMode>,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum SpecterMode {
    Soft,
    Hard,
    #[serde(other)]
    Unknown,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct SpecterSettings {
    pub paused: bool,
    pub specters: Vec<SpecterSetting>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct ProfileCard {
    pub name: String,
    pub photo: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct PublicProfile {
    pub id: String,
    pub name: String,
    pub photo: Option<String>,
    #[serde(default)]
    pub public_key: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_specter_setting_carries_its_mode_and_older_apps_may_leave_it_out() {
        let old: SpecterSetting = serde_json::from_str(r#"{"id":"bond","kind":"bond","on":true,"price_micro":0,"everyone":true,"people":[],"workspace":false}"#).unwrap();
        assert_eq!(old.mode, None);
        assert!(!serde_json::to_string(&old).unwrap().contains("mode"), "an unset mode stays off the wire");
        let hard: SpecterSetting = serde_json::from_str(r#"{"id":"expert","kind":"expert","on":true,"price_micro":0,"everyone":true,"people":[],"workspace":false,"mode":"hard"}"#).unwrap();
        assert_eq!(hard.mode, Some(SpecterMode::Hard));
        let later: SpecterSetting = serde_json::from_str(r#"{"id":"expert","on":true,"price_micro":0,"everyone":true,"people":[],"workspace":false,"mode":"strict"}"#).unwrap();
        assert_eq!(later.mode, Some(SpecterMode::Unknown), "a mode a newer app invents doesn't break the server");
    }

    #[test]
    fn a_credit_key_reads_back_the_same_however_it_is_typed() {
        let key = credit_key_from_bytes([0xa5; 15]);
        assert_eq!(key.len(), 3 + CREDIT_KEY_GROUPS * (CREDIT_KEY_GROUP + 1));
        assert_eq!(normalize_credit_key(&key).as_deref(), Some(key.as_str()));
        let typed = key.to_lowercase().replace('-', " ").replace('0', "o").replace('1', "l");
        assert_eq!(normalize_credit_key(&typed).as_deref(), Some(key.as_str()));
        assert_ne!(credit_key_from_bytes([0; 15]), credit_key_from_bytes([1; 15]));
        assert_eq!(normalize_credit_key("BSC-1234"), None);
        assert_eq!(normalize_credit_key("XYZ-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA"), None);
        assert_eq!(normalize_credit_key("BSC-UUUU-AAAA-AAAA-AAAA-AAAA-AAAA"), None, "U is not in the alphabet");
    }

    #[test]
    fn statuses_and_ledger_kinds_keep_their_wire_names_and_tolerate_new_ones() {
        for (status, name) in [(CopyStatus::Active, "active"), (CopyStatus::Deleted, "deleted"), (CopyStatus::Expired, "expired"), (CopyStatus::Removed, "removed")] {
            assert_eq!(serde_json::to_string(&status).unwrap(), format!("\"{name}\""));
        }
        assert_eq!(serde_json::from_str::<CopyStatus>("\"frozen\"").unwrap(), CopyStatus::Unknown);
        assert_eq!(serde_json::to_string(&DeletionReason::KeyNotEntered).unwrap(), "\"key_not_entered\"");
        assert_eq!(serde_json::from_str::<DeletionReason>("\"lost_at_sea\"").unwrap(), DeletionReason::Unknown);
        let older = r#"{"status":"expired","generation":3,"bytes":0,"last_sync_at":null,"balance":null}"#;
        assert_eq!(serde_json::from_str::<CopyState>(older).unwrap().deletion, None, "a server that never names a reason reads as none");
        for (kind, name) in [(LedgerKind::Purchase, "purchase"), (LedgerKind::Storage, "storage"), (LedgerKind::ServerShare, "server_share"), (LedgerKind::Download, "download"), (LedgerKind::Refund, "refund"), (LedgerKind::Reservation, "reservation"), (LedgerKind::Transfer, "transfer"), (LedgerKind::Withdrawal, "withdrawal"), (LedgerKind::WithdrawalReturned, "withdrawal_returned"), (LedgerKind::Chargeback, "chargeback"), (LedgerKind::Clawback, "clawback"), (LedgerKind::ChargebackRecovered, "chargeback_recovered"), (LedgerKind::Correction, "correction"), (LedgerKind::Gift, "gift")] {
            assert_eq!(serde_json::to_string(&kind).unwrap(), format!("\"{name}\""));
        }
        assert_eq!(serde_json::from_str::<LedgerKind>("\"bonus\"").unwrap(), LedgerKind::Unknown);
    }

    #[test]
    fn the_internal_checkout_keeps_its_wire_name_and_an_older_app_reads_it_as_unknown() {
        for (checkout, name) in [(Checkout::Simulated, "simulated"), (Checkout::Hosted, "hosted"), (Checkout::Unavailable, "unavailable"), (Checkout::Internal, "internal")] {
            assert_eq!(serde_json::to_string(&checkout).unwrap(), format!("\"{name}\""));
            assert_eq!(serde_json::from_str::<Checkout>(&format!("\"{name}\"")).unwrap(), checkout);
        }
        #[derive(Deserialize, Debug, PartialEq)]
        #[serde(rename_all = "snake_case")]
        enum OlderCheckout {
            Simulated,
            Hosted,
            Unavailable,
            #[serde(other)]
            Unknown,
        }
        #[derive(Deserialize)]
        struct OlderPackages {
            packages: Vec<Package>,
            checkout: OlderCheckout,
        }
        let wire = serde_json::to_string(&Packages { packages: vec![], checkout: Checkout::Internal, custom_amounts: false }).unwrap();
        let older: OlderPackages = serde_json::from_str(&wire).unwrap();
        assert_eq!(older.checkout, OlderCheckout::Unknown);
        assert!(older.packages.is_empty());
        #[derive(Deserialize, Debug, PartialEq)]
        #[serde(rename_all = "snake_case")]
        enum OlderLedgerKind {
            Purchase,
            #[serde(other)]
            Unknown,
        }
        for kind in [LedgerKind::Correction, LedgerKind::Gift] {
            assert_eq!(serde_json::from_str::<OlderLedgerKind>(&serde_json::to_string(&kind).unwrap()).unwrap(), OlderLedgerKind::Unknown, "an older app reads {kind:?} as another kind");
        }
    }

    #[test]
    fn paths_and_chunk_ids_stay_fixed() {
        let id = "0123456789abcdef0123456789abcdef";
        let chunk = "ab".repeat(32);
        assert_eq!(paths::chunk(id, &chunk), format!("/v1/copies/{id}/chunks/{chunk}"));
        assert_eq!([paths::salt(id), paths::open(id), paths::state(id), paths::missing(id), paths::commit(id), paths::password(id), paths::credit_key(id), paths::download(id), paths::descendants(id)], ["salt", "open", "state", "missing", "commit", "password", "credit-key", "download", "descendants"].map(|p| format!("/v1/copies/{id}/{p}")));
        assert_eq!([paths::CREDIT_KEYS, paths::CREDIT_KEYS_VERIFY, paths::BALANCE, paths::LEDGER, paths::DEV_TOP_UP], ["/v1/credit-keys", "/v1/credit-keys/verify", "/v1/credit-keys/balance", "/v1/credit-keys/ledger", "/v1/dev/top-up"]);
        assert!(is_chunk_id(&chunk) && !is_chunk_id(&chunk[1..]) && !is_chunk_id(&chunk.to_uppercase()));
    }
}
