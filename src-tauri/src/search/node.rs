use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use super::install::{java_executable, mcp_executable, opensearch_home};
use super::Paths;
use crate::error::{AppError, AppResult};
use crate::procs::{self, Managed};

const JAVA_MAJOR: u32 = 25;
const HEAP: &str = "512m";
const START_TIMEOUT: Duration = Duration::from_secs(120);
const STOP_GRACE: Duration = Duration::from_secs(10);

pub struct Node {
    opensearch: Option<Managed>,
    #[cfg(test)]
    lives: std::sync::Arc<std::sync::atomic::AtomicUsize>,
    pub http_port: u16,
    pub credentials: super::secure::Credentials,
}

impl Node {
    #[cfg(test)]
    pub fn fake(http_port: u16, lives: std::sync::Arc<std::sync::atomic::AtomicUsize>) -> Node {
        Node { opensearch: None, lives, http_port, credentials: super::secure::Credentials { user: super::secure::USER.into(), password: "fake".into() } }
    }

    pub fn base_url(&self) -> String {
        format!("http://127.0.0.1:{}", self.http_port)
    }

    pub fn alive(&mut self) -> bool {
        match self.opensearch.as_mut() {
            Some(process) => process.alive(),
            #[cfg(test)]
            None => self.lives.fetch_update(std::sync::atomic::Ordering::SeqCst, std::sync::atomic::Ordering::SeqCst, |n| n.checked_sub(1)).is_ok(),
            #[cfg(not(test))]
            None => false,
        }
    }

    #[cfg(test)]
    pub fn opensearch_pid(&self) -> u32 {
        self.opensearch.as_ref().map(Managed::id).unwrap_or(0)
    }

    pub fn stop(self) {
        if let Some(process) = self.opensearch {
            process.stop(STOP_GRACE);
        }
    }
}

fn free_port() -> AppResult<u16> {
    let listener = TcpListener::bind("127.0.0.1:0")?;
    Ok(listener.local_addr()?.port())
}

fn tail(path: &Path, lines: usize) -> String {
    let Ok(mut file) = File::open(path) else { return String::new() };
    let len = file.metadata().map(|m| m.len()).unwrap_or(0);
    let _ = file.seek(SeekFrom::Start(len.saturating_sub(16 * 1024)));
    let mut text = String::new();
    let _ = file.read_to_string(&mut text);
    let picked: Vec<&str> = text.lines().filter(|l| !l.trim().is_empty()).rev().take(lines).collect();
    picked.into_iter().rev().collect::<Vec<_>>().join("\n")
}

fn version_applies(spec: &str) -> bool {
    let (lo, hi) = match spec.split_once('-') {
        Some((a, "")) => (a.parse::<u32>().ok(), Some(u32::MAX)),
        Some((a, b)) => (a.parse::<u32>().ok(), b.parse::<u32>().ok()),
        None => (spec.parse::<u32>().ok(), spec.parse::<u32>().ok()),
    };
    match (lo, hi) {
        (Some(lo), Some(hi)) => (lo..=hi).contains(&JAVA_MAJOR),
        _ => false,
    }
}

fn slash(p: &Path) -> String {
    p.to_string_lossy().replace('\\', "/")
}

fn jvm_options(home: &Path, paths: &Paths, base: &Path) -> AppResult<Vec<String>> {
    let text = fs::read_to_string(home.join("config").join("jvm.options"))?;
    let rel_home = slash(&procs::relative(base, home));
    let mut out: Vec<String> = [
        "-Dopensearch.networkaddress.cache.ttl=60",
        "-Dopensearch.networkaddress.cache.negative.ttl=10",
        "-Xss1m",
        "-Djava.awt.headless=true",
        "-Dfile.encoding=UTF-8",
        "-Djna.nosys=true",
        "-XX:-OmitStackTraceInFastThrow",
        "-XX:+ShowCodeDetailsInExceptionMessages",
        "-Dio.netty.noUnsafe=true",
        "-Dio.netty.noKeySetOptimization=true",
        "-Dio.netty.recycler.maxCapacityPerThread=0",
        "-Dio.netty.allocator.numDirectArenas=0",
        "-Dlog4j.shutdownHookEnabled=false",
        "-Dlog4j2.disable.jmx=true",
        "-Djava.locale.providers=SPI,CLDR",
    ]
    .iter()
    .map(|s| s.to_string())
    .collect();
    for raw in text.lines() {
        let line = raw.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let option = match line.split_once(':') {
            Some((spec, rest)) if spec.chars().all(|c| c.is_ascii_digit() || c == '-') && !spec.is_empty() => {
                if !version_applies(spec) {
                    continue;
                }
                rest.trim()
            }
            _ => line,
        };
        if option.starts_with("-Xms")
            || option.starts_with("-Xmx")
            || option.starts_with("-Xlog:gc")
            || option.starts_with("-XX:HeapDumpPath")
            || option.starts_with("-XX:+HeapDumpOnOutOfMemoryError")
            || option.starts_with("-XX:ErrorFile")
            || option.starts_with("-Djava.io.tmpdir")
        {
            continue;
        }
        if let Some(agent) = option.strip_prefix("-javaagent:") {
            out.push(format!("-javaagent:{rel_home}/{agent}"));
            continue;
        }
        out.push(option.to_string());
    }
    out.push(format!("-Xms{HEAP}"));
    out.push(format!("-Xmx{HEAP}"));
    out.push("-XX:MaxDirectMemorySize=268435456".into());
    out.push(format!("-XX:ErrorFile={}/hs_err_pid%p.log", slash(&procs::relative(base, &paths.logs))));
    out.push(format!("-Djava.io.tmpdir={}", slash(&procs::relative(base, &paths.tmp))));
    Ok(out)
}

