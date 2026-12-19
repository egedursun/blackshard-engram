use std::fs::{self, File, OpenOptions};
use std::io::{BufWriter, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use futures_util::StreamExt;
use sha2::{Digest, Sha256};

use crate::error::{AppError, AppResult};

pub fn client() -> AppResult<reqwest::Client> {
    Ok(reqwest::Client::builder()
        .user_agent(concat!("BlackShard/", env!("BLACKSHARD_VERSION")))
        .connect_timeout(Duration::from_secs(30))
        .read_timeout(Duration::from_secs(90))
        .build()?)
}

fn hash_existing(path: &Path, hasher: &mut Sha256) -> AppResult<u64> {
    let mut file = File::open(path)?;
    let mut buf = vec![0u8; 1024 * 1024];
    let mut total = 0u64;
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
        total += n as u64;
    }
    Ok(total)
}

#[derive(Default)]
pub struct Transfer {
    stop: AtomicBool,
    discard: AtomicBool,
    wake: tokio::sync::Notify,
}

impl Transfer {
    pub fn begin(&self) {
        self.stop.store(false, Ordering::SeqCst);
        self.discard.store(false, Ordering::SeqCst);
    }

    pub fn request(&self, discard: bool) {
        if discard {
            self.discard.store(true, Ordering::SeqCst);
        }
        self.stop.store(true, Ordering::SeqCst);
        self.wake.notify_waiters();
    }

    pub fn stopped(&self) -> bool {
        self.stop.load(Ordering::SeqCst)
    }

    pub fn discarding(&self) -> bool {
        self.discard.load(Ordering::SeqCst)
    }

    pub fn check(&self) -> AppResult<()> {
        if self.stopped() {
            Err(stopped())
        } else {
            Ok(())
        }
    }
}

async fn stop_requested(transfer: Option<&Transfer>) {
    match transfer {
        Some(t) => loop {
            let woken = t.wake.notified();
            tokio::pin!(woken);
            woken.as_mut().enable();
            if t.stopped() {
                return;
            }
            woken.await;
        },
        None => std::future::pending::<()>().await,
    }
}

pub fn stopped() -> AppError {
    AppError::Cancelled(crate::t!("core.fetch.stopped"))
}

const SPACE_MARGIN: u64 = 512 * 1024 * 1024;

pub fn free_space(path: &Path) -> Option<u64> {
    crate::seams::free_space(|| disk_free(path))
}

fn disk_free(path: &Path) -> Option<u64> {
    let disks = sysinfo::Disks::new_with_refreshed_list().ok()?;
    let probe = path.ancestors().find(|p| p.exists()).map(Path::to_path_buf).unwrap_or_else(|| path.to_path_buf());
    let probe = probe.canonicalize().unwrap_or(probe);
    disks
        .iter()
        .filter(|d| probe.starts_with(d.mount_point()))
        .max_by_key(|d| d.mount_point().as_os_str().len())
        .map(|d| d.available_space())
}

pub fn human_bytes(bytes: u64) -> String {
    let gb = bytes as f64 / 1_073_741_824.0;
    let text = if gb >= 1.0 { format!("{gb:.1} GB") } else { format!("{:.0} MB", (bytes as f64 / 1_048_576.0).max(1.0)) };
    if crate::i18n::current() == crate::i18n::Lang::Tr {
        text.replace('.', ",")
    } else {
        text
    }
}

pub fn ensure_space(dir: &Path, needed: u64) -> AppResult<()> {
    if needed == 0 {
        return Ok(());
    }
    match free_space(dir) {
        Some(free) if free < needed.saturating_add(SPACE_MARGIN) => Err(AppError::Validation(crate::t!(
            "core.fetch.no_space",
            needed = human_bytes(needed.saturating_add(SPACE_MARGIN)),
            free = human_bytes(free)
        ))),
        _ => Ok(()),
    }
}

fn write_failed(e: std::io::Error) -> AppError {
    if e.kind() == std::io::ErrorKind::StorageFull {
        AppError::Model(crate::t!("core.fetch.disk_full"))
    } else {
        AppError::Io(e)
    }
}

