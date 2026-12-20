use std::fs::File;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use rmcp::model::{CallToolRequestParams, CallToolResult, ContentBlock, Tool};
use rmcp::service::{RoleClient, RunningService};
use rmcp::transport::TokioChildProcess;
use rmcp::ServiceExt;

use super::secure::Credentials;
use crate::error::{AppError, AppResult};
use crate::procs;

const START_TIMEOUT: Duration = Duration::from_secs(90);
const CALL_TIMEOUT: Duration = Duration::from_secs(60);
const READ_ONLY_DISABLED: &str = "GenericOpenSearchApiTool,GetShardsTool,ClusterHealthTool,ExplainTool";

pub struct Bridge {
    client: RunningService<RoleClient, ()>,
    tools: Vec<Tool>,
    pid: Option<u32>,
    pid_file: PathBuf,
}

impl Bridge {
    pub async fn start(exe: &Path, cwd: &Path, http_port: u16, creds: &Credentials, log: &Path, pid_file: PathBuf) -> AppResult<Self> {
        let mut command = tokio::process::Command::new(procs::short(exe));
        command
            .arg("--tool.SearchIndexTool.max_size_limit=10000")
            .env("OPENSEARCH_URL", format!("http://127.0.0.1:{http_port}"))
            .env("OPENSEARCH_USERNAME", &creds.user)
            .env("OPENSEARCH_PASSWORD", &creds.password)
            .env("OPENSEARCH_SSL_VERIFY", "false")
            .env("OPENSEARCH_SETTINGS_ALLOW_WRITE", "false")
            .env("OPENSEARCH_DISABLED_TOOLS", READ_ONLY_DISABLED)
            .env("OPENSEARCH_MAX_RESPONSE_SIZE", (64 * 1024 * 1024).to_string())
            .env("PYTHONUNBUFFERED", "1")
            .env("PYTHONIOENCODING", "utf-8")
            .env("PYTHONUTF8", "1")
            .env_remove("OPENSEARCH_NO_AUTH")
            .env_remove("AWS_PROFILE")
            .env_remove("AWS_REGION")
            .env_remove("VIRTUAL_ENV")
            .env_remove("PYTHONHOME")
            .env_remove("PYTHONPATH")
            .current_dir(procs::short(cwd))
            .kill_on_drop(true);
        #[cfg(windows)]
        command.creation_flags(0x0800_0000);
        let log = File::create(log)?;
        let (transport, _) = TokioChildProcess::builder(command)
            .stderr(Stdio::from(log))
            .spawn()
            .map_err(|e| AppError::Model(crate::t!("core.search.bridge_start_failed", detail = e)))?;
        let pid = transport.id();
        if let Some(pid) = pid {
            procs::adopt(pid);
            let _ = std::fs::write(&pid_file, pid.to_string());
        }
        let started = tokio::time::timeout(START_TIMEOUT, async {
            let client = ().serve(transport).await.map_err(|e| AppError::Model(crate::t!("core.search.bridge_handshake_failed", detail = e)))?;
            let tools = client.list_all_tools().await.map_err(|e| AppError::Model(crate::t!("core.search.bridge_tools_failed", detail = e)))?;
            Ok::<_, AppError>((client, tools))
        })
        .await;
        let (client, tools) = match started {
            Ok(Ok(v)) => v,
            Ok(Err(e)) => {
                Self::forget(pid, &pid_file);
                return Err(e);
            }
            Err(_) => {
                Self::forget(pid, &pid_file);
                return Err(AppError::Model(crate::t!("core.search.bridge_timeout")));
            }
        };
        if tools.is_empty() {
            Self::forget(pid, &pid_file);
            return Err(AppError::Model(crate::t!("core.search.bridge_no_tools")));
        }
        Ok(Self { client, tools, pid, pid_file })
    }

    fn forget(pid: Option<u32>, pid_file: &Path) {
        if let Some(pid) = pid {
            procs::kill_pid(pid);
            procs::unregister(pid);
        }
        let _ = std::fs::remove_file(pid_file);
    }

    pub fn alive(&self) -> bool {
        !self.client.is_closed()
    }

    pub fn tools(&self) -> &[Tool] {
        &self.tools
    }

    pub fn has(&self, name: &str) -> bool {
        self.tools.iter().any(|t| t.name == name)
    }

    #[cfg(test)]
    pub fn pid(&self) -> Option<u32> {
        self.pid
    }

    pub async fn call(&self, params: CallToolRequestParams) -> Result<CallToolResult, String> {
        match tokio::time::timeout(CALL_TIMEOUT, self.client.peer().call_tool(params)).await {
            Ok(Ok(result)) => Ok(compact(result)),
            Ok(Err(e)) => Err(crate::t!("core.search.bridge_call_failed", detail = e)),
            Err(_) => Err(crate::t!("core.search.bridge_call_timeout")),
        }
    }
}

fn compact(mut result: CallToolResult) -> CallToolResult {
    for block in &mut result.content {
        if let ContentBlock::Text(content) = block {
            if let Ok(value @ (serde_json::Value::Object(_) | serde_json::Value::Array(_))) = serde_json::from_str::<serde_json::Value>(&content.text) {
                content.text = value.to_string();
            }
        }
    }
    result
}

impl Drop for Bridge {
    fn drop(&mut self) {
        Self::forget(self.pid, &self.pid_file);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn search_results_reach_the_model_compact_and_unescaped_without_losing_anything() {
        let raw = "{\n  \"hits\": [{\"_score\": 3.25, \"title\": \"\\u00c7ocukluk \\u015fark\\u0131s\\u0131\", \"z\": 1, \"a\": [true, null]}]\n}";
        let result = compact(CallToolResult::success(vec![ContentBlock::text(raw), ContentBlock::text("Index mapping for bs-text: not json")]));
        let texts: Vec<&str> = result.content.iter().filter_map(|c| c.as_text()).map(|t| t.text.as_str()).collect();
        assert_eq!(texts[0], r#"{"hits":[{"_score":3.25,"title":"Çocukluk şarkısı","z":1,"a":[true,null]}]}"#, "same data, original key order, no escapes or padding");
        assert_eq!(serde_json::from_str::<serde_json::Value>(texts[0]).unwrap(), serde_json::from_str::<serde_json::Value>(raw).unwrap());
        assert_eq!(texts[1], "Index mapping for bs-text: not json", "text that isn't JSON is left alone");
    }
}
