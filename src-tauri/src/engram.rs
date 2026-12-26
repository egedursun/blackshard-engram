use std::fs::{self, File};
use std::io::{self, BufReader, BufWriter, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use argon2::{Algorithm, Argon2, Params, Version};
use chacha20poly1305::aead::{rand_core::RngCore, Aead, KeyInit, OsRng, Payload};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use rusqlite::{params, Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

use crate::commands::now_ms;
use crate::error::{AppError, AppResult};
use crate::profiles::{self, Profile};
use crate::state::AppState;
use crate::user_data::UserData;

pub const EXTENSION: &str = "blackshard";
const MAGIC: &[u8; 8] = b"BSENGRAM";
const FORMAT: u16 = 3;
const CHUNK: usize = 1 << 20;
const TAG: usize = 16;
const HEADER_LEN: usize = 8 + 2 + 12 + 16 + 19;
#[cfg(not(test))]
const COST: (u32, u32, u32) = (262_144, 3, 1);
#[cfg(test)]
const COST: (u32, u32, u32) = (256, 1, 1);
pub const PROGRESS_EVENT: &str = "engram://progress";
const MAX_MANIFEST_BYTES: u64 = 1 << 20;
const IMPORT_HEADROOM: u64 = 256 << 20;
const DIR_COST: u64 = 512;
const MAX_COST_MEMORY: u32 = 1 << 20;
const MAX_COST_PASSES: u32 = 16;
const MAX_COST_LANES: u32 = 16;
const SKIP_ROOT: &[&str] = &["bifrost", "blackshard.db", "blackshard.db-wal", "blackshard.db-shm", "blackshard.db-journal", "blackshard.db.before-update", "blackshard.db.restoring"];

static BUSY: AtomicBool = AtomicBool::new(false);
static CANCEL: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Stats {
    pub answers: i64,
    pub memories: i64,
    pub writings: i64,
    pub experiences: i64,
    pub photos: i64,
    pub chats: i64,
    #[serde(default)]
    pub people: i64,
    #[serde(default)]
    pub anecdotes: i64,
    #[serde(default)]
    pub videos: i64,
    #[serde(default)]
    pub audios: i64,
    pub voice: bool,
    pub face: bool,
    #[serde(default)]
    pub body: bool,
    #[serde(default)]
    pub dna: i64,
    pub bytes: u64,
    pub files: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SealedHex {
    kdf: String,
    salt: String,
    nonce: String,
    wrapped: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Manifest {
    format: u16,
    app_version: String,
    db_version: i64,
    exported_at: i64,
    profile_id: String,
    name: String,
    birth_date: Option<String>,
    created_at: i64,
    credentials: SealedHex,
    stats: Stats,
    #[serde(default)]
    language: Option<String>,
    #[serde(default)]
    gender: Option<String>,
    #[serde(default)]
    ancestors: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Preview {
    pub name: String,
    pub birth_date: Option<String>,
    pub exported_at: i64,
    pub app_version: String,
    pub stats: Stats,
    pub file_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub op: &'static str,
    pub phase: &'static str,
    pub done: u64,
    pub total: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Estimate {
    pub bytes: u64,
    pub files: u64,
    pub last_export: Option<i64>,
}

struct Busy;

impl Busy {
    fn take() -> AppResult<Self> {
        if BUSY.swap(true, Ordering::SeqCst) {
            return Err(AppError::Validation(crate::t!("core.engram.busy")));
        }
        CANCEL.store(false, Ordering::SeqCst);
        Ok(Busy)
    }
}

impl Drop for Busy {
    fn drop(&mut self) {
        BUSY.store(false, Ordering::SeqCst);
        CANCEL.store(false, Ordering::SeqCst);
    }
}

fn cancelled() -> io::Error {
    io::Error::new(io::ErrorKind::Interrupted, "engram-cancelled")
}

fn map_io(err: io::Error) -> AppError {
    if err.kind() == io::ErrorKind::Interrupted && err.to_string() == "engram-cancelled" {
        return AppError::Validation(crate::t!("core.engram.cancelled"));
    }
    if err.kind() == io::ErrorKind::InvalidData && err.to_string() == "engram-password" {
        return AppError::Validation(crate::t!("core.engram.wrong_password"));
    }
    if err.kind() == io::ErrorKind::InvalidData && err.to_string() == "engram-corrupt" {
        return AppError::Validation(crate::t!("core.engram.corrupt_or_incomplete"));
    }
    AppError::Io(err)
}

fn random<const N: usize>() -> [u8; N] {
    let mut out = [0u8; N];
    OsRng.fill_bytes(&mut out);
    out
}

fn derive(password: &str, salt: &[u8], cost: (u32, u32, u32)) -> AppResult<Zeroizing<[u8; 32]>> {
    let params = Params::new(cost.0, cost.1, cost.2, Some(32)).map_err(|e| AppError::Internal(e.to_string()))?;
    let mut out = Zeroizing::new([0u8; 32]);
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
        .hash_password_into(password.as_bytes(), salt, out.as_mut())
        .map_err(|e| AppError::Internal(e.to_string()))?;
    Ok(out)
}

fn nonce(prefix: &[u8; 19], counter: u32, last: bool) -> [u8; 24] {
    let mut n = [0u8; 24];
    n[..19].copy_from_slice(prefix);
    n[19..23].copy_from_slice(&counter.to_be_bytes());
    n[23] = last as u8;
    n
}

struct Sealer<W: Write> {
    inner: W,
    cipher: XChaCha20Poly1305,
    prefix: [u8; 19],
    aad: Vec<u8>,
    counter: u32,
    buf: Vec<u8>,
}

impl<W: Write> Sealer<W> {
    fn create(mut inner: W, password: &str) -> AppResult<Self> {
        let salt = random::<16>();
        let prefix = random::<19>();
        let mut header = Vec::with_capacity(HEADER_LEN);
        header.extend_from_slice(MAGIC);
        header.extend_from_slice(&FORMAT.to_le_bytes());
        header.extend_from_slice(&COST.0.to_le_bytes());
        header.extend_from_slice(&COST.1.to_le_bytes());
        header.extend_from_slice(&COST.2.to_le_bytes());
        header.extend_from_slice(&salt);
        header.extend_from_slice(&prefix);
        inner.write_all(&header)?;
        let key = derive(password, &salt, COST)?;
        Ok(Self { inner, cipher: XChaCha20Poly1305::new(key.as_ref().into()), prefix, aad: header, counter: 0, buf: Vec::with_capacity(CHUNK * 2) })
    }

    fn seal(&mut self, len: usize, last: bool) -> io::Result<()> {
        let n = nonce(&self.prefix, self.counter, last);
        let ct = self
            .cipher
            .encrypt(XNonce::from_slice(&n), Payload { msg: &self.buf[..len], aad: &self.aad })
            .map_err(|_| io::Error::other("engram-encrypt"))?;
        self.inner.write_all(&ct)?;
        self.buf.drain(..len);
        self.counter = self.counter.checked_add(1).ok_or_else(|| io::Error::other("engram-too-large"))?;
        Ok(())
    }

    fn finish(mut self) -> io::Result<W> {
        let len = self.buf.len();
        self.seal(len, true)?;
        self.inner.flush()?;
        Ok(self.inner)
    }
}

impl<W: Write> Write for Sealer<W> {
    fn write(&mut self, data: &[u8]) -> io::Result<usize> {
        if CANCEL.load(Ordering::Relaxed) {
            return Err(cancelled());
        }
        self.buf.extend_from_slice(data);
        while self.buf.len() > CHUNK {
            self.seal(CHUNK, false)?;
        }
        Ok(data.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

struct Opener<R: Read> {
    inner: R,
    cipher: XChaCha20Poly1305,
    prefix: [u8; 19],
    aad: Vec<u8>,
    counter: u32,
    plain: Vec<u8>,
    pos: usize,
    ahead: Option<Vec<u8>>,
    done: bool,
}

fn read_full<R: Read>(r: &mut R, want: usize) -> io::Result<Vec<u8>> {
    let mut out = vec![0u8; want];
    let mut got = 0;
    while got < want {
        let n = r.read(&mut out[got..])?;
        if n == 0 {
            break;
        }
        got += n;
    }
    out.truncate(got);
    Ok(out)
}

impl<R: Read> Opener<R> {
    fn open(mut inner: R, password: &str) -> AppResult<Self> {
        let header = read_full(&mut inner, HEADER_LEN).map_err(AppError::Io)?;
        if header.len() != HEADER_LEN || &header[..8] != MAGIC {
            return Err(AppError::Validation(crate::t!("core.engram.not_engram")));
        }
        let format = u16::from_le_bytes([header[8], header[9]]);
        if format > FORMAT {
            return Err(AppError::Validation(crate::t!("core.engram.too_new")));
        }
        let word = |i: usize| u32::from_le_bytes([header[i], header[i + 1], header[i + 2], header[i + 3]]);
        let cost = (word(10), word(14), word(18));
        if cost.0 > MAX_COST_MEMORY || cost.1 > MAX_COST_PASSES || cost.2 > MAX_COST_LANES {
            return Err(AppError::Validation(crate::t!("core.engram.corrupt")));
        }
        let mut prefix = [0u8; 19];
        prefix.copy_from_slice(&header[38..57]);
        let key = derive(password, &header[22..38], cost).map_err(|_| corrupt())?;
        Ok(Self { inner, cipher: XChaCha20Poly1305::new(key.as_ref().into()), prefix, aad: header, counter: 0, plain: Vec::new(), pos: 0, ahead: None, done: false })
    }

    fn fill(&mut self) -> io::Result<()> {
        let current = match self.ahead.take() {
            Some(c) => c,
            None => read_full(&mut self.inner, CHUNK + TAG)?,
        };
        if current.len() < TAG {
            return Err(io::Error::new(io::ErrorKind::InvalidData, "engram-corrupt"));
        }
        let next = read_full(&mut self.inner, CHUNK + TAG)?;
        let last = next.is_empty();
        if !last && current.len() != CHUNK + TAG {
            return Err(io::Error::new(io::ErrorKind::InvalidData, "engram-corrupt"));
        }
        let n = nonce(&self.prefix, self.counter, last);
        let plain = self.cipher.decrypt(XNonce::from_slice(&n), Payload { msg: &current, aad: &self.aad }).map_err(|_| {
            let reason = if self.counter == 0 { "engram-password" } else { "engram-corrupt" };
            io::Error::new(io::ErrorKind::InvalidData, reason)
        })?;
        self.counter += 1;
        self.plain = plain;
        self.pos = 0;
        self.done = last;
        if !last {
            self.ahead = Some(next);
        }
        Ok(())
    }
}

impl<R: Read> Read for Opener<R> {
    fn read(&mut self, out: &mut [u8]) -> io::Result<usize> {
        if CANCEL.load(Ordering::Relaxed) {
            return Err(cancelled());
        }
        while self.pos >= self.plain.len() {
            if self.done {
                return Ok(0);
            }
            self.fill()?;
        }
        let n = out.len().min(self.plain.len() - self.pos);
        out[..n].copy_from_slice(&self.plain[self.pos..self.pos + n]);
        self.pos += n;
        Ok(n)
    }
}

struct Meter<'a> {
    done: u64,
    total: u64,
    last: Instant,
    report: &'a dyn Fn(u64, u64),
}

impl Meter<'_> {
    fn add(&mut self, n: u64) {
        self.done += n;
        if self.last.elapsed() >= Duration::from_millis(150) {
            self.last = Instant::now();
            (self.report)(self.done.min(self.total), self.total);
        }
    }
}

struct Counted<'a, 'b, R: Read> {
    inner: R,
    meter: &'a mut Meter<'b>,
}

impl<R: Read> Read for Counted<'_, '_, R> {
    fn read(&mut self, out: &mut [u8]) -> io::Result<usize> {
        if CANCEL.load(Ordering::Relaxed) {
            return Err(cancelled());
        }
        let n = self.inner.read(out)?;
        self.meter.add(n as u64);
        Ok(n)
    }
}

pub(crate) fn temp_dir(users_root: &Path, tag: &str) -> AppResult<PathBuf> {
    let dir = users_root.join(format!(".engram-{tag}-{}", hex::encode(random::<6>())));
    fs::create_dir_all(&dir)?;
    Ok(dir)
}

pub(crate) fn skip(rel: &Path, path: &Path) -> bool {
    let mut parts = rel.components();
    let first = parts.next().map(|c| c.as_os_str().to_string_lossy().into_owned()).unwrap_or_default();
    let second = parts.next().map(|c| c.as_os_str().to_string_lossy().into_owned());
    if second.is_none() && SKIP_ROOT.contains(&first.as_str()) {
        return true;
    }
    if first == "bifrost" || first == "engines" || first == crate::collective::LOCAL_DIR || first == crate::tools::computer::room::DIR {
        return true;
    }
    if first == "dna" && matches!(second.as_deref(), Some("work" | "incoming")) {
        return true;
    }
    rel.as_os_str() == "data.db" && fs::metadata(path).map(|m| m.len() == 0).unwrap_or(false)
}

fn snapshot_tree(root: &Path, dest: &Path, leave: Option<&Path>) -> AppResult<(u64, u64)> {
    let mut bytes = 0u64;
    let mut files = 0u64;
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        for entry in fs::read_dir(&dir)? {
            let entry = entry?;
            let path = entry.path();
            let rel = path.strip_prefix(root).map_err(|_| AppError::Internal(crate::t!("core.engram.path_unresolved")))?.to_path_buf();
            if skip(&rel, &path) || leave.is_some_and(|l| rel.starts_with(l)) {
                continue;
            }
            let kind = entry.file_type()?;
            if kind.is_symlink() {
                continue;
            }
            let target = dest.join(&rel);
            if kind.is_dir() {
                fs::create_dir_all(&target)?;
                stack.push(path);
            } else if kind.is_file() {
                if let Some(parent) = target.parent() {
                    fs::create_dir_all(parent)?;
                }
                if fs::hard_link(&path, &target).is_err() {
                    fs::copy(&path, &target)?;
                }
                bytes += fs::metadata(&target)?.len();
                files += 1;
            }
        }
    }
    Ok((bytes, files))
}

fn list_files(root: &Path) -> AppResult<Vec<(PathBuf, u64)>> {
    let mut out = Vec::new();
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        for entry in fs::read_dir(&dir)? {
            let entry = entry?;
            let kind = entry.file_type()?;
            if kind.is_dir() {
                stack.push(entry.path());
            } else if kind.is_file() {
                let path = entry.path();
                let rel = path.strip_prefix(root).map_err(|_| AppError::Internal(crate::t!("core.engram.path_unresolved")))?.to_path_buf();
                out.push((rel, entry.metadata()?.len()));
            }
        }
    }
    out.sort();
    Ok(out)
}

pub(crate) fn stats_of(conn: &Connection, bytes: u64, files: u64) -> AppResult<Stats> {
    let count = |sql: &str| -> AppResult<i64> { Ok(conn.query_row(sql, [], |r| r.get::<_, i64>(0))?) };
    Ok(Stats {
        answers: count("SELECT COUNT(*) FROM answers")?,
        memories: count("SELECT COUNT(*) FROM memories")?,
        writings: count("SELECT COUNT(*) FROM writings")?,
        experiences: count("SELECT COUNT(*) FROM experiences")?,
        photos: count("SELECT COUNT(*) FROM photos")?,
        chats: count("SELECT COUNT(*) FROM chat_sessions")?,
        people: count("SELECT COUNT(*) FROM people")?,
        anecdotes: count("SELECT COUNT(*) FROM anecdotes")?,
        videos: count("SELECT COUNT(*) FROM media WHERE kind = 'video'")?,
        audios: count("SELECT COUNT(*) FROM media WHERE kind = 'audio'")?,
        voice: count("SELECT COUNT(*) FROM voice_clone")? > 0,
        face: count("SELECT COUNT(*) FROM face_clone")? > 0,
        body: count("SELECT COUNT(*) FROM body_clone")? > 0,
        dna: count("SELECT COUNT(*) FROM dna_files")?,
        bytes,
        files,
    })
}

fn tree_size(root: &Path) -> AppResult<(u64, u64)> {
    let mut bytes = 0u64;
    let mut files = 0u64;
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        for entry in fs::read_dir(&dir)? {
            let entry = entry?;
            let path = entry.path();
            let rel = path.strip_prefix(root).map_err(|_| AppError::Internal(crate::t!("core.engram.path_unresolved")))?.to_path_buf();
            if skip(&rel, &path) {
                continue;
            }
            let kind = entry.file_type()?;
            if kind.is_dir() {
                stack.push(path);
            } else if kind.is_file() {
                bytes += entry.metadata()?.len();
                files += 1;
            }
        }
    }
    Ok((bytes, files))
}

fn append_file<W: Write>(builder: &mut tar::Builder<W>, name: &str, path: &Path, len: u64, meter: &mut Meter<'_>) -> AppResult<()> {
    let mut header = tar::Header::new_gnu();
    header.set_size(len);
    header.set_mode(0o600);
    header.set_mtime(0);
    header.set_entry_type(tar::EntryType::Regular);
    let file = File::open(path)?;
    let reader = Counted { inner: BufReader::with_capacity(1 << 20, file).take(len), meter };
    builder.append_data(&mut header, name, reader).map_err(map_io)?;
    Ok(())
}

pub(crate) struct MadeEntry {
    pub name: String,
    pub path: Option<PathBuf>,
    pub len: u64,
}

pub(crate) fn made_entries(conn: &Connection) -> AppResult<Vec<MadeEntry>> {
    let rows: Vec<(String, String)> = conn.prepare("SELECT id, path FROM agent_made_files ORDER BY id")?.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<Result<_, _>>()?;
    let mut out = Vec::new();
    for (id, recorded) in rows {
        let path = PathBuf::from(&recorded);
        let Ok(meta) = fs::symlink_metadata(&path) else { continue };
        let Some(base) = path.file_name().map(|n| n.to_string_lossy().into_owned()) else { continue };
        let top = format!("made/{id}/{base}");
        if meta.is_file() {
            out.push(MadeEntry { name: top, path: Some(path), len: meta.len() });
        } else if meta.is_dir() {
            out.push(MadeEntry { name: format!("{top}/"), path: None, len: 0 });
            let mut stack = vec![path.clone()];
            while let Some(dir) = stack.pop() {
                let Ok(list) = fs::read_dir(&dir) else { continue };
                for entry in list.flatten() {
                    let Ok(kind) = entry.file_type() else { continue };
                    let inner = entry.path();
                    let Ok(rel) = inner.strip_prefix(&path) else { continue };
                    let name = format!("{top}/{}", rel.to_string_lossy().replace('\\', "/"));
                    if kind.is_dir() {
                        out.push(MadeEntry { name: format!("{name}/"), path: None, len: 0 });
                        stack.push(inner);
                    } else if kind.is_file() {
                        let len = entry.metadata().map(|m| m.len()).unwrap_or(0);
                        out.push(MadeEntry { name, path: Some(inner), len });
                    }
                }
            }
        }
    }
    Ok(out)
}

struct Digest {
    hex: String,
    entries: usize,
    bytes: u64,
}

fn tree_digest(path: &Path, limit: Option<(usize, u64)>) -> Option<Digest> {
    use sha2::{Digest as _, Sha256};
    let (max_entries, max_bytes) = limit.unwrap_or((usize::MAX, u64::MAX));
    let mut files: Vec<(String, PathBuf)> = Vec::new();
    let mut bytes = 0u64;
    let meta = fs::symlink_metadata(path).ok()?;
    if meta.is_file() {
        bytes = meta.len();
        files.push((String::new(), path.to_path_buf()));
    } else if meta.is_dir() {
        let mut stack = vec![path.to_path_buf()];
        while let Some(dir) = stack.pop() {
            for entry in fs::read_dir(&dir).ok()?.flatten() {
                let kind = entry.file_type().ok()?;
                let inner = entry.path();
                let rel = inner.strip_prefix(path).ok()?.to_string_lossy().replace('\\', "/");
                if kind.is_dir() {
                    files.push((format!("{rel}/"), PathBuf::new()));
                    stack.push(inner);
                } else if kind.is_file() {
                    bytes = bytes.saturating_add(entry.metadata().ok()?.len());
                    files.push((rel, inner));
                }
                if files.len() > max_entries || bytes > max_bytes {
                    return None;
                }
            }
        }
    } else {
        return None;
    }
    if files.len() > max_entries || bytes > max_bytes {
        return None;
    }
    files.sort();
    let mut hasher = Sha256::new();
    for (rel, file) in &files {
        hasher.update(rel.as_bytes());
        hasher.update([0]);
        if !file.as_os_str().is_empty() {
            let mut reader = BufReader::new(File::open(file).ok()?);
            io::copy(&mut reader, &mut hasher).ok()?;
        }
        hasher.update([1]);
    }
    Some(Digest { hex: hex::encode(hasher.finalize()), entries: files.len(), bytes })
}

fn free_target(conn: &Connection, dir: &Path, name: &str) -> AppResult<PathBuf> {
    let stem = Path::new(name).file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_else(|| name.to_string());
    let ext = Path::new(name).extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    for n in 1.. {
        let candidate = if n == 1 { dir.join(name) } else { dir.join(format!("{stem} ({n}){ext}")) };
        let taken: bool = conn.query_row("SELECT EXISTS(SELECT 1 FROM agent_made_files WHERE path = ?1)", params![crate::tools::computer::made::key(&candidate)], |r| r.get(0))?;
        if !taken && fs::symlink_metadata(&candidate).is_err() {
            return Ok(candidate);
        }
    }
    unreachable!()
}

fn place_made(conn: &Connection, made_root: &Path) -> AppResult<()> {
    let mut arrived = std::collections::HashSet::new();
    if made_root.is_dir() {
        let workspace = crate::tools::computer::Settings::default().workspace();
        for entry in fs::read_dir(made_root)?.flatten() {
            let id = entry.file_name().to_string_lossy().into_owned();
            if !crate::chat::store::is_id(&id) {
                continue;
            }
            let Some(item) = fs::read_dir(entry.path())?.flatten().next() else { continue };
            let recorded: Option<String> = conn.query_row("SELECT path FROM agent_made_files WHERE id = ?1", params![id], |r| r.get(0)).ok();
            let Some(recorded) = recorded else { continue };
            arrived.insert(id.clone());
            if let Some(came) = tree_digest(&item.path(), None) {
                if tree_digest(Path::new(&recorded), Some((came.entries, came.bytes))).is_some_and(|there| there.hex == came.hex) {
                    continue;
                }
            }
            fs::create_dir_all(&workspace)?;
            let target = free_target(conn, &workspace, &item.file_name().to_string_lossy())?;
            crate::tools::computer::checkpoints::relocate(&item.path(), &target)?;
            conn.execute("UPDATE agent_made_files SET path = ?2 WHERE id = ?1", params![id, crate::tools::computer::made::key(&target)])?;
        }
    }
    let ids: Vec<String> = conn.prepare("SELECT id FROM agent_made_files")?.query_map([], |r| r.get(0))?.collect::<Result<_, _>>()?;
    for id in ids.into_iter().filter(|id| !arrived.contains(id)) {
        conn.execute("DELETE FROM agent_made_files WHERE id = ?1", params![id])?;
    }
    Ok(())
}

pub const SWITCHED_OFF: &str = "engram.switched_off";

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct SwitchedOff {
    pub specters: bool,
    pub server: bool,
    pub keys: usize,
    pub computer: bool,
    pub servers: usize,
    pub triggers: usize,
    pub rules: usize,
}

impl SwitchedOff {
    fn any(&self) -> bool {
        self.specters || self.server || self.keys > 0 || self.computer || self.servers > 0 || self.triggers > 0 || self.rules > 0
    }
}

fn switch_off(conn: &Connection, now: i64) -> AppResult<SwitchedOff> {
    use crate::tools::{computer, registry};
    let mut off = SwitchedOff { specters: crate::specters::turn_all_off(conn)?, ..Default::default() };
    if crate::serve::store::config_saved(conn)? {
        let config = crate::serve::store::load_config(conn)?;
        off.server = config.enabled || config.lan;
        crate::serve::store::save_config(conn, crate::serve::store::Config { enabled: false, lan: false, ..config })?;
    }
    off.keys = crate::serve::store::expire_all(conn, now)?;
    let before = computer::parse(crate::db::get_setting(conn, computer::SETTING)?.as_deref());
    let safest = computer::Settings { mode: computer::Mode::Ask, network: false, ..computer::Settings::default() };
    off.computer = before.mode == computer::Mode::Full || before.network || before.workspace() != safest.workspace();
    crate::db::set_setting(conn, computer::SETTING, &serde_json::to_string(&safest).map_err(|e| AppError::Internal(e.to_string()))?)?;
    if let Some(raw) = crate::db::get_setting(conn, registry::SETTING)? {
        if let Ok(serde_json::Value::Array(mut entries)) = serde_json::from_str::<serde_json::Value>(&raw) {
            for entry in entries.iter_mut() {
                let Some(fields) = entry.as_object_mut() else { continue };
                if fields.get("enabled") != Some(&serde_json::Value::Bool(true)) {
                    continue;
                }
                let builtin = fields.get("transport").and_then(|t| t.get("type")).and_then(|t| t.as_str()) == Some("builtin");
                let id = fields.get("id").and_then(|i| i.as_str()).unwrap_or_default();
                if builtin && !matches!(id, registry::SYSTEM | registry::SCREEN) {
                    continue;
                }
                fields.insert("enabled".into(), serde_json::Value::Bool(false));
                if builtin {
                    off.computer = true;
                } else {
                    off.servers += 1;
                }
            }
            crate::db::set_setting(conn, registry::SETTING, &serde_json::Value::Array(entries).to_string())?;
        }
    }
    off.triggers = conn.execute("UPDATE agent_triggers SET enabled = 0 WHERE enabled = 1", [])?;
    off.rules = crate::db::get_setting(conn, computer::rules::SETTING)?
        .and_then(|raw| serde_json::from_str::<Vec<serde_json::Value>>(&raw).ok())
        .map_or(0, |rules| rules.len());
    if off.any() {
        crate::db::set_setting(conn, SWITCHED_OFF, &serde_json::to_string(&off).map_err(|e| AppError::Internal(e.to_string()))?)?;
    }
    Ok(off)
}

pub fn validate_file_password(password: &str) -> AppResult<()> {
    crate::vault::validate_password(password)?;
    if password == crate::vault::LEGACY_PASSWORD {
        return Err(AppError::Validation(crate::t!("core.state.public_temp_password")));
    }
    Ok(())
}

pub const AFTER_TABLES: &[&str] = &[
    "post_experience_segments", "post_experiences", "post_anecdotes", "post_people", "post_writings", "post_memories", "post_forgotten", "post_text_index_state", "post_people_index_state",
    "agent_task_notes", "agent_tasks", "agent_trigger_runs", "agent_triggers", "agent_helper_runs", "agent_file_checkpoints", "agent_made_files", "agent_image_ai", "agent_index_state", "agent_memory",
    "agent_media_ai_segments", "agent_media_ai_runs", "agent_media_index_state", "artifact_versions", "artifacts", "drawing_ai", "drawing_index_state", "drawings", "song_index_state", "songs",
    "collective_room_said", "collective_room_people", "collective_rooms", "collective_rooms_in", "collective_offers", "collective_letters", "collective_messages", "collective_threads", "collective_people", "chat_summary_parts", "chat_messages", "chat_sessions",
];

pub fn strip_after(conn: &Connection) -> AppResult<()> {
    for table in AFTER_TABLES {
        conn.execute(&format!("DELETE FROM {table}"), [])?;
    }
    conn.execute("DELETE FROM settings WHERE key LIKE 'serve.work.%' OR key LIKE 'search.kesit_backfill.%'", [])?;
    Ok(())
}

#[cfg(test)]
pub fn export(state: &AppState, path: &Path, password: &str, file_password: &str, report: &dyn Fn(Progress)) -> AppResult<()> {
    export_with(state, path, password, file_password, true, report)
}

pub fn export_with(state: &AppState, path: &Path, password: &str, file_password: &str, include_after: bool, report: &dyn Fn(Progress)) -> AppResult<()> {
    validate_file_password(file_password)?;
    let _busy = Busy::take()?;
    let data = state.active_data()?;
    let profile_id = data.profile_id.clone();
    let vault = state.unlock(&profile_id, password, now_ms())?;
    let (profile, ancestors) = {
        let conn = state.registry_conn()?;
        let profile = profiles::get(&conn, &profile_id)?.ok_or_else(|| AppError::Validation(crate::t!("core.profile.not_found")))?;
        (profile, profiles::ancestors(&conn, &profile_id)?)
    };
    let sealed = vault.reseal(file_password)?;
    report(Progress { op: "export", phase: "prepare", done: 0, total: 0 });
    let root = state.users_root.join(&profile_id);
    let work = temp_dir(&state.users_root, "export")?;
    let result = (|| -> AppResult<()> {
        let db_path = work.join("profile.db");
        let files_root = work.join("files");
        fs::create_dir_all(&files_root)?;
        let after_dir = crate::chat::chat_dir(&data).strip_prefix(&root).map(Path::to_path_buf).ok();
        let (file_bytes, file_count) = {
            let conn = data.conn()?;
            conn.execute("VACUUM INTO ?1", params![db_path.to_string_lossy()])?;
            snapshot_tree(&root, &files_root, if include_after { None } else { after_dir.as_deref() })?
        };
        if !include_after {
            let copy = Connection::open(&db_path)?;
            strip_after(&copy)?;
            copy.execute_batch("VACUUM")?;
        }
        let db_version: i64 = {
            let snap = Connection::open_with_flags(&db_path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
            snap.pragma_query_value(None, "user_version", |r| r.get(0))?
        };
        let db_len = fs::metadata(&db_path)?.len();
        let (stats, made) = {
            let snap = Connection::open_with_flags(&db_path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
            let made = made_entries(&snap)?;
            let made_bytes: u64 = made.iter().map(|m| m.len).sum();
            (stats_of(&snap, file_bytes + db_len + made_bytes, file_count)?, made)
        };
        let manifest = Manifest {
            format: FORMAT,
            app_version: crate::VERSION.into(),
            db_version,
            exported_at: now_ms(),
            profile_id: profile.id.clone(),
            name: profile.display_name.clone(),
            birth_date: profile.birth_date.clone(),
            created_at: profile.created_at,
            credentials: SealedHex { kdf: crate::vault::KDF.to_string(), salt: hex::encode(&sealed.salt), nonce: hex::encode(&sealed.nonce), wrapped: hex::encode(&sealed.wrapped) },
            stats: stats.clone(),
            language: Some(profile.language.clone()),
            gender: Some(profile.gender.code().to_string()),
            ancestors: ancestors.clone(),
        };
        if let Some(free) = path.parent().and_then(crate::fetch::free_space) {
            if free < stats.bytes + (64 << 20) {
                return Err(AppError::Validation(crate::t!("core.engram.export_no_space")));
            }
        }
        let partial = path.with_extension(format!("{EXTENSION}.partial"));
        let written = (|| -> AppResult<()> {
            let file = BufWriter::with_capacity(1 << 20, File::create(&partial)?);
            let sealer = Sealer::create(file, file_password)?;
            let mut zip = zstd::stream::write::Encoder::new(sealer, 3).map_err(map_io)?;
            let total = stats.bytes;
            let tick = |done: u64, total: u64| report(Progress { op: "export", phase: "write", done, total });
            let mut meter = Meter { done: 0, total, last: Instant::now(), report: &tick };
            {
                let mut builder = tar::Builder::new(&mut zip);
                let json = serde_json::to_vec(&manifest).map_err(|e| AppError::Internal(e.to_string()))?;
                let mut header = tar::Header::new_gnu();
                header.set_size(json.len() as u64);
                header.set_mode(0o600);
                header.set_entry_type(tar::EntryType::Regular);
                builder.append_data(&mut header, "manifest.json", json.as_slice()).map_err(map_io)?;
                append_file(&mut builder, "profile.db", &db_path, db_len, &mut meter)?;
                for (rel, len) in list_files(&files_root)? {
                    let name = format!("files/{}", rel.to_string_lossy().replace('\\', "/"));
                    append_file(&mut builder, &name, &files_root.join(&rel), len, &mut meter)?;
                }
                for entry in &made {
                    match &entry.path {
                        Some(file) => append_file(&mut builder, &entry.name, file, entry.len, &mut meter)?,
                        None => {
                            let mut header = tar::Header::new_gnu();
                            header.set_size(0);
                            header.set_mode(0o700);
                            header.set_mtime(0);
                            header.set_entry_type(tar::EntryType::Directory);
                            builder.append_data(&mut header, &entry.name, io::empty()).map_err(map_io)?;
                        }
                    }
                }
                builder.finish().map_err(map_io)?;
            }
            let sealer = zip.finish().map_err(map_io)?;
            let mut file = sealer.finish().map_err(map_io)?;
            file.flush()?;
            file.get_ref().sync_all()?;
            report(Progress { op: "export", phase: "finish", done: total, total });
            Ok(())
        })();
        let entries = 2 + file_count + made.len() as u64;
        let written = written.and_then(|_| verify_written(&partial, file_password, &profile_id, entries, stats.bytes, report));
        if let Err(e) = written {
            let _ = fs::remove_file(&partial);
            return Err(e);
        }
        fs::rename(&partial, path)?;
        {
            let conn = data.conn()?;
            crate::db::set_setting(&conn, "engram.last_export", &now_ms().to_string())?;
        }
        state.search.brain_changed();
        Ok(())
    })();
    let _ = fs::remove_dir_all(&work);
    result
}

fn verify_written(path: &Path, password: &str, profile_id: &str, entries: u64, total: u64, report: &dyn Fn(Progress)) -> AppResult<()> {
    let unverified = || AppError::Validation(crate::t!("core.engram.export_unverified"));
    let keep_cancel = |e: AppError| if CANCEL.load(Ordering::SeqCst) { e } else { unverified() };
    let mut archive = open_archive(path, password).map_err(keep_cancel)?;
    let mut list = archive.entries().map_err(map_io).map_err(keep_cancel)?;
    let manifest = read_manifest(&mut list).map_err(keep_cancel)?;
    if manifest.profile_id != profile_id {
        return Err(unverified());
    }
    let tick = |done: u64, total: u64| report(Progress { op: "export", phase: "read", done, total });
    let mut meter = Meter { done: 0, total, last: Instant::now(), report: &tick };
    let mut seen = 1u64;
    for entry in list {
        let mut entry = entry.map_err(map_io).map_err(keep_cancel)?;
        let size = entry.header().entry_size().map_err(map_io).map_err(keep_cancel)?;
        let read = io::copy(&mut Counted { inner: &mut entry, meter: &mut meter }, &mut io::sink()).map_err(map_io).map_err(keep_cancel)?;
        if read != size {
            return Err(unverified());
        }
        seen += 1;
    }
    if seen != entries {
        return Err(unverified());
    }
    Ok(())
}

fn read_manifest<R: Read>(entries: &mut tar::Entries<'_, R>) -> AppResult<Manifest> {
    let mut first = entries.next().ok_or_else(|| AppError::Validation(crate::t!("core.engram.empty")))?.map_err(map_io)?;
    if first.path().map_err(map_io)?.as_os_str() != "manifest.json" {
        return Err(AppError::Validation(crate::t!("core.engram.corrupt")));
    }
    if first.header().entry_size().map_err(map_io)? > MAX_MANIFEST_BYTES {
        return Err(AppError::Validation(crate::t!("core.engram.corrupt")));
    }
    let mut json = Vec::new();
    (&mut first).take(MAX_MANIFEST_BYTES).read_to_end(&mut json).map_err(map_io)?;
    let mut manifest: Manifest = serde_json::from_slice(&json).map_err(|_| AppError::Validation(crate::t!("core.engram.corrupt")))?;
    if manifest.format > FORMAT || manifest.db_version > crate::db::latest_version() {
        return Err(AppError::Validation(crate::t!("core.engram.too_new")));
    }
    if !profiles::is_valid_id(&manifest.profile_id) || !manifest.ancestors.iter().all(|id| profiles::is_valid_id(id)) {
        return Err(AppError::Validation(crate::t!("core.engram.corrupt")));
    }
    manifest.name = profiles::normalize_name(&manifest.name).map_err(|_| AppError::Validation(crate::t!("core.engram.corrupt")))?;
    manifest.birth_date = manifest.birth_date.filter(|date| crate::memory::validate_birth_date(date).is_ok());
    Ok(manifest)
}

fn sealed_of(m: &Manifest) -> AppResult<crate::vault::Sealed> {
    let bad = |_| AppError::Validation(crate::t!("core.engram.corrupt"));
    Ok(crate::vault::Sealed {
        salt: hex::decode(&m.credentials.salt).map_err(bad)?,
        nonce: hex::decode(&m.credentials.nonce).map_err(bad)?,
        wrapped: hex::decode(&m.credentials.wrapped).map_err(bad)?,
    })
}

type Archive = tar::Archive<zstd::stream::read::Decoder<'static, BufReader<Opener<BufReader<File>>>>>;

fn open_archive(path: &Path, password: &str) -> AppResult<Archive> {
    let file = File::open(path).map_err(|_| AppError::Validation(crate::t!("core.engram.open_failed")))?;
    let opener = Opener::open(BufReader::with_capacity(1 << 20, file), password).map_err(|e| match e {
        AppError::Io(err) => map_io(err),
        other => other,
    })?;
    let decoder = zstd::stream::read::Decoder::new(opener).map_err(map_io)?;
    Ok(tar::Archive::new(decoder))
}

pub fn inspect(path: &Path, password: &str) -> AppResult<Preview> {
    let file_bytes = fs::metadata(path).map(|m| m.len()).unwrap_or(0);
    let mut archive = open_archive(path, password)?;
    let mut entries = archive.entries().map_err(map_io)?;
    let manifest = read_manifest(&mut entries)?;
    Ok(Preview { name: manifest.name, birth_date: manifest.birth_date, exported_at: manifest.exported_at, app_version: manifest.app_version, stats: manifest.stats, file_bytes })
}

fn safe_rel(path: &Path) -> Option<PathBuf> {
    let mut out = PathBuf::new();
    for c in path.components() {
        match c {
            Component::Normal(p) => out.push(p),
            _ => return None,
        }
    }
    if out.as_os_str().is_empty() {
        None
    } else {
        Some(out)
    }
}

fn unique_name(conn: &Connection, base: &str) -> AppResult<String> {
    if !profiles::name_taken(conn, base)? {
        return Ok(base.to_string());
    }
    let base: String = base.chars().take(profiles::MAX_NAME_CHARS - 8).collect();
    for n in 2..1000 {
        let candidate = format!("{base} ({n})");
        if !profiles::name_taken(conn, &candidate)? {
            return Ok(candidate);
        }
    }
    Err(AppError::Validation(crate::t!("core.engram.no_free_name")))
}

pub(crate) fn corrupt() -> AppError {
    AppError::Validation(crate::t!("core.engram.corrupt"))
}

fn verify_database(path: &Path) -> AppResult<()> {
    let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX)?;
    conn.pragma_update(None, "trusted_schema", "OFF")?;
    let version: i64 = conn.pragma_query_value(None, "user_version", |r| r.get(0))?;
    let active: i64 = conn.query_row("SELECT COUNT(*) FROM sqlite_master WHERE type IN ('trigger', 'view')", [], |r| r.get(0))?;
    let integrity: String = conn.query_row("PRAGMA integrity_check(1)", [], |r| r.get(0))?;
    if version > crate::db::latest_version() || active > 0 || integrity != "ok" {
        return Err(corrupt());
    }
    Ok(())
}

pub(crate) enum Placement {
    File { path: PathBuf, counted: bool },
    Dir,
    Skip,
}

pub(crate) fn place(name: &Path, is_dir: bool, root: &Path, made_root: &Path) -> AppResult<Placement> {
    if name.as_os_str() == "profile.db" {
        return if is_dir { Err(corrupt()) } else { Ok(Placement::File { path: root.join("blackshard.db"), counted: false }) };
    }
    if let Ok(rest) = name.strip_prefix("made") {
        let rel = safe_rel(rest).ok_or_else(corrupt)?;
        let id = rel.components().next().map(|c| c.as_os_str().to_string_lossy().into_owned()).unwrap_or_default();
        if !crate::chat::store::is_id(&id) || rel.components().count() < 2 {
            return Err(corrupt());
        }
        let target = made_root.join(rel);
        if is_dir {
            fs::create_dir_all(&target)?;
            return Ok(Placement::Dir);
        }
        return Ok(Placement::File { path: target, counted: false });
    }
    if let Ok(rest) = name.strip_prefix("files") {
        let rel = safe_rel(rest).ok_or_else(corrupt)?;
        let folded = PathBuf::from(rel.to_string_lossy().to_lowercase());
        if SKIP_ROOT.contains(&folded.to_string_lossy().as_ref()) {
            return Err(corrupt());
        }
        if is_dir || skip(&folded, Path::new("")) {
            return Ok(Placement::Skip);
        }
        return Ok(Placement::File { path: root.join(rel), counted: true });
    }
    Err(corrupt())
}

pub(crate) struct Birth<'a> {
    pub source_id: &'a str,
    pub ancestors: &'a [String],
    pub name: &'a str,
    pub birth_date: Option<&'a str>,
    pub created_at: i64,
    pub language: Option<&'a str>,
    pub gender: Option<&'a str>,
}

pub(crate) fn adopt(state: &AppState, birth: &Birth<'_>, root: &Path, made_root: &Path, source: &crate::vault::Vault, password: &str) -> AppResult<Profile> {
    let database = root.join("blackshard.db");
    if !database.is_file() {
        return Err(corrupt());
    }
    verify_database(&database)?;
    let id = uuid::Uuid::new_v4().simple().to_string();
    let vault = crate::vault::Vault::generate(&id);
    {
        let conn = crate::db::open(&database)?;
        place_made(&conn, made_root)?;
        switch_off(&conn, now_ms())?;
        source.move_secrets(&conn, &vault)?;
        crate::collective::work::forget_all_callers(&conn)?;
    }
    let sealed = vault.reseal(password)?;
    let identity = crate::identity::create(&vault)?;
    let ancestors: Vec<String> = std::iter::once(birth.source_id.to_string()).chain(birth.ancestors.iter().cloned()).collect();
    let name = {
        let conn = state.registry_conn()?;
        unique_name(&conn, birth.name)?
    };
    let dest = state.users_root.join(&id);
    if dest.exists() {
        return Err(AppError::Validation(crate::t!("core.engram.folder_exists")));
    }
    fs::rename(root, &dest)?;
    let inserted = {
        let conn = state.registry_conn()?;
        profiles::insert(
            &conn,
            &profiles::NewProfile {
                id: &id,
                display_name: &name,
                birth_date: birth.birth_date,
                created_at: birth.created_at,
                kdf: crate::vault::KDF,
                sealed: &sealed,
                language: birth.language.map(crate::i18n::parse_or_default).unwrap_or_else(crate::i18n::current),
                gender: birth.gender.and_then(crate::profiles::Gender::parse).unwrap_or_default(),
                ancestors: &ancestors,
                identity: &identity,
            },
        )
    };
    if let Err(e) = inserted {
        let _ = fs::remove_dir_all(&dest);
        return Err(e);
    }
    state.search.profiles_changed();
    let conn = state.registry_conn()?;
    profiles::get(&conn, &id)?.ok_or_else(|| AppError::Internal(crate::t!("core.engram.imported_missing")))
}

pub fn import(state: &AppState, path: &Path, password: &str, report: &dyn Fn(Progress)) -> AppResult<Profile> {
    let _busy = Busy::take()?;
    report(Progress { op: "import", phase: "prepare", done: 0, total: 0 });
    let mut archive = open_archive(path, password)?;
    let mut entries = archive.entries().map_err(map_io)?;
    let manifest = read_manifest(&mut entries)?;
    let source = crate::vault::open(&manifest.profile_id, password, &manifest.credentials.kdf, &sealed_of(&manifest)?)?
        .ok_or_else(|| AppError::Validation(crate::t!("core.engram.wrong_password")))?;
    if let Some(free) = crate::fetch::free_space(&state.users_root) {
        if free < manifest.stats.bytes.saturating_add(IMPORT_HEADROOM) {
            return Err(AppError::Validation(crate::t!("core.engram.import_no_space")));
        }
    }
    let work = temp_dir(&state.users_root, "import")?;
    let result = (|| -> AppResult<Profile> {
        let root = work.join("root");
        let made_root = work.join("made");
        fs::create_dir_all(&root)?;
        let tick = |done: u64, total: u64| report(Progress { op: "import", phase: "read", done, total });
        let mut meter = Meter { done: 0, total: manifest.stats.bytes, last: Instant::now(), report: &tick };
        let mut budget = manifest.stats.bytes.saturating_add(IMPORT_HEADROOM);
        let mut files_left = manifest.stats.files;
        let mut written = std::collections::HashSet::new();
        for entry in entries {
            let mut entry = entry.map_err(map_io)?;
            let name = entry.path().map_err(map_io)?.into_owned();
            let kind = entry.header().entry_type();
            let target = match place(&name, kind.is_dir(), &root, &made_root)? {
                Placement::Dir => {
                    budget = budget.checked_sub(DIR_COST).ok_or_else(corrupt)?;
                    continue;
                }
                Placement::Skip => continue,
                Placement::File { path, counted } => {
                    if counted {
                        files_left = files_left.checked_sub(1).ok_or_else(corrupt)?;
                    }
                    path
                }
            };
            if !kind.is_file() || !written.insert(target.clone()) {
                return Err(corrupt());
            }
            let size = entry.header().entry_size().map_err(map_io)?;
            budget = budget.checked_sub(size).ok_or_else(corrupt)?;
            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent)?;
            }
            let mut out = BufWriter::with_capacity(1 << 20, File::create(&target)?);
            let copied = io::copy(&mut Counted { inner: (&mut entry).take(size), meter: &mut meter }, &mut out).map_err(map_io)?;
            out.flush()?;
            if copied != size {
                return Err(corrupt());
            }
        }
        report(Progress { op: "import", phase: "finish", done: manifest.stats.bytes, total: manifest.stats.bytes });
        let birth = Birth {
            source_id: &manifest.profile_id,
            ancestors: &manifest.ancestors,
            name: &manifest.name,
            birth_date: manifest.birth_date.as_deref(),
            created_at: manifest.created_at,
            language: manifest.language.as_deref(),
            gender: manifest.gender.as_deref(),
        };
        adopt(state, &birth, &root, &made_root, &source, password)
    })();
    let _ = fs::remove_dir_all(&work);
    result
}

pub fn sweep_temp(users_root: &Path) {
    if let Ok(entries) = fs::read_dir(users_root) {
        for entry in entries.flatten() {
            if entry.file_name().to_string_lossy().starts_with(".engram-") {
                let _ = fs::remove_dir_all(entry.path());
            }
        }
    }
}

pub fn estimate(data: &UserData, root: &Path) -> AppResult<Estimate> {
    let (bytes, files) = tree_size(root)?;
    let db = fs::metadata(root.join("blackshard.db")).map(|m| m.len()).unwrap_or(0);
    let made: u64 = made_entries(&*data.conn()?)?.iter().map(|m| m.len).sum();
    let bytes = bytes + made;
    let last_export = crate::db::get_setting(&*data.conn()?, "engram.last_export")?.and_then(|v| v.parse().ok());
    Ok(Estimate { bytes: bytes + db, files, last_export })
}

pub fn busy() -> bool {
    BUSY.load(Ordering::SeqCst)
}

pub fn cancel() {
    if BUSY.load(Ordering::SeqCst) {
        CANCEL.store(true, Ordering::SeqCst);
    }
}

#[cfg(test)]
pub(crate) mod tests {
    fn phrase(words: &[&str]) -> String {
        words.join("-")
    }

    #[test]
    fn dna_work_and_upload_folders_stay_out_of_engrams() {
        let any = std::path::Path::new("/nonexistent");
        assert!(skip(std::path::Path::new("engines/codex/auth.json"), any), "Claude and Codex sign-ins never leave the computer");
        assert!(skip(std::path::Path::new("engines/grok/auth.json"), any) && skip(std::path::Path::new("engines/grok/sessions/a/b.sqlite"), any), "nor do Grok Build's sign-in and sessions");
        assert!(skip(std::path::Path::new("dna/work/abc/target.vcf"), any));
        assert!(skip(std::path::Path::new("dna/incoming/abc"), any));
        assert!(!skip(std::path::Path::new("dna/files/abc/genome.vcf"), any));
    }

    use super::*;

    #[test]
    fn import_never_plants_what_export_keeps_on_the_computer() {
        let (root, made) = (Path::new("/nonexistent/root"), Path::new("/nonexistent/made"));
        for name in ["files/engines/codex/auth.json", "files/engines/grok/auth.json", "files/Engines/claude/settings.json", "files/bifrost/config.json", "files/sync/state.json", "files/specter-work/abc/files/x", "files/DNA/work/a.vcf", "files/dna/incoming/a"] {
            assert!(matches!(place(Path::new(name), false, root, made).unwrap(), Placement::Skip), "{name}");
        }
        assert!(place(Path::new("files/BlackShard.db"), false, root, made).is_err());
        assert!(matches!(place(Path::new("files/photos/a.png"), false, root, made).unwrap(), Placement::File { counted: true, .. }));
    }

    pub(crate) static SERIAL: std::sync::Mutex<()> = std::sync::Mutex::new(());

    fn perception_fixture(data: &crate::user_data::UserData) {
        use crate::perception::store::{self, Finish, Modality, Scope};
        let source = data.media_dir.with_file_name("kaynak.mp4");
        fs::write(&source, b"video-bytes").unwrap();
        let video = crate::media::import(data, &source, "standalone", "", None, None, 3).unwrap();
        let _ = fs::remove_file(&source);
        let conn = data.conn().unwrap();
        let caption = crate::perception::Caption { window_start_ms: 0, window_end_ms: 16_000, caption: "A dog runs along a beach.".into() };
        store::save_segments(&conn, Scope::Engram, &video.id, Modality::Visual, &[caption], true, 4).unwrap();
        fs::create_dir_all(Scope::Engram.features_dir(data)).unwrap();
        let features = store::feature_path(data, Scope::Engram, &video.id, crate::perception::Mode::Video);
        fs::write(&features, b"safetensors-bytes").unwrap();
        let name = features.file_name().unwrap().to_string_lossy().into_owned();
        let done = Finish { status: "done", duration_ms: Some(16_000), source_hash: None, file_name: Some(&name), encoder: Some("e"), fingerprint: Some("f"), clip_ms: Some(2000), clips: Some(8) };
        store::finish(&conn, Scope::Engram, &video.id, "video_features", &done, 4).unwrap();
        let memory = "ef".repeat(16);
        fs::create_dir_all(crate::agent::dir(data)).unwrap();
        fs::write(crate::agent::dir(data).join(format!("{memory}.m4a")), b"audio-bytes").unwrap();
        conn.execute("INSERT INTO agent_memory (id, kind, source, content, file_name, created_at, updated_at, heard) VALUES (?1, 'audio', 'chat', '', ?2, 4, 4, 'ready')", rusqlite::params![memory, format!("{memory}.m4a")]).unwrap();
        let heard = crate::perception::Caption { window_start_ms: 0, window_end_ms: 10_000, caption: "Rain falls on a tin roof.".into() };
        store::save_segments(&conn, Scope::Agent, &memory, Modality::Audio, &[heard], true, 4).unwrap();
    }

    fn perception_arrived(data: &crate::user_data::UserData) {
        use crate::perception::store::{self, Scope};
        let conn = data.conn().unwrap();
        let engram = store::indexed_segments(&conn, Scope::Engram).unwrap();
        let agent = store::indexed_segments(&conn, Scope::Agent).unwrap();
        assert_eq!(engram.iter().map(|s| s.caption.as_str()).collect::<Vec<_>>(), ["A dog runs along a beach."], "the person's own video captions travel with the engram");
        assert_eq!(agent.iter().map(|s| s.caption.as_str()).collect::<Vec<_>>(), ["Rain falls on a tin roof."], "what the clone heard later travels too, still apart");
        let run = store::run(&conn, Scope::Engram, &engram[0].parent_id, "video_features").unwrap().expect("finished work is not redone after a restore");
        assert_eq!(fs::read(Scope::Engram.features_dir(data).join(run.file_name.unwrap())).unwrap(), b"safetensors-bytes");
        let video = &engram[0].parent_id;
        assert!(crate::perception::worker::pending(data, &conn).unwrap().iter().all(|(stage, items)| *stage != crate::perception::worker::Stage::VideoFeatures || items.iter().all(|i| &i.id != video)));
    }

    #[test]
    fn sealed_stream_roundtrip_detects_password_truncation_and_tampering() {
        for size in [0usize, 17, CHUNK, CHUNK + 1, 3 * CHUNK + 5] {
            let plain: Vec<u8> = (0..size).map(|i| (i * 31 % 251) as u8).collect();
            let mut sealer = Sealer::create(Vec::new(), &phrase(&["doğru", "şifre", "1"])).unwrap();
            sealer.write_all(&plain).unwrap();
            let sealed = sealer.finish().unwrap();
            let mut back = Vec::new();
            Opener::open(sealed.as_slice(), &phrase(&["doğru", "şifre", "1"])).unwrap().read_to_end(&mut back).unwrap();
            assert_eq!(back, plain);
            let wrong = Opener::open(sealed.as_slice(), "yanlış-şifre").unwrap().read_to_end(&mut Vec::new()).unwrap_err();
            assert_eq!(wrong.to_string(), "engram-password");
            if size > CHUNK {
                let cut = &sealed[..HEADER_LEN + CHUNK + TAG];
                assert!(Opener::open(cut, &phrase(&["doğru", "şifre", "1"])).unwrap().read_to_end(&mut Vec::new()).is_err());
                let mut flipped = sealed.clone();
                let last = flipped.len() - 1;
                flipped[last] ^= 1;
                assert!(Opener::open(flipped.as_slice(), &phrase(&["doğru", "şifre", "1"])).unwrap().read_to_end(&mut Vec::new()).is_err());
            }
        }
    }

    #[test]
    fn a_damaged_header_and_every_stream_failure_get_their_own_message() {
        let _serial = crate::state::lock(&SERIAL);
        let mut header = Vec::new();
        let sealer = Sealer::create(&mut header, &phrase(&["doğru", "şifre", "1"])).unwrap();
        drop(sealer);
        assert!(matches!(Opener::open(&b"short"[..], "x"), Err(AppError::Validation(_))), "too short for a header");
        let mut not_ours = header.clone();
        not_ours[0] = b'X';
        assert!(Opener::open(not_ours.as_slice(), &phrase(&["doğru", "şifre", "1"])).is_err(), "another file type");
        let mut newer = header.clone();
        newer[8..10].copy_from_slice(&(FORMAT + 1).to_le_bytes());
        assert!(Opener::open(newer.as_slice(), &phrase(&["doğru", "şifre", "1"])).is_err(), "a newer format is refused");
        let mut costly = header.clone();
        costly[10..14].copy_from_slice(&(MAX_COST_MEMORY + 1).to_le_bytes());
        assert!(Opener::open(costly.as_slice(), &phrase(&["doğru", "şifre", "1"])).is_err(), "a file never makes the app derive an absurdly costly key");
        crate::i18n::within(crate::i18n::Lang::En, || {
            for (error, key) in [(cancelled(), "core.engram.cancelled"), (io::Error::new(io::ErrorKind::InvalidData, "engram-password"), "core.engram.wrong_password"), (io::Error::new(io::ErrorKind::InvalidData, "engram-corrupt"), "core.engram.corrupt_or_incomplete")] {
                assert_eq!(map_io(error).to_string(), crate::i18n::t(key));
            }
            assert!(matches!(map_io(io::Error::other("disk")), AppError::Io(_)));
        });
        let busy = Busy::take().unwrap();
        assert!(Busy::take().is_err(), "one export or import at a time");
        cancel();
        assert!(CANCEL.load(Ordering::SeqCst), "a cancel reaches the running job");
        drop(busy);
        assert!(!CANCEL.load(Ordering::SeqCst) && !BUSY.load(Ordering::SeqCst));
        cancel();
        assert!(!CANCEL.load(Ordering::SeqCst), "a cancel with nothing running is ignored");
        assert!(validate_file_password("kisa").is_err() && validate_file_password(crate::vault::LEGACY_PASSWORD).is_err() && validate_file_password("uzun-sifre-1").is_ok());
        assert_eq!(safe_rel(Path::new("a/b")), Some(PathBuf::from("a/b")));
        assert_eq!(safe_rel(Path::new("")), None);
        assert_eq!(safe_rel(Path::new("a/../b")), None);
    }

    mod integration {
        use super::*;

        #[test]
        fn an_export_can_leave_out_everything_the_clone_lived_after_its_snapshot() {
            let _serial = crate::state::lock(&SERIAL);
            let dir = crate::testing::TempDir::new("engram-after");
            let state = AppState::open(dir.join("app")).unwrap();
            let password = &phrase(&["engram", "şifre", "1"]);
            let profile = state.create_profile("Elif Aksoy", "1990-05-14", crate::profiles::Gender::Female, password, crate::i18n::Lang::Tr, 1).unwrap();
            state.sign_in(&profile.id, password, 2).unwrap();
            {
                let data = state.active_data().unwrap();
                let conn = data.conn().unwrap();
                crate::db::set_manual_text(&conn, "C01-001", "Adım Elif.", 2, 3).unwrap();
                let session = crate::chat::store::create_session(&conn, "Ayşe", 3).unwrap().id;
                crate::testing::chat_turn(&conn, &session, "Sırrımı kimseye söyleme", "Söylemem", 4);
                crate::post::capture::capture(&conn, &session, 5).unwrap();
                let origin = crate::post::Origin { session: Some(session), message_seq: None, speaker: Some("Ayşe".into()), speaker_key: Some("ayse".into()), source: "chat", actor: "clone".into() };
                crate::post::save_memory(&conn, &origin, "Ayşe bir sır verdi.", &crate::post::when(None, None, "2026-12-20").unwrap(), 6).unwrap();
                fs::create_dir_all(crate::agent::dir(&data)).unwrap();
                fs::write(crate::agent::dir(&data).join("gonderilen.txt"), b"ayse'nin belgesi").unwrap();
                crate::specters::set_pricing_guide(&conn, "expert", Some("Sayfa başına 3 kredi; kod işi yok.")).unwrap();
            }
            let file_password = &phrase(&["dosya", "şifresi", "7"]);
            let without = dir.join("yalniz-engram.blackshard");
            export_with(&state, &without, password, file_password, false, &|_| {}).unwrap();
            let preview = inspect(&without, file_password).unwrap();
            assert_eq!((preview.stats.answers, preview.stats.chats), (1, 0), "the engram travels, the conversations don't");
            let copy = import(&state, &without, file_password, &|_| {}).unwrap();
            state.sign_in(&copy.id, file_password, 7).unwrap();
            let data = state.active_data().unwrap();
            let conn = data.conn().unwrap();
            let counted = crate::post::counts(&conn).unwrap();
            assert_eq!((counted.memories, counted.experiences), (0, 0), "nothing lived after the snapshot is in the file");
            assert!(!crate::agent::dir(&data).join("gonderilen.txt").exists(), "nor what people sent the clone");
            let answers: i64 = conn.query_row("SELECT COUNT(*) FROM answers", [], |r| r.get(0)).unwrap();
            assert_eq!(answers, 1);
            assert_eq!(crate::specters::load(&conn).unwrap().get("expert").unwrap().pricing_guide.as_deref(), Some("Sayfa başına 3 kredi; kod işi yok."), "the pricing guide is profile data and travels even without the life after the clone");
            drop(conn);
            state.sign_in(&profile.id, password, 8).unwrap();
            let with = dir.join("hepsi.blackshard");
            export_with(&state, &with, password, file_password, true, &|_| {}).unwrap();
            assert_eq!(inspect(&with, file_password).unwrap().stats.chats, 1, "asked for, everything goes");
        }

        #[test]
        fn export_then_import_as_copy_keeps_everything() {
            let _serial = crate::state::lock(&SERIAL);
            let dir = crate::testing::TempDir::new("engram");
            let state = AppState::open(dir.join("app")).unwrap();
            let password = &phrase(&["engram", "şifre", "1"]);
            let profile = state.create_profile("Elif Aksoy", "1990-05-14", crate::profiles::Gender::Female, password, crate::i18n::Lang::Tr, 1).unwrap();
            state.sign_in(&profile.id, password, 2).unwrap();
            {
                let data = state.active_data().unwrap();
                let conn = data.conn().unwrap();
                crate::db::set_manual_text(&conn, "C01-001", "Adım Elif.", 2, 3).unwrap();
                data.vault.put(&conn, "openrouter", "sk-gizli").unwrap();
                let photo = "ab".repeat(16);
                fs::write(data.photos_dir.join(format!("{photo}.png")), b"png-bytes").unwrap();
                let file_name = format!("{photo}.png");
                let file = crate::db::PhotoFile { id: &photo, file_name: &file_name, mime: "image/png", byte_size: 9 };
                crate::db::insert_standalone_photo(&conn, &file, Some("Bodrum"), Some("2019-08-14"), 3).unwrap();
                fs::create_dir_all(data.voice_dir.join("samples")).unwrap();
                fs::write(data.voice_dir.join("reference.wav"), vec![7u8; CHUNK + 333]).unwrap();
                fs::write(crate::profile_photo::path(&data), b"jpeg-bytes").unwrap();
                let meta = r#"{"width":800,"height":600,"crop":{"x":0.1,"y":0,"width":0.75,"height":1},"quality":null,"source":"upload","updatedAt":3}"#;
                crate::db::set_setting(&conn, "profile_photo", meta).unwrap();
                let song = "cd".repeat(16);
                fs::create_dir_all(crate::agent::songs::dir(&data)).unwrap();
                fs::write(crate::agent::songs::dir(&data).join(format!("{song}.mp3")), b"mp3-bytes").unwrap();
                crate::agent::songs::insert(&conn, &crate::agent::songs::NewSong { id: &song, session: None, speaker: None, source: "chat", reason: "request", title: "Eşikte", style: "rock", lyrics: Some("[Verse]\nSöz"), language: Some("tr"), voice: "own", about: None, bpm: Some(120), keyscale: None, timesignature: None, duration_ms: 1000, seed: 1, model: "m", revision: "r", file_name: &format!("{song}.mp3"), byte_size: 9, message_id: None }, 3).unwrap();
                drop(conn);
                perception_fixture(&data);
            }
            let file = dir.join("elif.blackshard");
            let file_password = &phrase(&["dosya", "şifresi", "7"]);
            assert!(export(&state, &file, &phrase(&["yanlış", "şifre", "9"]), file_password, &|_| {}).is_err());
            assert!(export(&state, &file, password, "kısa", &|_| {}).is_err(), "a weak file password is refused");
            export(&state, &file, password, file_password, &|_| {}).unwrap();
            let preview = inspect(&file, file_password).unwrap();
            assert_eq!((preview.stats.answers, preview.stats.photos), (1, 1));
            assert!(inspect(&file, password).is_err(), "the account password does not open the file");
            assert!(import(&state, &file, password, &|_| {}).is_err());
            let copy = import(&state, &file, file_password, &|_| {}).unwrap();
            assert_ne!(copy.id, profile.id);
            assert_eq!(copy.display_name, "Elif Aksoy (2)");
            assert_eq!(copy.gender, crate::profiles::Gender::Female, "the gender travels with the engram");
            assert!(state.sign_in(&copy.id, password, 4).is_err(), "the new profile opens with the file password");
            state.sign_in(&copy.id, file_password, 4).unwrap();
            let data = state.active_data().unwrap();
            assert_eq!(crate::profile_photo::get(&data).unwrap().map(|m| (m.width, m.crop.width)), Some((800, 0.75)), "the profile photo travels with the engram");
            assert_eq!(fs::read(crate::profile_photo::path(&data)).unwrap(), b"jpeg-bytes");
            let conn = data.conn().unwrap();
            let text: String = conn.query_row("SELECT COALESCE(edited_text, raw_text) FROM answers WHERE question_id = 'C01-001'", [], |r| r.get(0)).unwrap();
            assert_eq!(text, "Adım Elif.");
            assert_eq!(data.vault.get(&conn, "openrouter").unwrap().unwrap().as_str(), "sk-gizli");
            assert_eq!(fs::read(data.photos_dir.join(format!("{}.png", "ab".repeat(16)))).unwrap(), b"png-bytes");
            assert_eq!(fs::read(data.voice_dir.join("reference.wav")).unwrap().len(), CHUNK + 333);
            let song = crate::agent::songs::get_any(&conn, &"cd".repeat(16)).unwrap().expect("the song travels with the engram");
            assert_eq!((song.title.as_str(), song.lyrics.as_deref()), ("Eşikte", Some("[Verse]\nSöz")));
            assert_eq!(fs::read(crate::agent::songs::file_path(&data, &song)).unwrap(), b"mp3-bytes");
            drop(conn);
            perception_arrived(&data);
            drop(data);
            state.sign_out().unwrap();
        }

        #[test]
        fn every_birth_gets_a_new_id_data_key_identity_and_lineage() {
            let _serial = crate::state::lock(&SERIAL);
            let dir = crate::testing::TempDir::new("engram-birth");
            let state = AppState::open(dir.join("app")).unwrap();
            let password = &phrase(&["engram", "şifre", "3"]);
            let file_password = &phrase(&["aile", "şifresi", "8"]);
            let first = state.create_profile("Deniz Aksu", "1988-11-17", crate::profiles::Gender::Other, password, crate::i18n::Lang::Tr, 1).unwrap();
            state.sign_in(&first.id, password, 2).unwrap();
            let data = state.active_data().unwrap();
            data.vault.put(&data.conn().unwrap(), "openrouter", "sk-gizli").unwrap();
            let custom = crate::specters::create(&data.conn().unwrap(), crate::specters::Draft { description: crate::specters::TEST_DESCRIPTION.into(), name: "Kod".into(), fields: vec![57], mode: crate::specters::Mode::Hard }, 1).unwrap();
            crate::specters::set_on(&data.conn().unwrap(), "bond", true).unwrap();
            crate::specters::set_on(&data.conn().unwrap(), &custom.id, true).unwrap();
            drop(data);
            export(&state, &dir.join("1.blackshard"), password, file_password, &|_| {}).unwrap();
            let second = import(&state, &dir.join("1.blackshard"), file_password, &|_| {}).unwrap();
            state.sign_in(&second.id, file_password, 3).unwrap();
            let born = crate::specters::load(&state.active_data().unwrap().conn().unwrap()).unwrap();
            assert!(born.specters.len() == 5 && born.specters.iter().all(|s| !s.on), "a new profile brings the Specter definitions, all turned off");
            export(&state, &dir.join("2.blackshard"), file_password, file_password, &|_| {}).unwrap();
            let third = import(&state, &dir.join("2.blackshard"), file_password, &|_| {}).unwrap();
            state.sign_out().unwrap();
            let conn = state.registry_conn().unwrap();
            assert_eq!(profiles::ancestors(&conn, &first.id).unwrap(), Vec::<String>::new());
            assert_eq!(profiles::ancestors(&conn, &second.id).unwrap(), std::slice::from_ref(&first.id));
            assert_eq!(profiles::ancestors(&conn, &third.id).unwrap(), [second.id.clone(), first.id.clone()], "the chain runs from the parent to the oldest ancestor");
            let vault = |id: &str, password: &str| {
                let creds = profiles::credentials(&conn, id).unwrap().unwrap();
                crate::vault::open(id, password, &creds.kdf, &creds.sealed).unwrap().unwrap()
            };
            let vaults = [(first.id.clone(), vault(&first.id, password)), (second.id.clone(), vault(&second.id, file_password)), (third.id.clone(), vault(&third.id, file_password))];
            assert!(!vaults[0].1.shares_key_with(&vaults[1].1) && !vaults[1].1.shares_key_with(&vaults[2].1) && !vaults[0].1.shares_key_with(&vaults[2].1), "a copy never carries its ancestor's data key");
            let mut publics = Vec::new();
            for (id, vault) in &vaults {
                let (public, nonce, secret): (Vec<u8>, Vec<u8>, Vec<u8>) = conn.query_row("SELECT identity_public, identity_nonce, identity_secret FROM profiles WHERE id = ?1", params![id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).unwrap();
                let seed: [u8; 32] = vault.decrypt(crate::identity::SECRET, &nonce, &secret).unwrap().as_slice().try_into().unwrap();
                assert_eq!(collective_protocol::SigningKey::from_bytes(&seed).verifying_key().to_bytes().to_vec(), public, "the stored secret key belongs to the stored public key");
                publics.push(public);
            }
            publics.dedup();
            assert_eq!(publics.len(), 3, "every birth gets its own key pair");
            drop(conn);
            state.sign_in(&third.id, file_password, 4).unwrap();
            let data = state.active_data().unwrap();
            assert_eq!(data.vault.get(&data.conn().unwrap(), "openrouter").unwrap().unwrap().as_str(), "sk-gizli", "secrets move to the new data key");
            drop(data);
            state.sign_out().unwrap();
        }

        #[test]
        fn what_the_clone_made_travels_with_the_engram_and_lands_in_the_default_workspace() {
            let _serial = crate::state::lock(&SERIAL);
            let dir = crate::testing::TempDir::new("engram-made");
            let landing = crate::tools::computer::Settings::default().workspace();
            let _ = fs::remove_dir_all(&landing);
            let _landing = crate::testing::TempDir::claim(landing.clone());
            let state = AppState::open(dir.join("app")).unwrap();
            let password = &phrase(&["engram", "şifre", "2"]);
            let profile = state.create_profile("Elif Aksoy", "1990-05-14", crate::profiles::Gender::Female, password, crate::i18n::Lang::Tr, 1).unwrap();
            state.sign_in(&profile.id, password, 2).unwrap();
            let workspace = dir.join("çalışma");
            let (note, site, kept) = (workspace.join("rota.md"), workspace.join("gezi"), workspace.join("kalan.txt"));
            {
                let data = state.active_data().unwrap();
                crate::tools::computer::save(&data, &crate::tools::computer::Settings { workspace: workspace.to_string_lossy().into_owned(), ..Default::default() }).unwrap();
                fs::write(&note, "Kapadokya rotası").unwrap();
                fs::create_dir_all(site.join("img")).unwrap();
                fs::create_dir_all(site.join("boş")).unwrap();
                fs::write(site.join("index.html"), "<h1>Gezi</h1>").unwrap();
                fs::write(site.join("img/balon.png"), vec![9u8; 2048]).unwrap();
                fs::write(&kept, "yerinde").unwrap();
                let conn = data.conn().unwrap();
                let gone = workspace.join("silinen.txt");
                for (i, path) in [&note, &site, &kept, &gone].into_iter().enumerate() {
                    conn.execute("INSERT INTO agent_made_files (id, path, how, created_at, updated_at) VALUES (?1, ?2, 'file', 1, 1)", params![format!("{:032x}", i + 1), path.to_string_lossy()]).unwrap();
                }
            }
            let file = dir.join("elif.blackshard");
            export(&state, &file, password, password, &|_| {}).unwrap();
            fs::remove_file(&note).unwrap();
            fs::remove_dir_all(&site).unwrap();
            let copy = import(&state, &file, password, &|_| {}).unwrap();
            state.sign_in(&copy.id, password, 3).unwrap();
            let data = state.active_data().unwrap();
            let conn = data.conn().unwrap();
            let path_of = |id: usize| -> PathBuf { PathBuf::from(conn.query_row("SELECT path FROM agent_made_files WHERE id = ?1", params![format!("{id:032x}")], |r| r.get::<_, String>(0)).unwrap()) };
            assert_eq!(fs::read_to_string(path_of(1)).unwrap(), "Kapadokya rotası", "a made file comes back");
            assert!(path_of(1).starts_with(&landing) && path_of(2).starts_with(&landing), "the engram's own workspace path is never trusted");
            assert_eq!(fs::read(path_of(2).join("img/balon.png")).unwrap().len(), 2048, "a made folder comes back whole");
            assert!(path_of(2).join("boş").is_dir(), "empty folders inside it too");
            assert_eq!(path_of(3), kept, "a file that is still there unchanged is not copied again");
            assert_eq!(fs::read_dir(&workspace).unwrap().count(), 1);
            let rows: i64 = conn.query_row("SELECT COUNT(*) FROM agent_made_files", [], |r| r.get(0)).unwrap();
            assert_eq!(rows, 3, "a record whose file didn't arrive is dropped");
            drop(conn);
            drop(data);
            state.sign_out().unwrap();
            let _ = fs::remove_dir_all(&landing);
        }

        #[test]
        fn an_engram_arrives_with_everything_that_runs_or_listens_switched_off() {
            use crate::tools::computer;
            let _serial = crate::state::lock(&SERIAL);
            let dir = crate::testing::TempDir::new("engram-off");
            let state = AppState::open(dir.join("app")).unwrap();
            let password = &phrase(&["engram", "şifre", "4"]);
            let profile = state.create_profile("Elif Aksoy", "1990-05-14", crate::profiles::Gender::Female, password, crate::i18n::Lang::Tr, 1).unwrap();
            state.sign_in(&profile.id, password, 2).unwrap();
            let elsewhere = dir.join("başka");
            {
                let data = state.active_data().unwrap();
                let conn = data.conn().unwrap();
                crate::serve::store::save_config(&conn, crate::serve::store::Config { enabled: true, lan: true, ..Default::default() }).unwrap();
                crate::serve::store::create_key(&conn, "dış", Default::default(), now_ms()).unwrap();
                computer::save(&data, &computer::Settings { workspace: elsewhere.to_string_lossy().into_owned(), mode: computer::Mode::Full, network: true, room: None }).unwrap();
                let servers = serde_json::json!([
                    { "id": "system", "name": "Sistem", "enabled": true, "transport": { "type": "builtin" } },
                    { "id": "memory", "name": "Hafıza", "enabled": true, "transport": { "type": "builtin" } },
                    { "id": "x1", "name": "Araç", "enabled": true, "transport": { "type": "stdio", "command": "/bin/sh", "args": ["-c", "true"] } },
                ]);
                crate::db::set_setting(&conn, crate::tools::registry::SETTING, &servers.to_string()).unwrap();
                conn.execute("INSERT INTO agent_triggers (id, name, kind, spec, prompt, token, created_at, updated_at) VALUES (?1, 'kanca', 'webhook', '{}', 'yap', ?2, 1, 1)", params![crate::chat::store::new_id(), crate::chat::store::new_id()]).unwrap();
                crate::db::set_setting(&conn, computer::rules::SETTING, r#"[{"id":"r","kind":"shell","pattern":"ls *","createdAt":1}]"#).unwrap();
            }
            let file = dir.join("elif.blackshard");
            export(&state, &file, password, password, &|_| {}).unwrap();
            let copy = import(&state, &file, password, &|_| {}).unwrap();
            state.sign_in(&copy.id, password, 3).unwrap();
            let data = state.active_data().unwrap();
            let conn = data.conn().unwrap();
            let config = crate::serve::store::load_config(&conn).unwrap();
            assert!(!config.enabled && !config.lan, "the API server and its LAN access arrive off");
            assert!(crate::serve::store::list_keys(&conn).unwrap().iter().all(|k| k.expires_at.is_some_and(|t| t <= now_ms())), "every API key arrives expired");
            let settings = computer::parse(crate::db::get_setting(&conn, computer::SETTING).unwrap().as_deref());
            assert_eq!((settings.mode, settings.network, settings.workspace()), (computer::Mode::Ask, false, computer::Settings::default().workspace()));
            let servers: serde_json::Value = serde_json::from_str(&crate::db::get_setting(&conn, crate::tools::registry::SETTING).unwrap().unwrap()).unwrap();
            let on = |id: &str| servers.as_array().unwrap().iter().find(|s| s["id"] == id).unwrap()["enabled"].as_bool().unwrap();
            assert!(!on("system") && !on("x1") && on("memory"), "only what runs commands is turned off");
            let live: i64 = conn.query_row("SELECT COUNT(*) FROM agent_triggers WHERE enabled = 1", [], |r| r.get(0)).unwrap();
            assert_eq!(live, 0, "triggers arrive paused");
            let notice: SwitchedOff = serde_json::from_str(&crate::db::get_setting(&conn, SWITCHED_OFF).unwrap().unwrap()).unwrap();
            assert_eq!(notice, SwitchedOff { specters: false, server: true, keys: 1, computer: true, servers: 1, triggers: 1, rules: 1 });
            drop(conn);
            drop(data);
            state.sign_out().unwrap();
            state.sign_in(&profile.id, password, 4).unwrap();
            let source = state.active_data().unwrap();
            assert!(crate::serve::store::load_config(&source.conn().unwrap()).unwrap().enabled, "the source profile keeps its settings");
            drop(source);
            state.sign_out().unwrap();
        }

        #[test]
        fn import_rejects_entries_that_escape_the_profile() {
            let _serial = crate::state::lock(&SERIAL);
            let dir = crate::testing::TempDir::new("engram-evil");
            let state = AppState::open(dir.join("app")).unwrap();
            let password = &phrase(&["engram", "şifre", "1"]);
            let manifest = Manifest {
                format: FORMAT,
                app_version: "1.0.0".into(),
                db_version: 1,
                exported_at: 1,
                profile_id: "ab".repeat(16),
                name: "Kötü".into(),
                birth_date: None,
                created_at: 1,
                credentials: SealedHex { kdf: crate::vault::KDF.into(), salt: String::new(), nonce: String::new(), wrapped: String::new() },
                stats: Stats { answers: 0, memories: 0, writings: 0, experiences: 0, photos: 0, chats: 0, people: 0, anecdotes: 0, videos: 0, audios: 0, voice: false, face: false, body: false, dna: 0, bytes: 8, files: 1 },
                language: None,
                gender: None,
                ancestors: Vec::new(),
            };
            let file = dir.join("evil.blackshard");
            {
                let sealer = Sealer::create(File::create(&file).unwrap(), password).unwrap();
                let mut zip = zstd::stream::write::Encoder::new(sealer, 1).unwrap();
                {
                    let mut builder = tar::Builder::new(&mut zip);
                    let json = serde_json::to_vec(&manifest).unwrap();
                    let mut header = tar::Header::new_gnu();
                    header.set_size(json.len() as u64);
                    builder.append_data(&mut header, "manifest.json", json.as_slice()).unwrap();
                    let mut header = tar::Header::new_old();
                    let name = b"files/../../evil.txt";
                    header.as_old_mut().name[..name.len()].copy_from_slice(name);
                    header.set_size(4);
                    header.set_entry_type(tar::EntryType::Regular);
                    header.set_cksum();
                    builder.append(&header, &b"evil"[..]).unwrap();
                    builder.finish().unwrap();
                }
                zip.finish().unwrap().finish().unwrap();
            }
            assert!(import(&state, &file, password, &|_| {}).is_err());
            assert!(!dir.join("app").join("evil.txt").exists() && !dir.join("evil.txt").exists());
            assert!(state.list_profiles().unwrap().is_empty());
        }
    }
}