pub fn partial_len(dir: &Path, name: &str) -> u64 {
    fs::metadata(dir.join(format!("{name}.part"))).map(|m| m.len()).unwrap_or(0)
}

pub async fn download(
    client: &reqwest::Client,
    url: &str,
    bytes: u64,
    sha256: &str,
    dir: &Path,
    name: &str,
    progress: &(dyn Fn(u64) + Sync),
) -> AppResult<PathBuf> {
    download_controlled(client, url, bytes, sha256, dir, name, progress, None).await
}

#[allow(clippy::too_many_arguments)]
pub async fn download_controlled(
    client: &reqwest::Client,
    url: &str,
    bytes: u64,
    sha256: &str,
    dir: &Path,
    name: &str,
    progress: &(dyn Fn(u64) + Sync),
    transfer: Option<&Transfer>,
) -> AppResult<PathBuf> {
    if let Some(t) = transfer {
        t.check()?;
    }
    fs::create_dir_all(dir)?;
    let target = dir.join(format!("{name}.bin"));
    if fs::metadata(&target).map(|m| m.len() == bytes).unwrap_or(false) {
        progress(bytes);
        return Ok(target);
    }
    let partial = dir.join(format!("{name}.part"));
    let mut hasher = Sha256::new();
    let mut received = match fs::metadata(&partial) {
        Ok(m) if m.len() > 0 && m.len() < bytes => hash_existing(&partial, &mut hasher)?,
        _ => {
            let _ = fs::remove_file(&partial);
            0
        }
    };
    let url = crate::seams::download_url(url);
    let mut request = client.get(url.as_ref());
    if received > 0 {
        request = request.header(reqwest::header::RANGE, format!("bytes={received}-"));
    }
    let stop = stop_requested(transfer);
    tokio::pin!(stop);
    let response = tokio::select! {
        sent = request.send() => sent?.error_for_status()?,
        _ = &mut stop => return Err(stopped()),
    };
    let resumed = received > 0 && response.status() == reqwest::StatusCode::PARTIAL_CONTENT;
    if received > 0 && !resumed {
        hasher = Sha256::new();
        received = 0;
    }
    let file = if resumed { OpenOptions::new().append(true).open(&partial)? } else { File::create(&partial)? };
    let mut writer = BufWriter::new(file);
    let mut last = received;
    progress(received.min(bytes));
    let mut stream = response.bytes_stream();
    loop {
        let next = tokio::select! {
            next = stream.next() => next,
            _ = &mut stop => {
                writer.flush().map_err(write_failed)?;
                return Err(stopped());
            }
        };
        let Some(chunk) = next else { break };
        let chunk = match chunk {
            Ok(c) => c,
            Err(e) => {
                let _ = writer.flush();
                return Err(AppError::Network(e));
            }
        };
        received += chunk.len() as u64;
        if received > bytes {
            drop(writer);
            let _ = fs::remove_file(&partial);
            return Err(AppError::Validation(crate::t!("core.fetch.too_large")));
        }
        hasher.update(&chunk);
        writer.write_all(&chunk).map_err(write_failed)?;
        if received - last >= 512 * 1024 {
            last = received;
            progress(received);
        }
    }
    writer.flush().map_err(write_failed)?;
    drop(writer);
    if received != bytes || hex::encode(hasher.finalize()) != sha256 {
        let _ = fs::remove_file(&partial);
        return Err(AppError::Validation(crate::t!("core.fetch.verify_failed")));
    }
    fs::rename(&partial, &target)?;
    progress(bytes);
    Ok(target)
}

fn safe_join(root: &Path, relative: &Path) -> Option<PathBuf> {
    let mut out = root.to_path_buf();
    for part in relative.components() {
        match part {
            Component::Normal(p) => out.push(p),
            Component::CurDir => {}
            _ => return None,
        }
    }
    Some(out)
}

