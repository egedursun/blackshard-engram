mod common;

use std::sync::mpsc;
use std::time::{Duration, Instant};

use common::{bound, free, place, Fixed};
use engram_world_desktop::server::Running;
use engram_world_desktop::shell::{self, Screen, Tray, BLANK, MAIN, OPEN};
use tauri::test::{mock_builder, mock_context, noop_assets, MockRuntime};
use tauri::{AppHandle, Manager, RunEvent, WebviewUrl};

fn until(what: impl Fn() -> bool) -> bool {
    let started = Instant::now();
    while started.elapsed() < Duration::from_secs(10) {
        if what() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    what()
}

fn page(handle: &AppHandle<MockRuntime>) -> String {
    handle
        .get_webview_window(MAIN)
        .and_then(|w| w.url().ok())
        .map(|u| u.to_string())
        .unwrap_or_default()
}

#[derive(Debug)]
struct Seen {
    resting: bool,
    server_kept: bool,
    hidden_page: String,
    back: String,
}

#[test]
fn closing_the_window_ends_the_screen_and_open_brings_it_back_while_the_server_runs() {
    let dir = tempfile::tempdir().unwrap();
    let app = mock_builder().build(mock_context(noop_assets())).unwrap();
    let handle = app.handle().clone();
    shell::launch(&handle, &place(dir.path(), 0, None), &Fixed).unwrap();
    handle.state::<Tray>().set(true);
    let screen = handle.state::<Screen>().page.to_string();
    let window = shell::open_window(&handle, handle.state::<Screen>().url.clone()).unwrap();
    let addr = handle.state::<Running>().addr().unwrap();
    let (tx, rx) = mpsc::channel::<Seen>();
    let (ready, running) = mpsc::channel::<()>();
    let worker = handle.clone();
    std::thread::spawn(move || {
        running.recv_timeout(Duration::from_secs(10)).unwrap();
        window.close().unwrap();
        let resting = until(|| page(&worker) == BLANK);
        let hidden_page = page(&worker);
        let server_kept = bound(addr);
        shell::on_menu(&worker, OPEN);
        let back = page(&worker);
        worker.state::<Tray>().set(false);
        tx.send(Seen {
            resting,
            server_kept,
            hidden_page,
            back,
        })
        .unwrap();
        worker.get_webview_window(MAIN).unwrap().close().unwrap();
    });
    app.run(move |app, event| {
        if matches!(event, RunEvent::Ready) {
            let _ = ready.send(());
        }
        shell::on_event(app, event)
    });
    let seen = rx.recv_timeout(Duration::from_secs(30)).unwrap();
    assert!(seen.resting, "{seen:?}");
    assert_eq!(seen.hidden_page, BLANK);
    assert!(seen.server_kept);
    assert_eq!(seen.back, screen);
    assert!(free(addr), "closing the window without a tray quits and stops the server");
    assert_eq!(handle.state::<Running>().addr(), None);
}

#[test]
fn open_builds_the_window_when_there_is_none() {
    let dir = tempfile::tempdir().unwrap();
    let app = mock_builder().build(mock_context(noop_assets())).unwrap();
    let handle = app.handle().clone();
    let url = shell::launch(&handle, &place(dir.path(), 0, None), &Fixed).unwrap();
    assert!(matches!(url, WebviewUrl::App(_)));
    assert!(handle.get_webview_window(MAIN).is_none());
    shell::on_menu(&handle, OPEN);
    let window = handle.get_webview_window(MAIN).expect("Open builds the main window");
    assert_eq!(window.label(), MAIN);
    shell::reveal(&handle);
    assert_eq!(handle.webview_windows().len(), 1);
    shell::stop(&handle);
}

#[test]
fn without_a_server_reveal_builds_nothing() {
    let app = mock_builder().build(mock_context(noop_assets())).unwrap();
    shell::reveal(app.handle());
    shell::on_menu(app.handle(), OPEN);
    assert!(app.handle().get_webview_window(MAIN).is_none());
}

#[test]
fn a_shown_window_is_not_navigated_again() {
    let dir = tempfile::tempdir().unwrap();
    let app = mock_builder().build(mock_context(noop_assets())).unwrap();
    let handle = app.handle().clone();
    shell::launch(&handle, &place(dir.path(), 0, None), &Fixed).unwrap();
    let window = shell::open_window(&handle, WebviewUrl::External("http://127.0.0.1:9/?panel=1".parse().unwrap())).unwrap();
    shell::reveal(&handle);
    assert_eq!(window.url().unwrap().as_str(), "http://127.0.0.1:9/?panel=1");
    shell::rest(&handle);
    assert_eq!(window.url().unwrap().as_str(), BLANK);
    shell::reveal(&handle);
    assert_eq!(window.url().unwrap(), handle.state::<Screen>().page);
    shell::stop(&handle);
}