fn write_config(paths: &Paths, home: &Path) -> AppResult<PathBuf> {
    let conf = paths.state.join("config");
    fs::create_dir_all(&conf)?;
    fs::copy(home.join("config").join("log4j2.properties"), conf.join("log4j2.properties"))?;
    fs::copy(home.join("config").join("jvm.options"), conf.join("jvm.options"))?;
    fs::write(conf.join("opensearch.yml"), super::secure::opensearch_yml())?;
    Ok(conf)
}

async fn wait_http(url: &str, process: &mut Managed, timeout: Duration, log: &Path) -> AppResult<()> {
    let client = reqwest::Client::builder().no_proxy().timeout(Duration::from_secs(3)).build()?;
    let deadline = Instant::now() + timeout;
    loop {
        if let Some(status) = process.exited() {
            return Err(AppError::Model(crate::t!("core.node.start_exited", status = status, log = tail(log, 6))));
        }
        if client.get(url).send().await.is_ok() {
            return Ok(());
        }
        if Instant::now() > deadline {
            return Err(AppError::Model(crate::t!("core.node.not_ready", log = tail(log, 6))));
        }
        tokio::time::sleep(Duration::from_millis(300)).await;
    }
}

async fn reap_blocking(pid_file: PathBuf, owned: PathBuf) {
    let _ = tokio::task::spawn_blocking(move || procs::reap_pid_file(&pid_file, &owned)).await;
}

fn launch_base(paths: &Paths) -> PathBuf {
    paths.state.parent().map(Path::to_path_buf).unwrap_or_else(|| paths.state.clone())
}

async fn start_opensearch(paths: &Paths) -> AppResult<(Managed, u16, super::secure::Credentials)> {
    let java = java_executable(paths).ok_or_else(|| AppError::Model(crate::t!("core.node.java_missing")))?;
    let home = opensearch_home(paths);
    for dir in [&paths.data, &paths.logs, &paths.tmp, &paths.state] {
        fs::create_dir_all(dir)?;
    }
    let pid_file = paths.state.join("opensearch.pid");
    reap_blocking(pid_file.clone(), paths.engine.clone()).await;
    let conf = write_config(paths, &home)?;
    let creds = super::secure::prepare(paths, &home, &conf)?;
    let base = launch_base(paths);
    let rel = |p: &Path| slash(&procs::relative(&base, p));
    let http_port = free_port()?;
    let transport_port = free_port()?;
    let log_path = paths.logs.join("opensearch-console.log");
    let log = File::create(&log_path)?;
    let mut command = Command::new(procs::short(&java));
    command
        .args(jvm_options(&home, paths, &base)?)
        .arg(format!("-Dopensearch.path.home={}", rel(&home)))
        .arg(format!("-Dopensearch.path.conf={}", rel(&conf)))
        .arg("-Dopensearch.distribution.type=zip")
        .arg("-Dopensearch.bundled_jdk=false")
        .arg("-cp")
        .arg(format!("{}/lib/*", rel(&home)))
        .arg("org.opensearch.bootstrap.OpenSearch")
        .arg(format!("-Ehttp.port={http_port}"))
        .arg(format!("-Etransport.port={transport_port}"))
        .arg(format!("-Epath.data={}", rel(&paths.data)))
        .arg(format!("-Epath.logs={}", rel(&paths.logs)))
        .current_dir(procs::short(&base))
        .env_remove("JAVA_TOOL_OPTIONS")
        .env_remove("JAVA_OPTS")
        .env_remove("_JAVA_OPTIONS")
        .env_remove("JAVA_HOME")
        .env_remove("OPENSEARCH_JAVA_HOME")
        .env("OPENSEARCH_TMPDIR", procs::short(&paths.tmp))
        .stdin(Stdio::null())
        .stdout(Stdio::from(log.try_clone()?))
        .stderr(Stdio::from(log));
    let mut process = Managed::spawn(&mut command, Some(pid_file)).map_err(|e| AppError::Model(crate::t!("core.node.spawn_failed", error = e)))?;
    let url = format!("http://127.0.0.1:{http_port}/");
    wait_http(&url, &mut process, START_TIMEOUT, &log_path).await?;
    let health = format!("http://127.0.0.1:{http_port}/_cluster/health?wait_for_status=yellow&timeout=10s");
    let client = reqwest::Client::builder().no_proxy().timeout(Duration::from_secs(20)).build()?;
    let deadline = Instant::now() + Duration::from_secs(90);
    loop {
        if let Some(status) = process.exited() {
            return Err(AppError::Model(crate::t!("core.node.stopped", status = status, log = tail(&log_path, 6))));
        }
        match client.get(&health).basic_auth(&creds.user, Some(&creds.password)).send().await {
            Ok(r) if r.status().is_success() => break,
            Ok(r) if Instant::now() > deadline => {
                return Err(AppError::Model(crate::t!("core.node.unhealthy_status", status = r.status(), log = tail(&log_path, 6))));
            }
            Err(e) if Instant::now() > deadline => return Err(AppError::Model(crate::t!("core.node.unhealthy", error = e))),
            _ => tokio::time::sleep(Duration::from_millis(500)).await,
        }
    }
    Ok((process, http_port, creds))
}

