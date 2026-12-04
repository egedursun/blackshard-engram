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
}

impl AppError {
    fn code(&self) -> &'static str {
        match self {
            AppError::Db(_) => "db",
            AppError::Io(_) => "io",
            AppError::Validation(_) => "validation",
            AppError::Model(_) => "model",
            AppError::Transcription(_) => "transcription",
            AppError::Network(_) => "network",
            AppError::Internal(_) => "internal",
            AppError::Cancelled(_) => "cancelled",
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
