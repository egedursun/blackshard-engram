use std::sync::Arc;

use axum::extract::rejection::QueryRejection;
use axum::extract::{Query, State};
use axum::http::HeaderMap;
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::app::App;
use crate::db::unpack;
use crate::http::{failure, signed_in};
use crate::store::Sql;
use crate::text::Code;

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct CrewView {
    pub job_id: String,
    pub title: String,
    pub index: Option<i64>,
    pub status: String,
    pub started_at: i64,
    pub ended_at: Option<i64>,
    pub report: Option<String>,
    pub steps: i64,
    pub tool: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
pub struct CrewQuery {
    #[serde(default)]
    pub job: Option<String>,
}

pub fn crew(conn: &Connection, world_id: i64, parent: &str) -> Sql<Vec<CrewView>> {
    let mut stmt = conn.prepare(
        "SELECT j.id, coalesce(j.title, ''), j.helper_index, j.status, j.started_at, j.ended_at,
                (SELECT r.report FROM robot_reports r WHERE r.job_id = j.id AND r.kind = 'report' AND r.report IS NOT NULL ORDER BY r.created_at DESC LIMIT 1),
                j.final_text,
                (SELECT count(*) FROM activity_log a WHERE a.job_id = j.id AND a.kind = 'tool'),
                (SELECT a.name FROM activity_log a WHERE a.job_id = j.id AND a.kind = 'tool' AND a.status = 'running' ORDER BY a.started_at DESC, a.id DESC LIMIT 1)
         FROM jobs j WHERE j.world_id = ?1 AND j.parent_job = ?2 AND j.kind = 'helper' ORDER BY coalesce(j.helper_index, 0), j.started_at",
    )?;
    let rows = stmt.query_map(params![world_id, parent], |r| {
        let report: Option<Vec<u8>> = r.get(6)?;
        let last: Option<Vec<u8>> = r.get(7)?;
        let report = report.or(last).map(|b| unpack(&b)).filter(|t| !t.trim().is_empty());
        Ok(CrewView {
            job_id: r.get(0)?,
            title: r.get(1)?,
            index: r.get(2)?,
            status: r.get(3)?,
            started_at: r.get(4)?,
            ended_at: r.get(5)?,
            report,
            steps: r.get(8)?,
            tool: r.get(9)?,
        })
    })?;
    rows.collect()
}

async fn list(State(app): State<Arc<App>>, headers: HeaderMap, query: Result<Query<CrewQuery>, QueryRejection>) -> Response {
    let session = match signed_in(&app, &headers) {
        Ok((_, s)) => s,
        Err(refused) => return refused,
    };
    let Ok(Query(asked)) = query else { return failure(Code::BadRequest) };
    let Some(job) = asked.job.filter(|j| !j.is_empty() && j.len() <= 80) else {
        return failure(Code::BadRequest);
    };
    match crew(&app.db(), session.world_id, &job) {
        Ok(found) => Json(found).into_response(),
        Err(_) => failure(Code::Storage),
    }
}

pub fn router(app: Arc<App>) -> Router {
    Router::new().route("/api/robots", get(list)).with_state(app)
}

pub fn export(config: &ts_rs::Config) -> Result<(), String> {
    CrewView::export_all(config).map_err(|e| e.to_string())
}