pub async fn start(paths: &Paths) -> AppResult<Node> {
    let (opensearch, http_port, credentials) = start_opensearch(paths).await?;
    for pid_file in bridge_pid_files(paths) {
        reap_blocking(pid_file, paths.engine.clone()).await;
    }
    Ok(Node {
        opensearch: Some(opensearch),
        #[cfg(test)]
        lives: Default::default(),
        http_port,
        credentials,
    })
}

fn bridge_pid_files(paths: &Paths) -> Vec<PathBuf> {
    std::fs::read_dir(&paths.state)
        .map(|entries| {
            entries
                .flatten()
                .map(|e| e.path())
                .filter(|p| p.file_name().and_then(|n| n.to_str()).is_some_and(|n| n == "mcp.pid" || (n.starts_with("mcp-") && n.ends_with(".pid"))))
                .collect()
        })
        .unwrap_or_default()
}

pub async fn start_bridge(paths: &Paths, http_port: u16, profile_id: &str, credentials: &super::secure::Credentials) -> AppResult<super::bridge::Bridge> {
    let pid_file = paths.state.join(format!("mcp-{profile_id}.pid"));
    reap_blocking(pid_file.clone(), paths.engine.clone()).await;
    super::bridge::Bridge::start(&mcp_executable(paths), &paths.state, http_port, credentials, &paths.logs.join(format!("mcp-{profile_id}.log")), pid_file).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn jvm_option_lines_apply_only_to_their_java_versions() {
        assert!(version_applies("25") && version_applies("17-") && version_applies("21-25"));
        assert!(!version_applies("8") && !version_applies("9-24") && !version_applies("26-") && !version_applies("x-y"));
    }

    mod integration {
        use super::*;
        use crate::testdir::TempDir;

        #[test]
        fn the_jvm_gets_our_heap_and_folders_and_none_of_the_stock_memory_or_dump_settings() {
            let dir = TempDir::new("node-config");
            let home = dir.join("engine").join("opensearch");
            fs::create_dir_all(home.join("config")).unwrap();
            fs::write(
                home.join("config").join("jvm.options"),
                "# comment\n\n-Xms1g\n-Xmx1g\n8-10:-XX:+UseConcMarkSweepGC\n21-:-XX:+UseG1GC\n-XX:+HeapDumpOnOutOfMemoryError\n-XX:HeapDumpPath=data\n-Djava.io.tmpdir=${OPENSEARCH_TMPDIR}\n-javaagent:agent/agent.jar\n-Xlog:gc*:file=logs/gc.log\n",
            )
            .unwrap();
            fs::write(home.join("config").join("log4j2.properties"), "status = error\n").unwrap();
            let paths = Paths::new(&dir.join("models"), dir.join("resources"), dir.path());
            let options = jvm_options(&home, &paths, dir.path()).unwrap();
            assert!(options.contains(&"-XX:+UseG1GC".to_string()) && !options.iter().any(|o| o.contains("ConcMarkSweep")));
            assert!(!options.iter().any(|o| o == "-Xms1g" || o == "-Xmx1g" || o.contains("HeapDump") || o.contains("OPENSEARCH_TMPDIR") || o.starts_with("-Xlog:gc")));
            assert!(options.contains(&format!("-Xmx{HEAP}")) && options.iter().any(|o| o.starts_with("-javaagent:") && o.ends_with("/agent/agent.jar")));
            assert!(options.iter().any(|o| o.starts_with("-Djava.io.tmpdir=") && !o.contains('\\')));
            let conf = write_config(&paths, &home).unwrap();
            assert_eq!(fs::read_to_string(conf.join("opensearch.yml")).unwrap(), super::super::super::secure::opensearch_yml());
            assert!(conf.join("jvm.options").is_file() && conf.join("log4j2.properties").is_file());
            let log = dir.join("node.log");
            fs::write(&log, (1..=50).map(|i| format!("line {i}\n\n")).collect::<String>()).unwrap();
            assert_eq!(tail(&log, 2), "line 49\nline 50");
            assert_eq!(tail(&dir.join("missing.log"), 3), "");
            assert!(free_port().unwrap() > 0);
        }
    }
}
