use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
    Malformed,
    UnsupportedProtocol,
    StaleRequest,
    ReplayedRequest,
    UnknownId,
    BadSignature,
    ContentMismatch,
    WrongPassword,
    Locked,
    CopyDeleted,
    CopyRemoved,
    NotPermitted,
    InsufficientBalance,
    CreditKeyUnknown,
    CreditKeyUnverified,
    WrongCode,
    MissingChunks,
    StaleGeneration,
    TokenExpired,
    TooLarge,
    PaymentsUnavailable,
    UnknownPackage,
    WithdrawalNotWaived,
    CreditKeyRotated,
    LineageDeleted,
    RateLimited,
    Unreachable,
    PriceChanged,
    QueueFull,
    AlreadyStarted,
    SameCreditKey,
    RatingClosed,
    InsufficientEarnings,
    PayoutAccountMissing,
    PayoutBelowFee,
    Maintenance,
    LicenseExpired,
    EngramLimitReached,
    OffersUnsupported,
    OfferClosed,
    WorkspaceOff,
    GiftCodeInvalid,
    GiftCodeRedeemed,
    GiftCodeUsedUp,
    GiftCodeExpired,
    GiftCodeNotYetValid,
    #[serde(other)]
    Unknown,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct ErrorBody {
    pub code: ErrorCode,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub retry_after_secs: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub maintenance: Option<Maintenance>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub gift_only: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, Default)]
pub struct Localized {
    pub tr: String,
    pub en: String,
}

