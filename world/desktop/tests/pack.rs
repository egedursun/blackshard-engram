mod common;

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::net::TcpListener;
use std::sync::{Arc, Mutex};

use engram_world_desktop::pack::{base_from, client, keep_fetching, local_source, Miss, Pack};
use engram_world_server::log::Sink;
use tauri::Url;

#[derive(Default)]
struct Rules {
    cut_first_at: Option<usize>,
    ignore_range: bool,
}

type Asked = Arc<Mutex<Vec<(String, Option<String>)>>>;

struct Fake {
    base: Url,
    asked: Asked,
}

fn fake(files: HashMap<String, Vec<u8>>, rules: Rules) -> Fake {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let base: Url = format!("http://{}/", listener.local_addr().unwrap()).parse().unwrap();
    let asked: Asked = Arc::default();
    let seen = Arc::clone(&asked);
    std::thread::spawn(move || {
        let mut cut = rules.cut_first_at;
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { continue };
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut first = String::new();
            reader.read_line(&mut first).unwrap();
            let path = first.split_whitespace().nth(1).unwrap_or("/").trim_start_matches('/').to_string();
            let mut range = None;
            loop {
                let mut line = String::new();
                reader.read_line(&mut line).unwrap();
                if line.trim().is_empty() {
                    break;
                }
                if let Some((k, v)) = line.split_once(':') {
                    if k.eq_ignore_ascii_case("range") {
                        range = Some(v.trim().to_string());
                    }
                }
            }
            seen.lock().unwrap().push((path.clone(), range.clone()));
            let Some(bytes) = files.get(&path) else {
                let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                continue;
            };
            let from = range
                .filter(|_| !rules.ignore_range)
                .and_then(|r| r.strip_prefix("bytes=")?.strip_suffix('-')?.parse::<usize>().ok());
            let (status, body) = match from {
                Some(n) => (
                    format!("206 Partial Content\r\nContent-Range: bytes {n}-{}/{}", bytes.len() - 1, bytes.len()),
                    &bytes[n..],
                ),
                None => ("200 OK".to_string(), &bytes[..]),
            };
            let _ = write!(stream, "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len());
            let send = cut.take().map_or(body.len(), |c| c.min(body.len()));
            let _ = stream.write_all(&body[..send]);
        }
    });
    Fake { base, asked }
}

