use std::sync::OnceLock;

use crate::error::{AppError, AppResult};

static ENV: OnceLock<Result<ort::environment::Environment, String>> = OnceLock::new();

pub fn env() -> AppResult<ort::environment::Environment> {
    ENV.get_or_init(|| ort::init().with_name("blackshard").build().map_err(|e| e.to_string()))
        .clone()
        .map_err(|e| AppError::Model(crate::t!("core.onnx.init_failed", error = e)))
}
