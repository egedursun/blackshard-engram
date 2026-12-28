use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use base64::Engine;

use rmcp::model::{ReadResourceRequestParams, ResourceContents};
use rmcp::transport::streamable_http_client::{StreamableHttpClientTransport, StreamableHttpClientTransportConfig};
use rmcp::ServiceExt;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;

use crate::app::{lock, App};
use crate::db::now_ms;
use crate::log::Field;
use crate::protocol::{EngramView, Gender};
use crate::rules::{
    ENGRAM_DIR, ENGRAM_ROUTE, MCP_PATH, PHOTO_MAX_BYTES, PROFILE_KEYS_MAX, PROFILE_PHOTO_FULL_URI, PROFILE_PHOTO_URI, PROFILE_URI, SMALL_PHOTO_STAMP,
};
use crate::store::{self, Sql};
use crate::text::Lang;

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Profile {
    pub name: String,
    pub birth_date: Option<String>,
    pub gender: Gender,
    pub language: Lang,
    pub read_at: i64,
    pub photo_at: Option<i64>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Photo {
    pub bytes: Vec<u8>,
    pub mime: &'static str,
}

#[derive(Default)]
pub struct Profiles {
    known: Mutex<HashMap<i64, Profile>>,
    photos: Mutex<HashMap<i64, Kept>>,
    full_failed: Mutex<HashMap<i64, &'static str>>,
    readers: Mutex<HashMap<(i64, String), Reader>>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Kept {
    pub at: i64,
    pub full: bool,
}

#[derive(Clone, Copy, Default)]
struct Reader {
    worked: Option<Instant>,
    missed: Option<Instant>,
}

impl Reader {
    fn dead(&self) -> bool {
        match (self.worked, self.missed) {
            (_, None) => false,
            (None, Some(_)) => true,
            (Some(worked), Some(missed)) => missed > worked,
        }
    }
}

#[derive(Debug)]
struct NoResume;

impl rmcp::transport::common::client_side_sse::SseRetryPolicy for NoResume {
    fn retry(&self, _times: usize) -> Option<Duration> {
        None
    }
}

pub fn parse(text: &str, at: i64) -> Option<Profile> {
    let value: Value = serde_json::from_str(text.trim()).ok()?;
    let word = |k: &str| value.get(k).and_then(Value::as_str).map(str::trim).filter(|v| !v.is_empty());
    Some(Profile {
        name: word("name").unwrap_or("").to_string(),
        birth_date: word("birthDate").map(str::to_string),
        gender: word("gender").and_then(Gender::parse).unwrap_or_default(),
        language: word("language").and_then(Lang::parse).unwrap_or_default(),
        read_at: at,
        photo_at: value
            .get("photo")
            .filter(|p| p.is_object())
            .map(|p| p.get("updatedAt").and_then(Value::as_i64).unwrap_or(0)),
    })
}

pub fn photo_kind(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        Some("image/jpeg")
    } else if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("image/png")
    } else if bytes.len() > 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some("image/webp")
    } else {
        None
    }
}

pub fn photo_of(contents: Vec<ResourceContents>) -> Option<Photo> {
    photo_from(contents).ok()
}

pub fn photo_from(contents: Vec<ResourceContents>) -> Result<Photo, &'static str> {
    let blob = contents
        .into_iter()
        .find_map(|c| match c {
            ResourceContents::BlobResourceContents { blob, .. } => Some(blob),
            _ => None,
        })
        .ok_or("no_blob")?;
    let bytes = base64::engine::general_purpose::STANDARD.decode(blob.trim()).map_err(|_| "not_base64")?;
    let mime = photo_kind(&bytes).ok_or("not_image")?;
    if bytes.len() > PHOTO_MAX_BYTES {
        return Err("too_large");
    }
    Ok(Photo { bytes, mime })
}

pub struct Read {
    pub profile: Profile,
    pub photo: Option<(Photo, bool)>,
    pub full_failed: Option<&'static str>,
}

fn refused(e: &rmcp::service::ServiceError) -> &'static str {
    match e {
        rmcp::service::ServiceError::McpError(e) if e.code == rmcp::model::ErrorCode::RESOURCE_NOT_FOUND => "unsupported",
        rmcp::service::ServiceError::McpError(_) => "refused",
        _ => "transport",
    }
}