fn track(id: &str, bytes: &[u8]) -> String {
    format!(r#"{{"id":"{id}","bytes":{},"sha256":"{}"}}"#, bytes.len(), common::sha(bytes))
}

fn manifest(tracks: &[(&str, &[u8])]) -> String {
    let rows: Vec<String> = tracks.iter().map(|(id, b)| track(id, b)).collect();
    format!(r#"{{"tracks":[{}]}}"#, rows.join(","))
}

fn hosted(tracks: &[(&str, &[u8])]) -> HashMap<String, Vec<u8>> {
    tracks.iter().map(|(_, b)| (format!("{}.opus", common::sha(b)), b.to_vec())).collect()
}

fn names(dir: &std::path::Path) -> Vec<String> {
    let mut out: Vec<String> = std::fs::read_dir(dir)
        .unwrap()
        .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    out.sort();
    out
}

fn song(seed: u8, len: usize) -> Vec<u8> {
    (0..len).map(|i| (i as u8).wrapping_mul(31).wrapping_add(seed)).collect()
}

#[tokio::test]
async fn every_track_is_fetched_checked_and_stored_under_its_hash() {
    let (a, b) = (song(1, 3000), song(2, 5000));
    let tracks: [(&str, &[u8]); 2] = [("jazz-a", &a), ("pop-b", &b)];
    let server = fake(hosted(&tracks), Rules::default());
    let dir = tempfile::tempdir().unwrap();
    let pack = Pack::new(dir.path().join("music"), &manifest(&tracks));
    assert!(!pack.ready());
    assert_eq!(pack.percent(), 0);
    assert_eq!(pack.fetch(&client().unwrap(), &server.base).await, Ok(()));
    assert!(pack.ready());
    assert_eq!(pack.percent(), 100);
    let mut want = vec![format!("{}.opus", common::sha(&a)), format!("{}.opus", common::sha(&b))];
    want.sort();
    assert_eq!(names(dir.path().join("music").as_path()), want);
    assert_eq!(std::fs::read(pack.file("pop-b").unwrap()).unwrap(), b);
    assert_eq!(pack.file("missing"), None);
}

#[tokio::test]
async fn a_cut_download_resumes_from_where_it_stopped_with_a_range_request() {
    let a = song(3, 4000);
    let tracks: [(&str, &[u8]); 1] = [("jazz-a", &a)];
    let server = fake(
        hosted(&tracks),
        Rules {
            cut_first_at: Some(1000),
            ..Rules::default()
        },
    );
    let dir = tempfile::tempdir().unwrap();
    let pack = Pack::new(dir.path().join("music"), &manifest(&tracks));
    let http = client().unwrap();
    assert_eq!(pack.fetch(&http, &server.base).await, Err(Miss::Offline));
    assert_eq!(pack.percent(), 25);
    assert_eq!(pack.file("jazz-a"), None);
    assert_eq!(pack.fetch(&http, &server.base).await, Ok(()));
    let asked = server.asked.lock().unwrap().clone();
    assert_eq!(asked[0].1, None);
    assert_eq!(asked[1].1.as_deref(), Some("bytes=1000-"));
    assert_eq!(std::fs::read(pack.file("jazz-a").unwrap()).unwrap(), a);
}

#[tokio::test]
async fn a_host_that_ignores_the_range_starts_the_file_again_instead_of_appending() {
    let a = song(4, 2000);
    let tracks: [(&str, &[u8]); 1] = [("jazz-a", &a)];
    let server = fake(
        hosted(&tracks),
        Rules {
            ignore_range: true,
            ..Rules::default()
        },
    );
    let dir = tempfile::tempdir().unwrap();
    let pack = Pack::new(dir.path().join("music"), &manifest(&tracks));
    std::fs::create_dir_all(dir.path().join("music").as_path()).unwrap();
    std::fs::write(dir.path().join("music").as_path().join(format!("{}.part", common::sha(&a))), &a[..700]).unwrap();
    assert_eq!(pack.fetch(&client().unwrap(), &server.base).await, Ok(()));
    assert_eq!(std::fs::read(pack.file("jazz-a").unwrap()).unwrap(), a);
}

#[tokio::test]
async fn a_file_that_does_not_match_its_hash_is_thrown_away_and_never_served() {
    let a = song(5, 2000);
    let tracks: [(&str, &[u8]); 1] = [("jazz-a", &a)];
    let mut files = hosted(&tracks);
    files.values_mut().for_each(|b| b[10] ^= 0xff);
    let server = fake(files, Rules::default());
    let dir = tempfile::tempdir().unwrap();
    let pack = Pack::new(dir.path().join("music"), &manifest(&tracks));
    assert_eq!(pack.fetch(&client().unwrap(), &server.base).await, Err(Miss::Corrupt));
    assert!(names(dir.path().join("music").as_path()).is_empty());
    assert!(!pack.ready());
}

#[tokio::test]
async fn a_new_manifest_fetches_only_changed_tracks_and_drops_the_old_ones_after() {
    let (a, b, c) = (song(6, 1500), song(7, 1500), song(8, 1500));
    let old: [(&str, &[u8]); 2] = [("jazz-a", &a), ("pop-b", &b)];
    let new: [(&str, &[u8]); 2] = [("jazz-a", &a), ("pop-b", &c)];
    let mut files = hosted(&old);
    files.extend(hosted(&new));
    let server = fake(files, Rules::default());
    let dir = tempfile::tempdir().unwrap();
    let http = client().unwrap();
    let first = Pack::new(dir.path().join("music"), &manifest(&old));
    assert_eq!(first.fetch(&http, &server.base).await, Ok(()));
    std::fs::write(dir.path().join("music").as_path().join("stale.part"), b"x").unwrap();
    server.asked.lock().unwrap().clear();
    let second = Pack::new(dir.path().join("music"), &manifest(&new));
    assert_eq!(second.fetch(&http, &server.base).await, Ok(()));
    let asked: Vec<String> = server.asked.lock().unwrap().iter().map(|(p, _)| p.clone()).collect();
    assert_eq!(asked, vec![format!("{}.opus", common::sha(&c))]);
    let mut want = vec![format!("{}.opus", common::sha(&a)), format!("{}.opus", common::sha(&c))];
    want.sort();
    assert_eq!(names(dir.path().join("music").as_path()), want);
}

struct Lines(Mutex<Vec<String>>);

impl Sink for Lines {
    fn line(&self, text: String) {
        self.0.lock().unwrap().push(text);
    }
}

#[tokio::test]
async fn offline_it_says_so_once_in_the_log_and_waits_quietly() {
    let closed = TcpListener::bind("127.0.0.1:0").unwrap();
    let base: Url = format!("http://{}/", closed.local_addr().unwrap()).parse().unwrap();
    drop(closed);
    let dir = tempfile::tempdir().unwrap();
    let a = song(9, 100);
    let pack = Arc::new(Pack::new(dir.path().join("music"), &manifest(&[("jazz-a", &a)])));
    assert_eq!(pack.fetch(&client().unwrap(), &base).await, Err(Miss::Offline));
    let log = Arc::new(Lines(Mutex::new(Vec::new())));
    let task = tokio::spawn(keep_fetching(Arc::clone(&pack), client().unwrap(), base, log.clone()));
    // The line comes when the first try fails. A refused connection to a closed local port fails at once on macOS and
    // Linux, but Windows retries it for about two seconds first (World CI's Windows job saw no line after 500 ms), so
    // the line is waited for; then the task stays quiet.
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(30);
    while log.0.lock().unwrap().is_empty() {
        assert!(std::time::Instant::now() < deadline, "no line within 30 s of going offline");
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
    tokio::time::sleep(std::time::Duration::from_millis(500)).await;
    task.abort();
    let lines = log.0.lock().unwrap().clone();
    assert_eq!(lines.len(), 1);
    assert!(lines[0].contains("music_waiting"));
    assert!(names(dir.path().join("music").as_path()).is_empty());
    assert!(!pack.ready());
}

#[test]
fn the_music_lives_next_to_the_update_feed_on_the_same_host() {
    let feed: Url = engram_world_desktop::updater::DEFAULT_URL.parse().unwrap();
    assert_eq!(
        base_from(&feed).unwrap().as_str(),
        "https://github.com/egedursun/blackshard-engram/releases/download/world-music/"
    );
    let shipped = Pack::shipped(std::path::PathBuf::from("/nowhere"));
    assert!(!shipped.ready());
    assert_eq!(shipped.percent(), 0);
}

#[tokio::test]
async fn a_local_build_with_no_release_reachable_seeds_every_track_from_its_checkout() {
    let (a, b) = (song(7, 2500), song(8, 3500));
    let tracks: [(&str, &[u8]); 2] = [("jazz-a", &a), ("pop-b", &b)];
    let checkout = tempfile::tempdir().unwrap();
    std::fs::write(checkout.path().join("jazz-a.opus"), &a).unwrap();
    std::fs::write(checkout.path().join("pop-b.opus"), &b).unwrap();
    let dir = tempfile::tempdir().unwrap();
    let pack = Pack::new(dir.path().join("music"), &manifest(&tracks));
    assert_eq!(pack.seed(checkout.path()), 2);
    assert!(pack.ready());
    assert_eq!(std::fs::read(pack.file("jazz-a").unwrap()).unwrap(), a);
    assert_eq!(pack.seed(checkout.path()), 0);
    let closed: Url = format!("http://127.0.0.1:{}/", common::free_port()).parse().unwrap();
    let pack = Arc::new(pack);
    tokio::time::timeout(
        std::time::Duration::from_secs(2),
        keep_fetching(Arc::clone(&pack), client().unwrap(), closed, Arc::new(Lines(Mutex::new(Vec::new())))),
    )
    .await
    .unwrap();
    assert_eq!(pack.percent(), 100);
}

#[test]
fn a_checkout_file_that_does_not_match_its_hash_is_not_seeded() {
    let a = song(9, 2000);
    let tracks: [(&str, &[u8]); 1] = [("jazz-a", &a)];
    let checkout = tempfile::tempdir().unwrap();
    std::fs::write(checkout.path().join("jazz-a.opus"), &a[..1500]).unwrap();
    let dir = tempfile::tempdir().unwrap();
    let pack = Pack::new(dir.path().join("music"), &manifest(&tracks));
    assert_eq!(pack.seed(checkout.path()), 0);
    assert!(!pack.ready());
    assert!(names(dir.path().join("music").as_path()).is_empty());
}

#[test]
fn a_local_build_finds_every_manifest_track_in_its_checkout() {
    let dir = tempfile::tempdir().unwrap();
    let pack = Pack::shipped(dir.path().join("music"));
    assert!(!pack.ready());
    assert!(pack.seed(&local_source()) > 0);
    assert!(pack.ready(), "every track in assets/music.json is in assets/music with its sha256");
}