pub fn extract(archive: &Path, zip: bool, into: &Path) -> AppResult<()> {
    let _ = fs::remove_dir_all(into);
    fs::create_dir_all(into)?;
    if !zip {
        let mut tar = tar::Archive::new(flate2::read::GzDecoder::new(File::open(archive)?));
        tar.set_preserve_permissions(true);
        for entry in tar.entries()? {
            let mut entry = entry?;
            let path = entry.path()?.into_owned();
            if path.file_name().map(|n| n.to_string_lossy().starts_with("._")).unwrap_or(false) {
                continue;
            }
            entry.unpack_in(into)?;
        }
        return Ok(());
    }
    let mut zip = zip::ZipArchive::new(File::open(archive)?).map_err(|e| AppError::Model(crate::t!("core.fetch.archive_open_failed", error = e)))?;
    for i in 0..zip.len() {
        let mut file = zip.by_index(i).map_err(|e| AppError::Model(crate::t!("core.fetch.archive_read_failed", error = e)))?;
        let Some(relative) = file.enclosed_name() else { continue };
        let Some(out) = safe_join(into, &relative) else { continue };
        if file.is_dir() {
            fs::create_dir_all(&out)?;
            continue;
        }
        if let Some(parent) = out.parent() {
            fs::create_dir_all(parent)?;
        }
        let mut writer = BufWriter::new(File::create(&out)?);
        std::io::copy(&mut file, &mut writer)?;
        writer.flush()?;
        #[cfg(unix)]
        if let Some(mode) = file.unix_mode() {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&out, fs::Permissions::from_mode(mode & 0o777))?;
        }
    }
    Ok(())
}

pub fn single_child(dir: &Path) -> AppResult<PathBuf> {
    let mut dirs = fs::read_dir(dir)?.filter_map(|e| e.ok()).filter(|e| e.path().is_dir()).map(|e| e.path());
    match (dirs.next(), dirs.next()) {
        (Some(only), None) => Ok(only),
        _ => Err(AppError::Model(crate::t!("core.fetch.archive_layout"))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    mod integration {
        use super::*;

        #[test]
        fn pausing_a_stalled_download_returns_at_once_and_keeps_what_arrived() {
            const SENT: usize = 512 * 1024;
            let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
            rt.block_on(async {
                let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
                let port = listener.local_addr().unwrap().port();
                let (hold, held) = std::sync::mpsc::channel::<()>();
                let server = std::thread::spawn(move || {
                    let (mut socket, _) = listener.accept().unwrap();
                    let mut request = [0u8; 1024];
                    let _ = socket.read(&mut request);
                    socket.write_all(format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n", SENT * 2).as_bytes()).unwrap();
                    socket.write_all(&vec![7u8; SENT]).unwrap();
                    socket.flush().unwrap();
                    let _ = held.recv();
                });
                let dir = crate::testing::TempDir::new("fetch-stall");
                let dir = dir.join("model");
                let transfer = std::sync::Arc::new(Transfer::default());
                let pause = std::sync::Arc::clone(&transfer);
                let client = reqwest::Client::builder().no_proxy().build().unwrap();
                let url = format!("http://127.0.0.1:{port}/model.bin");
                let progress = move |received: u64| {
                    if received as usize >= SENT {
                        pause.request(false);
                    }
                };
                let result = download_controlled(&client, &url, (SENT * 2) as u64, &"0".repeat(64), &dir, "model", &progress, Some(&transfer)).await;
                assert!(matches!(result, Err(AppError::Cancelled(_))), "a pause ends the download as stopped");
                assert_eq!(partial_len(&dir, "model"), SENT as u64, "the part that arrived is kept for resuming");
                drop(hold);
                server.join().unwrap();
            });
        }

        #[test]
        fn a_pause_wakes_a_waiter_that_is_already_waiting_and_one_that_comes_later() {
            let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
            rt.block_on(async {
                let transfer = std::sync::Arc::new(Transfer::default());
                let waiting = {
                    let transfer = std::sync::Arc::clone(&transfer);
                    tokio::spawn(async move { stop_requested(Some(&transfer)).await })
                };
                tokio::task::yield_now().await;
                transfer.request(true);
                waiting.await.unwrap();
                stop_requested(Some(&transfer)).await;
                assert!(transfer.stopped() && transfer.discarding());
                assert!(matches!(transfer.check(), Err(AppError::Cancelled(_))));
                transfer.begin();
                assert!(!transfer.stopped() && !transfer.discarding() && transfer.check().is_ok());
            });
        }
    }
}
