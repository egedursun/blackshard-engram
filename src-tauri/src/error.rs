use serde::{Serialize, Serializer};

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("{}", crate::i18n::tf("core.error.db", &[("detail", .0)]))]
    Db(#[from] rusqlite::Error),
    #[error("{}", crate::i18n::tf("core.error.io", &[("detail", .0)]))]
    Io(#[from] std::io::Error),
    #[error("{0}")]
    Validation(String),
    #[error("{0}")]
    Model(String),
    #[error("{0}")]
    Transcription(String),
    #[error("{}", crate::i18n::tf("core.error.network", &[("detail", .0)]))]
    Network(#[from] reqwest::Error),
    #[error("{}", crate::i18n::tf("core.error.internal", &[("detail", .0)]))]
    Internal(String),
    #[error("{0}")]
    Cancelled(String),
    #[error("{0}")]
    GiftOnly(String),
}

impl AppError {
    pub(crate) fn code(&self) -> &'static str {
        match self {
            AppError::Db(_) => "db",
            AppError::Io(_) => "io",
            AppError::Validation(_) => "validation",
            AppError::Model(_) => "model",
            AppError::Transcription(_) => "transcription",
            AppError::Network(_) => "network",
            AppError::Internal(_) => "internal",
            AppError::Cancelled(_) => "cancelled",
            AppError::GiftOnly(_) => "gift_only",
        }
    }
}

#[derive(Serialize)]
struct ErrorPayload<'a> {
    code: &'static str,
    message: &'a str,
}

impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let message = self.to_string();
        ErrorPayload {
            code: self.code(),
            message: &message,
        }
        .serialize(serializer)
    }
}

pub type AppResult<T> = Result<T, AppError>;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_error_reaches_the_interface_with_a_stable_code_and_a_translated_message() {
        let cases: Vec<(AppError, &str)> = vec![
            (AppError::Db(rusqlite::Error::InvalidQuery), "db"),
            (AppError::Io(std::io::Error::other("disk")), "io"),
            (AppError::Validation("v".into()), "validation"),
            (AppError::Model("m".into()), "model"),
            (AppError::Transcription("t".into()), "transcription"),
            (AppError::Internal("i".into()), "internal"),
            (AppError::Cancelled("c".into()), "cancelled"),
            (AppError::GiftOnly("g".into()), "gift_only"),
        ];
        for (error, code) in cases {
            let wire = serde_json::to_value(&error).unwrap();
            assert_eq!(wire["code"], code);
            assert_eq!(wire["message"].as_str(), Some(error.to_string().as_str()));
        }
        for lang in crate::i18n::Lang::ALL {
            let text = crate::i18n::within(lang, || AppError::Io(std::io::Error::other("disk dolu")).to_string());
            assert!(text.contains("disk dolu") && text != "disk dolu", "{lang:?}: the detail is wrapped in a translated sentence: {text}");
        }
    }
}
