use std::sync::Arc;

use rmcp::model::CallToolResult;
use rusqlite::types::Value as SqlValue;
use rusqlite::{params_from_iter, Connection, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::app::App;
use crate::life::{iso, parse_iso};
use crate::memory::{Part, PART_COLUMNS};
use crate::rules::Rules;
use crate::search::{fold, match_query};
use crate::store::{message_of, Sql, MESSAGE_COLUMNS};
use crate::text::Code;

pub const VIEWS: [&str; 3] = ["conversations", "messages", "summaries"];
pub const ROLES: [&str; 2] = ["person", "agent"];
pub const SORTS: [&str; 3] = ["newest", "oldest", "relevance"];

#[derive(Clone, Debug, Default, Deserialize, PartialEq)]
pub struct HistoryQuery {
    #[serde(default)]
    pub view: Option<String>,
    #[serde(default)]
    pub conversation_id: Option<i64>,
    #[serde(default)]
    pub query: Option<String>,
    #[serde(default)]
    pub from: Option<String>,
    #[serde(default)]
    pub to: Option<String>,
    #[serde(default)]
    pub role: Option<String>,
    #[serde(default)]
    pub self_started: Option<bool>,
    #[serde(default)]
    pub around: Option<i64>,
    #[serde(default)]
    pub sort: Option<String>,
    #[serde(default)]
    pub offset: Option<i64>,
    #[serde(default)]
    pub limit: Option<i64>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum View {
    Conversations,
    Messages,
    Summaries,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Order {
    Newest,
    Oldest,
    Relevance,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Filter {
    pub view: View,
    pub conversation_id: Option<i64>,
    pub words: Option<String>,
    pub matching: Option<String>,
    pub from: Option<i64>,
    pub to: Option<i64>,
    pub role: Option<String>,
    pub self_started: Option<bool>,
    pub around: Option<i64>,
    pub order: Order,
    pub offset: i64,
    pub limit: i64,
}

fn time_of(value: &Option<String>) -> Result<Option<i64>, Code> {
    match value.as_deref().map(str::trim).filter(|v| !v.is_empty()) {
        None => Ok(None),
        Some(v) => parse_iso(v).map(Some).ok_or(Code::ChatHistoryBadInput),
    }
}

pub fn filter_of(q: &HistoryQuery, rules: &Rules) -> Result<Filter, Code> {
    let bad = Code::ChatHistoryBadInput;
    let view = match q.view.as_deref().map(str::trim).filter(|v| !v.is_empty()) {
        None | Some("messages") => View::Messages,
        Some("conversations") => View::Conversations,
        Some("summaries") => View::Summaries,
        Some(_) => return Err(bad),
    };
    if q.query.as_deref().is_some_and(|t| !crate::search::query_fits(t)) {
        return Err(bad);
    }
    let words = q.query.as_deref().map(fold).map(|w| w.trim().to_string()).filter(|w| !w.is_empty());
    let matching = q.query.as_deref().and_then(match_query);
    let order = match q.sort.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        None if words.is_some() => Order::Relevance,
        None | Some("newest") => Order::Newest,
        Some("oldest") => Order::Oldest,
        Some("relevance") if words.is_some() => Order::Relevance,
        Some(_) => return Err(bad),
    };
    let role = match q.role.as_deref().map(str::trim).filter(|r| !r.is_empty()) {
        None => None,
        Some(r) if ROLES.contains(&r) => Some(r.to_string()),
        Some(_) => return Err(bad),
    };
    let offset = q.offset.unwrap_or(0);
    let limit = q.limit.unwrap_or(rules.list_limit as i64);
    if offset < 0 || limit < 1 || limit > rules.list_limit_max as i64 {
        return Err(bad);
    }
    Ok(Filter {
        view,
        conversation_id: q.conversation_id,
        words,
        matching,
        from: time_of(&q.from)?,
        to: time_of(&q.to)?,
        role,
        self_started: q.self_started,
        around: q.around,
        order,
        offset,
        limit,
    })
}

fn page(items: Vec<Value>, total: i64, offset: i64) -> Value {
    let next = offset + items.len() as i64;
    json!({
        "total": total,
        "offset": offset,
        "next_offset": (!items.is_empty() && next < total).then_some(next),
        "items": items,
    })
}

struct Where {
    sql: String,
    args: Vec<SqlValue>,
}

impl Where {
    fn new(world: i64) -> Where {
        Where {
            sql: " WHERE c.world_id = ? AND c.deleted_at IS NULL".into(),
            args: vec![SqlValue::Integer(world)],
        }
    }

    fn add(&mut self, clause: &str, values: Vec<SqlValue>) {
        self.sql.push_str(" AND ");
        self.sql.push_str(clause);
        self.args.extend(values);
    }

    fn shared(&mut self, f: &Filter) {
        if let Some(id) = f.conversation_id {
            self.add("c.id = ?", vec![SqlValue::Integer(id)]);
        }
        if let Some(own) = f.self_started {
            self.add("c.self_started = ?", vec![SqlValue::Integer(own as i64)]);
        }
    }
}

fn message_json(m: &crate::protocol::MessageView, title: &str, origin: Option<&str>) -> Value {
    json!({
        "id": m.message_id,
        "conversation_id": m.conversation_id,
        "conversation": title,
        "seq": m.seq,
        "role": match m.role {
            crate::protocol::Role::Person => "person",
            crate::protocol::Role::Agent => "agent",
            crate::protocol::Role::Robots => "robots",
            crate::protocol::Role::Engram => "engram",
            crate::protocol::Role::Notice => "notice",
        },
        "status": m.status.as_str(),
        "text": m.text,
        "origin": origin,
        "files": m.attachments.iter().map(|a| a.name.clone()).chain(m.files.iter().map(|f| f.name.clone())).collect::<Vec<_>>(),
        "created_at": iso(m.created_at),
    })
}

const SHOWN: &str = "m.status NOT IN ('queued', 'streaming')";

fn message_rows(conn: &Connection, sql: &str, args: &[SqlValue]) -> Sql<Vec<Value>> {
    let mut stmt = conn.prepare(sql)?;
    let rows = stmt.query_map(params_from_iter(args.iter()), |r| {
        let view = message_of(r)?;
        let title: String = r.get(13)?;
        let origin = view.origin.clone();
        Ok((view, title, origin))
    })?;
    let mut out = Vec::new();
    for row in rows {
        let (mut view, title, origin) = row?;
        crate::messages::fill(conn, std::slice::from_mut(&mut view))?;
        out.push(message_json(&view, &title, origin.as_deref()));
    }
    Ok(out)
}

fn prefixed(columns: &str) -> String {
    columns.split(", ").map(|c| format!("m.{c}")).collect::<Vec<_>>().join(", ")
}

pub fn messages(conn: &Connection, world: i64, f: &Filter) -> Sql<Option<Value>> {
    let columns = format!("{}, c.title", prefixed(MESSAGE_COLUMNS));
    if let Some(around) = f.around {
        let at: Option<(i64, i64)> = conn
            .query_row(
                "SELECT m.conversation_id, m.seq FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE m.id = ?1 AND c.world_id = ?2 AND c.deleted_at IS NULL",
                rusqlite::params![around, world],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        let Some((conversation, seq)) = at else { return Ok(None) };
        let base = format!("SELECT {columns} FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE m.conversation_id = ? AND {SHOWN}");
        let mut before = message_rows(
            conn,
            &format!("{base} AND m.seq < ? ORDER BY m.seq DESC LIMIT ?"),
            &[SqlValue::Integer(conversation), SqlValue::Integer(seq), SqlValue::Integer(f.limit)],
        )?;
        before.reverse();
        let middle = message_rows(
            conn,
            &format!("{base} AND m.seq = ?"),
            &[SqlValue::Integer(conversation), SqlValue::Integer(seq)],
        )?;
        let after = message_rows(
            conn,
            &format!("{base} AND m.seq > ? ORDER BY m.seq ASC LIMIT ?"),
            &[SqlValue::Integer(conversation), SqlValue::Integer(seq), SqlValue::Integer(f.limit)],
        )?;
        let items: Vec<Value> = before.into_iter().chain(middle).chain(after).collect();
        let total = items.len() as i64;
        let mut out = page(items, total, 0);
        out["around"] = json!(around);
        return Ok(Some(out));
    }
    let mut w = Where::new(world);
    w.shared(f);
    w.add(SHOWN, Vec::new());
    if let Some(q) = &f.matching {
        w.add(
            "m.id IN (SELECT rowid FROM messages_fts WHERE messages_fts MATCH ?)",
            vec![SqlValue::Text(q.clone())],
        );
    }
    if let Some(from) = f.from {
        w.add("m.created_at >= ?", vec![SqlValue::Integer(from)]);
    }
    if let Some(to) = f.to {
        w.add("m.created_at <= ?", vec![SqlValue::Integer(to)]);
    }
    if let Some(role) = &f.role {
        w.add("m.role = ?", vec![SqlValue::Text(role.clone())]);
    }
    let from = " FROM messages m JOIN conversations c ON c.id = m.conversation_id";
    let total: i64 = conn.query_row(&format!("SELECT count(*){from}{}", w.sql), params_from_iter(w.args.iter()), |r| r.get(0))?;
    let order = match (f.order, &f.matching) {
        (Order::Relevance, Some(_)) => {
            "(SELECT bm25(messages_fts) FROM messages_fts WHERE messages_fts MATCH ? AND rowid = m.id) ASC, m.created_at DESC, m.id DESC"
        }
        (Order::Oldest, _) => "m.created_at ASC, m.id ASC",
        _ => "m.created_at DESC, m.id DESC",
    };
    let mut args = w.args.clone();
    if let (Order::Relevance, Some(q)) = (f.order, &f.matching) {
        args.push(SqlValue::Text(q.clone()));
    }
    args.push(SqlValue::Integer(f.limit));
    args.push(SqlValue::Integer(f.offset));
    let items = message_rows(conn, &format!("SELECT {columns}{from}{} ORDER BY {order} LIMIT ? OFFSET ?", w.sql), &args)?;
    Ok(Some(page(items, total, f.offset)))
}

pub fn conversations(conn: &Connection, world: i64, f: &Filter) -> Sql<Value> {
    let mut w = Where::new(world);
    w.shared(f);
    if f.words.is_some() {
        let mut values = vec![SqlValue::Text(f.words.clone().unwrap_or_default())];
        let by_text = match &f.matching {
            Some(q) => {
                values.push(SqlValue::Text(q.clone()));
                " OR c.id IN (SELECT m.conversation_id FROM messages m WHERE m.id IN (SELECT rowid FROM messages_fts WHERE messages_fts MATCH ?))"
            }
            None => "",
        };
        w.add(&format!("(instr(c.title_fold, ?) > 0{by_text})"), values);
    }
    if let Some(from) = f.from {
        w.add("c.updated_at >= ?", vec![SqlValue::Integer(from)]);
    }
    if let Some(to) = f.to {
        w.add("c.updated_at <= ?", vec![SqlValue::Integer(to)]);
    }
    if let Some(role) = &f.role {
        w.add(
            "EXISTS (SELECT 1 FROM messages r WHERE r.conversation_id = c.id AND r.role = ?)",
            vec![SqlValue::Text(role.clone())],
        );
    }
    let total: i64 = conn.query_row(
        &format!("SELECT count(*) FROM conversations c{}", w.sql),
        params_from_iter(w.args.iter()),
        |r| r.get(0),
    )?;
    let mut args = w.args.clone();
    let order = match f.order {
        Order::Relevance => {
            args.push(SqlValue::Text(f.words.clone().unwrap_or_default()));
            "(instr(c.title_fold, ?) > 0) DESC, c.updated_at DESC, c.id DESC"
        }
        Order::Oldest => "c.updated_at ASC, c.id ASC",
        Order::Newest => "c.updated_at DESC, c.id DESC",
    };
    args.push(SqlValue::Integer(f.limit));
    args.push(SqlValue::Integer(f.offset));
    let mut stmt = conn.prepare(&format!(
        "SELECT c.id, c.title, c.self_started, c.created_at, c.updated_at, (SELECT count(*) FROM messages m WHERE m.conversation_id = c.id AND {SHOWN}), (SELECT count(*) FROM summary_parts s WHERE s.conversation_id = c.id) FROM conversations c{} ORDER BY {order} LIMIT ? OFFSET ?",
        w.sql
    ))?;
    let items: Vec<Value> = stmt
        .query_map(params_from_iter(args.iter()), |r| {
            Ok(json!({
                "id": r.get::<_, i64>(0)?,
                "title": r.get::<_, String>(1)?,
                "self_started": r.get::<_, i64>(2)? == 1,
                "created_at": iso(r.get(3)?),
                "updated_at": iso(r.get(4)?),
                "messages": r.get::<_, i64>(5)?,
                "summaries": r.get::<_, i64>(6)?,
            }))
        })?
        .collect::<Sql<_>>()?;
    Ok(page(items, total, f.offset))
}

pub fn summaries(conn: &Connection, world: i64, f: &Filter) -> Sql<Value> {
    let mut w = Where::new(world);
    w.shared(f);
    if let Some(from) = f.from {
        w.add("s.created_at >= ?", vec![SqlValue::Integer(from)]);
    }
    if let Some(to) = f.to {
        w.add("s.created_at <= ?", vec![SqlValue::Integer(to)]);
    }
    let order = match f.order {
        Order::Oldest => "s.created_at ASC, s.id ASC",
        _ => "s.created_at DESC, s.id DESC",
    };
    let mut stmt = conn.prepare(&format!(
        "SELECT {PART_COLUMNS}, c.title FROM summary_parts s JOIN conversations c ON c.id = s.conversation_id{} ORDER BY {order}",
        w.sql
    ))?;
    let rows: Vec<(Part, String)> = stmt
        .query_map(params_from_iter(w.args.iter()), |r| {
            let packed: Vec<u8> = r.get(5)?;
            Ok((
                Part {
                    id: r.get(0)?,
                    conversation_id: r.get(1)?,
                    kind: r.get(2)?,
                    from_seq: r.get(3)?,
                    to_seq: r.get(4)?,
                    text: crate::db::unpack(&packed),
                    created_at: r.get(6)?,
                },
                r.get(7)?,
            ))
        })?
        .collect::<Sql<_>>()?;
    let terms: Vec<String> = f
        .words
        .as_deref()
        .map(|w| w.split(|c: char| !c.is_alphanumeric()).filter(|t| !t.is_empty()).map(str::to_string).collect())
        .unwrap_or_default();
    let mut found: Vec<(usize, Part, String)> = rows
        .into_iter()
        .filter_map(|(p, title)| {
            let folded = fold(&p.text);
            let hits = terms.iter().filter(|t| folded.contains(t.as_str())).count();
            (terms.is_empty() || hits == terms.len()).then(|| (terms.iter().map(|t| folded.matches(t.as_str()).count()).sum(), p, title))
        })
        .collect();
    if f.order == Order::Relevance {
        found.sort_by_key(|f| std::cmp::Reverse(f.0));
    }
    let total = found.len() as i64;
    let items: Vec<Value> = found
        .into_iter()
        .skip(f.offset as usize)
        .take(f.limit as usize)
        .map(|(_, p, title)| {
            json!({
                "id": p.id,
                "conversation_id": p.conversation_id,
                "conversation": title,
                "kind": p.kind,
                "first_seq": p.from_seq + 1,
                "last_seq": p.to_seq,
                "text": p.text,
                "created_at": iso(p.created_at),
            })
        })
        .collect();
    Ok(page(items, total, f.offset))
}

pub fn lookup(conn: &Connection, world: i64, f: &Filter) -> Result<Value, Code> {
    let found = match f.view {
        View::Messages => messages(conn, world, f).map_err(|_| Code::Storage)?.ok_or(Code::ChatHistoryBadInput)?,
        View::Conversations => conversations(conn, world, f).map_err(|_| Code::Storage)?,
        View::Summaries => summaries(conn, world, f).map_err(|_| Code::Storage)?,
    };
    let mut out = found;
    out["view"] = json!(match f.view {
        View::Conversations => "conversations",
        View::Messages => "messages",
        View::Summaries => "summaries",
    });
    Ok(out)
}

impl App {
    pub async fn chat_history_call(self: &Arc<Self>, connection_id: i64, args: &Value, meta: Option<&Value>) -> Result<CallToolResult, Code> {
        let job = self.caller(connection_id, meta).await?;
        if !self.is_open(job.world_id) {
            return Err(Code::WorldNotOpen);
        }
        let q: HistoryQuery = serde_json::from_value(args.clone()).map_err(|_| Code::ChatHistoryBadInput)?;
        let f = filter_of(&q, &self.rules)?;
        let found = lookup(&self.db(), job.world_id, &f)?;
        if let Some(anim) = crate::tools::phone_of(crate::living::CHAT_HISTORY) {
            self.body_phone(job.world_id, &job.id, anim);
        }
        Ok(CallToolResult::structured(found))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rules::RULES;

    #[test]
    fn the_history_input_is_checked_and_a_query_sorts_by_relevance() {
        let f = filter_of(&HistoryQuery::default(), &RULES).unwrap();
        assert_eq!((f.view, f.order, f.offset, f.limit), (View::Messages, Order::Newest, 0, 20));
        let q = filter_of(
            &HistoryQuery {
                query: Some("Kırmızı".into()),
                ..HistoryQuery::default()
            },
            &RULES,
        )
        .unwrap();
        assert_eq!((q.order, q.words.as_deref()), (Order::Relevance, Some("kirmizi")));
        for bad in [
            HistoryQuery {
                view: Some("days".into()),
                ..HistoryQuery::default()
            },
            HistoryQuery {
                role: Some("robot".into()),
                ..HistoryQuery::default()
            },
            HistoryQuery {
                sort: Some("relevance".into()),
                ..HistoryQuery::default()
            },
            HistoryQuery {
                from: Some("dün".into()),
                ..HistoryQuery::default()
            },
            HistoryQuery {
                limit: Some(101),
                ..HistoryQuery::default()
            },
            HistoryQuery {
                offset: Some(-1),
                ..HistoryQuery::default()
            },
        ] {
            assert_eq!(filter_of(&bad, &RULES).err(), Some(Code::ChatHistoryBadInput), "{bad:?}");
        }
    }
}
