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
    #[serde(other)]
    Unknown,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct ErrorBody {
    pub code: ErrorCode,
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
        ];
        for (code, name) in wire {
            let json = format!(r#"{{"code":"{name}"}}"#);
            assert_eq!(serde_json::to_string(&ErrorBody { code }).unwrap(), json);
            assert_eq!(serde_json::from_str::<ErrorBody>(&json).unwrap().code, code);
        }
        let later: ErrorBody = serde_json::from_str(r#"{"code":"balance_exhausted","detail":1}"#).unwrap();
        assert_eq!(later.code, ErrorCode::Unknown);
    }
}