pub fn load(conn: &Connection) -> Sql<HashMap<i64, Profile>> {
    let mut stmt = conn.prepare("SELECT connection_id, name, birth_date, gender, language, read_at FROM profiles")?;
    let rows = stmt.query_map([], |r| {
        let gender: String = r.get(3)?;
        let language: String = r.get(4)?;
        Ok((
            r.get::<_, i64>(0)?,
            Profile {
                name: r.get(1)?,
                birth_date: r.get(2)?,
                gender: Gender::parse(&gender).unwrap_or_default(),
                language: Lang::parse(&language).unwrap_or_default(),
                read_at: r.get(5)?,
                photo_at: None,
            },
        ))
    })?;
    rows.collect()
}

pub fn save(conn: &Connection, connection_id: i64, p: &Profile) -> Sql<()> {
    conn.execute(
        "INSERT INTO profiles (connection_id, name, birth_date, gender, language, read_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT(connection_id) DO UPDATE SET name = excluded.name, birth_date = excluded.birth_date, gender = excluded.gender, language = excluded.language, read_at = excluded.read_at",
        params![connection_id, p.name, p.birth_date, p.gender.as_str(), p.language.code(), p.read_at],
    )
    .map(|_| ())
}

pub fn connection_of_world(conn: &Connection, world_id: i64) -> Sql<Option<i64>> {
    conn.query_row("SELECT connection_id FROM worlds WHERE id = ?1", [world_id], |r| r.get(0))
        .optional()
}

pub async fn read(http: &reqwest::Client, base_url: &str, key: &str, wait: Duration, known_photo: Option<Kept>) -> Option<Read> {
    let reading = async {
        let mut config = StreamableHttpClientTransportConfig::with_uri(format!("{}{MCP_PATH}", base_url.trim_end_matches('/')));
        config.retry_config = Arc::new(NoResume);
        config.custom_headers = HashMap::from([(
            reqwest::header::AUTHORIZATION,
            reqwest::header::HeaderValue::from_str(&format!("Bearer {key}")).ok()?,
        )]);
        let transport = StreamableHttpClientTransport::with_client(http.clone(), config);
        let client = ().serve(transport).await.ok()?;
        let result = client.peer().read_resource(ReadResourceRequestParams::new(PROFILE_URI)).await;
        let profile = result.ok().and_then(|r| {
            r.contents.into_iter().find_map(|c| match c {
                ResourceContents::TextResourceContents { text, .. } => Some(text),
                _ => None,
            })
        });
        let profile = profile.and_then(|text| parse(&text, now_ms()));
        let mut full_failed = None;
        let photo = match profile.as_ref().and_then(|p| p.photo_at) {
            Some(at) if known_photo.is_none_or(|k| k.at != at || !k.full) => {
                let fresh = known_photo.is_none_or(|k| k.at != at);
                let asked = client.peer().read_resource(ReadResourceRequestParams::new(PROFILE_PHOTO_FULL_URI));
                let full = match tokio::time::timeout(wait / 2, asked).await {
                    Ok(Ok(r)) => photo_from(r.contents),
                    Ok(Err(e)) => Err(refused(&e)),
                    Err(_) => Err("timed_out"),
                };
                match full {
                    Ok(photo) => Some((photo, true)),
                    Err(why) if fresh => {
                        full_failed = Some(why);
                        client
                            .peer()
                            .read_resource(ReadResourceRequestParams::new(PROFILE_PHOTO_URI))
                            .await
                            .ok()
                            .and_then(|r| photo_of(r.contents))
                            .map(|photo| (photo, false))
                    }
                    Err(why) => {
                        full_failed = Some(why);
                        None
                    }
                }
            }
            _ => None,
        };
        let _ = client.cancel().await;
        Some(Read {
            profile: profile?,
            photo,
            full_failed,
        })
    };
    tokio::time::timeout(wait, reading).await.ok().flatten()
}

impl Profiles {
    pub fn fill(&self, all: HashMap<i64, Profile>) {
        *lock(&self.known) = all;
    }

    pub fn get(&self, connection_id: i64) -> Option<Profile> {
        lock(&self.known).get(&connection_id).cloned()
    }

    fn put(&self, connection_id: i64, profile: Profile) {
        lock(&self.known).insert(connection_id, profile);
    }

    fn photo_at(&self, connection_id: i64) -> Option<Kept> {
        lock(&self.photos).get(&connection_id).copied()
    }

    fn set_photo_at(&self, connection_id: i64, at: Option<Kept>) {
        match at {
            Some(at) => lock(&self.photos).insert(connection_id, at),
            None => lock(&self.photos).remove(&connection_id),
        };
    }

