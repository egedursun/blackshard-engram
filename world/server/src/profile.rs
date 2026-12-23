use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use rmcp::model::{ReadResourceRequestParams, ResourceContents};
use rmcp::transport::streamable_http_client::{StreamableHttpClientTransport, StreamableHttpClientTransportConfig};
use rmcp::ServiceExt;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;

use crate::app::{lock, App};
use crate::db::now_ms;
use crate::log::Field;
use crate::protocol::Gender;
use crate::rules::{MCP_PATH, PROFILE_URI};
use crate::store::{self, Sql};
use crate::text::Lang;

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Profile {
    pub name: String,
    pub birth_date: Option<String>,
    pub gender: Gender,
    pub language: Lang,
    pub read_at: i64,
}

#[derive(Default)]
pub struct Profiles {
    known: Mutex<HashMap<i64, Profile>>,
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
    })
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

pub async fn read(http: &reqwest::Client, base_url: &str, key: &str, wait: Duration) -> Option<Profile> {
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
        let _ = client.cancel().await;
        let text = result.ok()?.contents.into_iter().find_map(|c| match c {
            ResourceContents::TextResourceContents { text, .. } => Some(text),
            _ => None,
        })?;
        parse(&text, now_ms())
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
}

pub fn watch(app: Arc<App>) {
    tokio::spawn(async move {
        let every = Duration::from_millis(app.rules.profile_every_ms);
        loop {
            tokio::time::sleep(every).await;
            for link in app.links() {
                let probe = store::probe_key(&app.db(), link.id).ok().flatten();
                if let Some(key) = probe.and_then(|(_, sealed)| app.sealer.open(&sealed)) {
                    app.refresh_profile(link.id, &key).await;
                }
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

    pub async fn refresh_profile(&self, connection_id: i64, key: &str) -> Option<Profile> {
        let link = self.link(connection_id)?;
        let wait = Duration::from_millis(self.rules.profile_read_ms);
        let Some(found) = read(&self.http, &link.base_url, key, wait).await else {
            self.note("profile_missed", &[("connection", Field::Num(connection_id))]);
            return None;
        };
        if save(&self.db(), connection_id, &found).is_err() {
            self.note("profile_unsaved", &[("connection", Field::Num(connection_id))]);
        }
        self.profiles.put(connection_id, found.clone());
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
                read_at: 7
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
