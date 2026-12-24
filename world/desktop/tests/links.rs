use std::collections::HashSet;
use std::path::Path;

use engram_world_desktop::links::{destination, route, Downloads, Route};
use tauri::Url;

fn own() -> Vec<Url> {
    ["http://127.0.0.1:7740/", "http://127.0.0.1:5400", "tauri://localhost"]
        .iter()
        .map(|u| u.parse().unwrap())
        .collect()
}

fn at(url: &str) -> Route {
    route(&url.parse().unwrap(), &own())
}

#[test]
fn the_screen_s_own_pages_stay_in_the_app() {
    assert_eq!(at("http://127.0.0.1:7740/"), Route::InApp);
    assert_eq!(at("http://127.0.0.1:7740/api/files/12"), Route::InApp);
    assert_eq!(at("http://127.0.0.1:7740/?panel=1#x"), Route::InApp);
    assert_eq!(at("http://127.0.0.1:5400/index.html"), Route::InApp);
    assert_eq!(at("tauri://localhost/index.html"), Route::InApp);
    assert_eq!(at("about:blank"), Route::InApp);
    assert_eq!(at("blob:http://127.0.0.1:7740/0b2c"), Route::InApp);
}

#[test]
fn outside_links_open_in_the_system_browser() {
    assert_eq!(at("https://blackshard.dev/docs"), Route::Browser);
    assert_eq!(at("http://example.com/a?b=c"), Route::Browser);
    assert_eq!(at("http://localhost:7740/"), Route::Browser);
    assert_eq!(at("http://127.0.0.1:7741/"), Route::Browser);
    assert_eq!(at("mailto:someone@example.com"), Route::Browser);
}

#[test]
fn other_schemes_are_refused() {
    assert_eq!(at("file:///etc/passwd"), Route::Refuse);
    assert_eq!(at("javascript:alert(1)"), Route::Refuse);
    assert_eq!(at("data:text/html,<p>x</p>"), Route::Refuse);
    assert_eq!(at("ftp://example.com/x"), Route::Refuse);
    assert_eq!(at("vscode://file/x"), Route::Refuse);
}

#[test]
fn downloads_land_in_the_downloads_folder_without_overwriting() {
    let dir = tempfile::tempdir().unwrap();
    let downloads = dir.path();
    assert_eq!(
        destination(downloads, Path::new("/somewhere/else/report.md"), &HashSet::new()),
        downloads.join("report.md")
    );
    std::fs::write(downloads.join("report.md"), "old").unwrap();
    assert_eq!(destination(downloads, Path::new("report.md"), &HashSet::new()), downloads.join("report (1).md"));
    std::fs::write(downloads.join("report (1).md"), "old").unwrap();
    assert_eq!(destination(downloads, Path::new("report.md"), &HashSet::new()), downloads.join("report (2).md"));
    assert_eq!(destination(downloads, Path::new("../../.ssh"), &HashSet::new()), downloads.join("ssh"));
    assert_eq!(destination(downloads, Path::new(""), &HashSet::new()), downloads.join("download"));
    assert_eq!(destination(downloads, Path::new("a\u{7}b.txt"), &HashSet::new()), downloads.join("a_b.txt"));
    std::fs::write(downloads.join("notes"), "old").unwrap();
    assert_eq!(destination(downloads, Path::new("notes"), &HashSet::new()), downloads.join("notes (1)"));
}

#[test]
fn a_finished_download_remembers_where_it_went() {
    let downloads = Downloads::default();
    let url: Url = "http://127.0.0.1:7740/api/files/3".parse().unwrap();
    downloads.begin(&url, "/tmp/x/report.md".into());
    assert_eq!(downloads.finish(&url), Some("/tmp/x/report.md".into()));
    assert_eq!(downloads.finish(&url), None);
}

#[test]
fn simultaneous_downloads_of_the_same_name_get_their_own_files() {
    let dir = tempfile::tempdir().unwrap();
    let downloads = Downloads::default();
    let a: Url = "http://127.0.0.1:7740/api/files/1".parse().unwrap();
    let b: Url = "http://127.0.0.1:7740/api/files/2".parse().unwrap();
    let c: Url = "http://127.0.0.1:7740/api/files/3".parse().unwrap();
    let first = downloads.reserve(&a, dir.path(), Path::new("report.md"));
    let second = downloads.reserve(&b, dir.path(), Path::new("report.md"));
    let third = downloads.reserve(&c, dir.path(), Path::new("report.md"));
    assert_eq!(first, dir.path().join("report.md"));
    assert_eq!(second, dir.path().join("report (1).md"));
    assert_eq!(third, dir.path().join("report (2).md"));
    assert_eq!(downloads.finish(&a), Some(first.clone()));
    let again = downloads.reserve(&a, dir.path(), Path::new("report.md"));
    assert_eq!(again, first, "a finished, unwritten name is free again");
    let mut taken = HashSet::new();
    taken.insert(dir.path().join("x.txt"));
    assert_eq!(destination(dir.path(), Path::new("x.txt"), &taken), dir.path().join("x (1).txt"));
}