    fn read_with(&self, connection_id: i64, key_hash: &str, worked: bool) {
        let mut readers = lock(&self.readers);
        let reader = readers.entry((connection_id, key_hash.to_string())).or_default();
        if worked {
            reader.worked = Some(Instant::now());
        } else {
            reader.missed = Some(Instant::now());
        }
    }

    pub fn order<T>(&self, connection_id: i64, keys: &mut [(String, T)]) {
        let readers = lock(&self.readers);
        let reader = |hash: &str| readers.get(&(connection_id, hash.to_string())).copied().unwrap_or_default();
        keys.sort_by_key(|(hash, _)| {
            let r = reader(hash);
            (r.dead(), std::cmp::Reverse(r.worked))
        });
    }
}

pub fn watch(app: Arc<App>) {
    for link in app.links() {
        app.secure_photo(link.id);
    }
    crate::app::spawn_off(async move {
        let _looping = app.looping();
        let every = Duration::from_millis(app.rules.profile_every_ms);
        loop {
            for link in app.links().into_iter().filter(|l| l.alive) {
                app.refresh_any(link.id).await;
            }
            if !app.rest_for(every).await {
                break;
            }
        }
    });
}

impl App {
    pub fn lang(&self, connection_id: i64) -> Lang {
        self.profiles.get(connection_id).map(|p| p.language).unwrap_or_default()
    }

    pub fn lang_of_world(&self, world_id: i64) -> Lang {
        let connection = connection_of_world(&self.db(), world_id).ok().flatten();
        connection.map(|c| self.lang(c)).unwrap_or_default()
    }

    pub fn profile_of_world(&self, world_id: i64) -> Option<Profile> {
        let connection = connection_of_world(&self.db(), world_id).ok().flatten()?;
        self.profiles.get(connection)
    }

    pub fn persona_name(&self, world_id: i64) -> String {
        match self.profile_of_world(world_id).map(|p| p.name).filter(|n| !n.is_empty()) {
            Some(name) => name,
            None => {
                let connection = connection_of_world(&self.db(), world_id).ok().flatten();
                connection.and_then(|c| self.link(c)).map(|l| l.name).unwrap_or_default()
            }
        }
    }

    pub fn photo_path(&self, connection_id: i64) -> PathBuf {
        self.data_dir.join(ENGRAM_DIR).join(format!("{connection_id}.img"))
    }

    pub fn photo(&self, connection_id: i64) -> Option<Photo> {
        let bytes = std::fs::read(self.photo_path(connection_id)).ok()?;
        let mime = photo_kind(&bytes)?;
        Some(Photo { bytes, mime })
    }