impl Localized {
    pub fn pick(&self, language: &str) -> &str {
        if language.starts_with("tr") && !self.tr.is_empty() {
            &self.tr
        } else if !self.en.is_empty() {
            &self.en
        } else {
            &self.tr
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Maintenance {
    pub message: Localized,
    #[serde(default)]
    pub until: Option<i64>,
}

impl ErrorBody {
    pub fn new(code: ErrorCode) -> Self {
        Self { code, retry_after_secs: None, maintenance: None, gift_only: false }
    }

    pub fn gift_only() -> Self {
        Self { gift_only: true, ..Self::new(ErrorCode::InsufficientBalance) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn error_codes_keep_their_wire_names_and_unknown_ones_still_parse() {
        let wire = [
            (ErrorCode::Malformed, "malformed"),
            (ErrorCode::UnsupportedProtocol, "unsupported_protocol"),
            (ErrorCode::StaleRequest, "stale_request"),
            (ErrorCode::ReplayedRequest, "replayed_request"),
            (ErrorCode::UnknownId, "unknown_id"),
            (ErrorCode::BadSignature, "bad_signature"),
            (ErrorCode::ContentMismatch, "content_mismatch"),
            (ErrorCode::WrongPassword, "wrong_password"),
            (ErrorCode::Locked, "locked"),
            (ErrorCode::CopyDeleted, "copy_deleted"),
            (ErrorCode::CopyRemoved, "copy_removed"),
            (ErrorCode::NotPermitted, "not_permitted"),
            (ErrorCode::InsufficientBalance, "insufficient_balance"),
            (ErrorCode::CreditKeyUnknown, "credit_key_unknown"),
            (ErrorCode::CreditKeyUnverified, "credit_key_unverified"),
            (ErrorCode::WrongCode, "wrong_code"),
            (ErrorCode::MissingChunks, "missing_chunks"),
            (ErrorCode::StaleGeneration, "stale_generation"),
            (ErrorCode::TokenExpired, "token_expired"),
            (ErrorCode::TooLarge, "too_large"),
            (ErrorCode::PaymentsUnavailable, "payments_unavailable"),
            (ErrorCode::UnknownPackage, "unknown_package"),
            (ErrorCode::WithdrawalNotWaived, "withdrawal_not_waived"),
            (ErrorCode::CreditKeyRotated, "credit_key_rotated"),
            (ErrorCode::LineageDeleted, "lineage_deleted"),
            (ErrorCode::RateLimited, "rate_limited"),
            (ErrorCode::SameCreditKey, "same_credit_key"),
            (ErrorCode::RatingClosed, "rating_closed"),
            (ErrorCode::InsufficientEarnings, "insufficient_earnings"),
            (ErrorCode::PayoutAccountMissing, "payout_account_missing"),
            (ErrorCode::PayoutBelowFee, "payout_below_fee"),
            (ErrorCode::LicenseExpired, "license_expired"),
            (ErrorCode::EngramLimitReached, "engram_limit_reached"),
            (ErrorCode::OffersUnsupported, "offers_unsupported"),
            (ErrorCode::OfferClosed, "offer_closed"),
            (ErrorCode::WorkspaceOff, "workspace_off"),
            (ErrorCode::GiftCodeInvalid, "gift_code_invalid"),
            (ErrorCode::GiftCodeRedeemed, "gift_code_redeemed"),
            (ErrorCode::GiftCodeUsedUp, "gift_code_used_up"),
            (ErrorCode::GiftCodeExpired, "gift_code_expired"),
            (ErrorCode::GiftCodeNotYetValid, "gift_code_not_yet_valid"),
        ];
        for (code, name) in wire {
            let json = format!(r#"{{"code":"{name}"}}"#);
            assert_eq!(serde_json::to_string(&ErrorBody::new(code)).unwrap(), json);
            assert_eq!(serde_json::from_str::<ErrorBody>(&json).unwrap().code, code);
        }
        let later: ErrorBody = serde_json::from_str(r#"{"code":"balance_exhausted","detail":1}"#).unwrap();
        assert_eq!(later.code, ErrorCode::Unknown);
        let locked = ErrorBody { code: ErrorCode::Locked, retry_after_secs: Some(30), maintenance: None, gift_only: false };
        assert_eq!(serde_json::to_string(&locked).unwrap(), r#"{"code":"locked","retry_after_secs":30}"#);
        assert_eq!(serde_json::from_str::<ErrorBody>(r#"{"code":"locked","retry_after_secs":30}"#).unwrap(), locked);
    }

    #[test]
    fn a_refusal_only_gift_credit_could_pay_names_itself_and_older_apps_still_read_insufficient_balance() {
        let wire = serde_json::to_string(&ErrorBody::gift_only()).unwrap();
        assert_eq!(wire, r#"{"code":"insufficient_balance","gift_only":true}"#);
        assert_eq!(serde_json::from_str::<ErrorBody>(&wire).unwrap(), ErrorBody::gift_only());
        assert!(!serde_json::to_string(&ErrorBody::new(ErrorCode::InsufficientBalance)).unwrap().contains("gift_only"), "a plain refusal stays as it was");
        #[derive(Deserialize)]
        struct OlderBody {
            code: ErrorCode,
        }
        assert_eq!(serde_json::from_str::<OlderBody>(&wire).unwrap().code, ErrorCode::InsufficientBalance);
    }

    #[test]
    fn an_older_app_reads_the_license_offer_and_gift_code_codes_as_unknown() {
        #[derive(Deserialize, Debug, PartialEq)]
        #[serde(rename_all = "snake_case")]
        enum OlderCode {
            Maintenance,
            #[serde(other)]
            Unknown,
        }
        #[derive(Deserialize)]
        struct OlderBody {
            code: OlderCode,
        }
        for code in [ErrorCode::LicenseExpired, ErrorCode::EngramLimitReached, ErrorCode::OffersUnsupported, ErrorCode::OfferClosed, ErrorCode::WorkspaceOff, ErrorCode::GiftCodeInvalid, ErrorCode::GiftCodeRedeemed, ErrorCode::GiftCodeUsedUp, ErrorCode::GiftCodeExpired, ErrorCode::GiftCodeNotYetValid] {
            let wire = serde_json::to_string(&ErrorBody::new(code)).unwrap();
            assert_eq!(serde_json::from_str::<OlderBody>(&wire).unwrap().code, OlderCode::Unknown);
        }
    }
}
