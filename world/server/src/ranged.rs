use std::io::SeekFrom;
use std::path::Path;

use axum::body::{Body, Bytes};
use axum::http::header::{ACCEPT_RANGES, CONTENT_LENGTH, CONTENT_RANGE, RANGE};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use futures_util::{stream, Stream, StreamExt};
use tokio::fs::File;
use tokio::io::{AsyncReadExt, AsyncSeekExt};

pub const CHUNK: usize = 64 * 1024;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Span {
    Whole,
    Part { start: u64, end: u64 },
    Unsatisfiable,
}

impl Span {
    pub fn of(headers: &HeaderMap, len: u64) -> Span {
        span(headers.get(RANGE).and_then(|v| v.to_str().ok()), len)
    }
}

pub fn span(asked: Option<&str>, len: u64) -> Span {
    let Some(spec) = asked.map(str::trim).and_then(|a| a.strip_prefix("bytes=")) else {
        return Span::Whole;
    };
    if spec.contains(',') {
        return Span::Whole;
    }
    let Some((from, to)) = spec.trim().split_once('-') else {
        return Span::Whole;
    };
    let (from, to) = (from.trim(), to.trim());
    if from.is_empty() {
        let Ok(tail) = to.parse::<u64>() else { return Span::Whole };
        if tail == 0 || len == 0 {
            return Span::Unsatisfiable;
        }
        return Span::Part {
            start: len.saturating_sub(tail),
            end: len - 1,
        };
    }
    let Ok(start) = from.parse::<u64>() else { return Span::Whole };
    let end = match to {
        "" => None,
        t => match t.parse::<u64>() {
            Ok(e) if e >= start => Some(e),
            _ => return Span::Whole,
        },
    };
    if start >= len {
        return Span::Unsatisfiable;
    }
    Span::Part {
        start,
        end: end.unwrap_or(len - 1).min(len - 1),
    }
}

pub fn unsatisfiable(len: u64) -> Response {
    let mut headers = HeaderMap::new();
    headers.insert(ACCEPT_RANGES, HeaderValue::from_static("bytes"));
    if let Ok(v) = HeaderValue::from_str(&format!("bytes */{len}")) {
        headers.insert(CONTENT_RANGE, v);
    }
    (StatusCode::RANGE_NOT_SATISFIABLE, headers).into_response()
}

pub fn framed(span: Span, len: u64, headers: &mut HeaderMap) -> Option<(StatusCode, u64, u64)> {
    headers.insert(ACCEPT_RANGES, HeaderValue::from_static("bytes"));
    let (status, start, count) = match span {
        Span::Unsatisfiable => return None,
        Span::Whole => (StatusCode::OK, 0, len),
        Span::Part { start, end } => {
            if let Ok(v) = HeaderValue::from_str(&format!("bytes {start}-{end}/{len}")) {
                headers.insert(CONTENT_RANGE, v);
            }
            (StatusCode::PARTIAL_CONTENT, start, end - start + 1)
        }
    };
    headers.insert(CONTENT_LENGTH, HeaderValue::from(count));
    Some((status, start, count))
}

fn read(file: File, left: u64) -> impl Stream<Item = std::io::Result<Bytes>> {
    stream::unfold((file, left), |(mut file, left)| async move {
        if left == 0 {
            return None;
        }
        let mut buf = vec![0u8; usize::try_from(left).unwrap_or(CHUNK).min(CHUNK)];
        match file.read(&mut buf).await {
            Ok(0) => None,
            Ok(n) => {
                buf.truncate(n);
                Some((Ok(Bytes::from(buf)), (file, left - n as u64)))
            }
            Err(e) => Some((Err(e), (file, 0))),
        }
    })
}

pub fn window<S, E>(body: S, skip: u64, take: u64) -> impl Stream<Item = Result<Bytes, E>>
where
    S: Stream<Item = Result<Bytes, E>> + Unpin,
{
    stream::unfold((body, skip, take), |(mut body, mut skip, take)| async move {
        loop {
            if take == 0 {
                return None;
            }
            match body.next().await? {
                Err(e) => return Some((Err(e), (body, 0, 0))),
                Ok(chunk) => {
                    let len = chunk.len() as u64;
                    if skip >= len {
                        skip -= len;
                        continue;
                    }
                    let to = len.min(skip + take);
                    let part = chunk.slice(skip as usize..to as usize);
                    let left = take - (to - skip);
                    return Some((Ok(part), (body, 0, left)));
                }
            }
        }
    })
}

pub async fn serve(path: &Path, method: &Method, asked: &HeaderMap, mut headers: HeaderMap) -> Option<Response> {
    let mut file = File::open(path).await.ok()?;
    let meta = file.metadata().await.ok()?;
    if !meta.is_file() {
        return None;
    }
    let len = meta.len();
    let Some((status, start, count)) = framed(Span::of(asked, len), len, &mut headers) else {
        return Some(unsatisfiable(len));
    };
    if method == Method::HEAD {
        return Some((status, headers).into_response());
    }
    if start > 0 {
        file.seek(SeekFrom::Start(start)).await.ok()?;
    }
    Some((status, headers, Body::from_stream(read(file, count))).into_response())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn byte_ranges_are_read_the_way_browsers_ask_for_them() {
        assert_eq!(span(None, 10), Span::Whole);
        assert_eq!(span(Some("bytes=0-3"), 10), Span::Part { start: 0, end: 3 });
        assert_eq!(span(Some("bytes=4-"), 10), Span::Part { start: 4, end: 9 });
        assert_eq!(span(Some("bytes=-3"), 10), Span::Part { start: 7, end: 9 });
        assert_eq!(span(Some("bytes=-30"), 10), Span::Part { start: 0, end: 9 });
        assert_eq!(span(Some("bytes=5-99"), 10), Span::Part { start: 5, end: 9 });
        assert_eq!(span(Some("bytes=10-"), 10), Span::Unsatisfiable);
        assert_eq!(span(Some("bytes=-0"), 10), Span::Unsatisfiable);
        assert_eq!(span(Some("bytes=0-"), 0), Span::Unsatisfiable);
        assert_eq!(span(Some("bytes=5-2"), 10), Span::Whole);
        assert_eq!(span(Some("bytes=0-1,4-5"), 10), Span::Whole);
        assert_eq!(span(Some("items=0-1"), 10), Span::Whole);
        assert_eq!(span(Some("bytes=x-1"), 10), Span::Whole);
    }

    #[tokio::test]
    async fn a_window_skips_and_cuts_across_chunk_edges() {
        let chunks: Vec<Result<Bytes, std::io::Error>> = vec![Ok(Bytes::from_static(b"abc")), Ok(Bytes::from_static(b"defg")), Ok(Bytes::from_static(b"hij"))];
        let got: Vec<u8> = window(stream::iter(chunks), 2, 6)
            .map(|c| c.unwrap().to_vec())
            .collect::<Vec<_>>()
            .await
            .concat();
        assert_eq!(got, b"cdefgh");
    }
}