    pub fn secure_photo(&self, connection_id: i64) {
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let path = self.photo_path(connection_id);
            if path.is_file() {
                let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(crate::rules::PRIVATE_FILE_MODE));
            }
        }
        #[cfg(not(unix))]
        let _ = connection_id;
    }

    fn keep_photo(&self, connection_id: i64, photo: &Photo) -> std::io::Result<()> {
        let path = self.photo_path(connection_id);
        if let Some(dir) = path.parent() {
            crate::db::private_dir(dir)?;
        }
        let staging = path.with_extension("next");
        let _ = std::fs::remove_file(&staging);
        crate::db::private_file(&staging)?;
        std::fs::write(&staging, &photo.bytes)?;
        std::fs::rename(&staging, &path)
    }

    fn photo_stamp(&self, connection_id: i64) -> Option<String> {
        let path = self.photo_path(connection_id);
        let meta = std::fs::metadata(&path).ok()?;
        let changed = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        Some(match self.profiles.photo_at(connection_id).filter(|k| k.at > 0) {
            Some(Kept { at, full: true }) => at.to_string(),
            Some(Kept { at, full: false }) => format!("{at}{SMALL_PHOTO_STAMP}"),
            None => changed.to_string(),
        })
    }

    pub fn engram_view(&self, connection_id: i64) -> Option<EngramView> {
        let profile = self.profiles.get(connection_id)?;
        let name = profile.name.trim().to_string();
        if name.is_empty() {
            return None;
        }
        let photo = self
            .photo_stamp(connection_id)
            .map(|stamp| format!("{ENGRAM_ROUTE}{connection_id}/photo?v={stamp}"));
        Some(EngramView {
            name,
            age: profile
                .birth_date
                .as_deref()
                .and_then(|b| crate::continuity::age_of(b, chrono::Local::now().date_naive())),
            photo,
            body: profile.gender.physique(),
        })
    }

    pub async fn refresh_any(&self, connection_id: i64) -> Option<Profile> {
        let rows = store::sealed_keys(&self.db(), connection_id, i64::MAX as usize).ok()?;
        let mut live: Vec<(String, Vec<u8>)> = rows
            .into_iter()
            .filter(|(row, _, _)| row.invalid_at.is_none())
            .map(|(_, hash, sealed)| (hash, sealed))
            .collect();
        self.profiles.order(connection_id, &mut live);
        for (_, sealed) in live.into_iter().take(PROFILE_KEYS_MAX) {
            let Some(key) = self.sealer.open(&sealed) else { continue };
            if let Some(found) = self.refresh_profile(connection_id, &key).await {
                return Some(found);
            }
        }
        None
    }

    pub async fn refresh_profile(&self, connection_id: i64, key: &str) -> Option<Profile> {
        let link = self.link(connection_id)?;
        let wait = Duration::from_millis(self.rules.profile_read_ms);
        let known = self.profiles.photo_at(connection_id).filter(|_| self.photo_path(connection_id).is_file());
        let hash = crate::vault::digest(key);
        let Some(Read {
            profile: found,
            photo,
            full_failed,
        }) = read(&self.http, &link.base_url, key, wait, known).await
        else {
            self.profiles.read_with(connection_id, &hash, false);
            self.note("profile_missed", &[("connection", Field::Num(connection_id))]);
            return None;
        };
        self.profiles.read_with(connection_id, &hash, true);
        let told = match full_failed {
            Some(why) => lock(&self.profiles.full_failed).insert(connection_id, why) != Some(why),
            None => {
                if photo.as_ref().is_some_and(|(_, full)| *full) {
                    lock(&self.profiles.full_failed).remove(&connection_id);
                }
                false
            }
        };
        if let (true, Some(why)) = (told, full_failed) {
            self.note("photo_full_failed", &[("connection", Field::Num(connection_id)), ("reason", Field::Word(why))]);
        }
        if save(&self.db(), connection_id, &found).is_err() {
            self.note("profile_unsaved", &[("connection", Field::Num(connection_id))]);
        }
        let before = self.engram_view(connection_id);
        match (found.photo_at, photo) {
            (None, _) => {
                let _ = std::fs::remove_file(self.photo_path(connection_id));
                self.profiles.set_photo_at(connection_id, None);
            }
            (Some(at), Some((photo, full))) => match self.keep_photo(connection_id, &photo) {
                Ok(()) => self.profiles.set_photo_at(connection_id, Some(Kept { at, full })),
                Err(_) => self.note("photo_unsaved", &[("connection", Field::Num(connection_id))]),
            },
            (Some(_), None) => {}
        }
        let spoken = self.lang(connection_id);
        self.profiles.put(connection_id, found.clone());
        if self.lang(connection_id) != spoken {
            self.listeners.tell(connection_id, Duration::from_millis(self.rules.mcp_notify_ms));
        }
        if self.engram_view(connection_id) != before {
            self.announce_connection(connection_id);
        }
        self.note(
            "profile_read",
            &[
                ("connection", Field::Num(connection_id)),
                ("language", Field::Word(found.language.code())),
                ("gender", Field::Word(found.gender.as_str())),
            ],
        );
        Some(found)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_profile_resource_is_read_with_lenient_defaults() {
        let p = parse(
            r#"{ "name": "Deniz", "birthDate": "1990-04-02", "gender": "female", "language": "en", "textIndex": "x" }"#,
            7,
        )
        .unwrap();
        assert_eq!(
            p,
            Profile {
                name: "Deniz".into(),
                birth_date: Some("1990-04-02".into()),
                gender: Gender::Female,
                language: Lang::En,
                read_at: 7,
                photo_at: None,
            }
        );
        let odd = parse(r#"{ "gender": "robot", "language": "fr" }"#, 1).unwrap();
        assert_eq!((odd.gender, odd.language, odd.name.as_str()), (Gender::Other, Lang::Tr, ""));
        assert!(parse("not json", 1).is_none());
    }

    #[test]
    fn a_profile_is_kept_per_connection_across_restarts() {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::migrate(&conn, None, crate::db::MIGRATIONS).unwrap();
        let c = store::add_connection(&conn, "a", "http://a", "h").unwrap();
        let first = parse(r#"{ "name": "Ali", "gender": "male", "language": "tr" }"#, 1).unwrap();
        save(&conn, c, &first).unwrap();
        let second = Profile {
            language: Lang::En,
            read_at: 2,
            ..first.clone()
        };
        save(&conn, c, &second).unwrap();
        assert_eq!(load(&conn).unwrap().get(&c), Some(&second));
    }
}
