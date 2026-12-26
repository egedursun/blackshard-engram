mod common;

use std::sync::mpsc;
use std::time::{Duration, Instant};

use common::{bound, deadline, free, place, Fixed};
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
    let _bound = deadline("a window run loop", Duration::from_secs(60));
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

#[test]
fn the_first_close_explains_itself_once() {
    let dir = tempfile::tempdir().unwrap();
    let data = dir.path().join("data");
    assert!(shell::close_note_due(&data));
    assert!(data.join(shell::CLOSE_NOTE).exists());
    assert!(!shell::close_note_due(&data));
}

#[test]
fn quitting_asks_only_while_work_runs() {
    use engram_world_desktop::status::Status;
    let idle = Status::default();
    let busy = Status {
        open_worlds: 1,
        running_jobs: 2,
    };
    assert!(!shell::quit_needs_asking(idle, false));
    assert!(shell::quit_needs_asking(busy, false));
    assert!(!shell::quit_needs_asking(busy, true), "a confirmed quit is not asked again");
}

#[test]
fn a_tray_counts_only_when_it_is_built_and_can_be_seen() {
    assert!(shell::tray_usable(true, true));
    assert!(!shell::tray_usable(true, false));
    assert!(!shell::tray_usable(false, true));
    if !cfg!(target_os = "linux") {
        assert!(shell::tray_visible());
    }
}

#[test]
fn the_busy_port_dialog_maps_its_buttons() {
    use engram_world_desktop::shell::{busy_choice, Busy};
    use engram_world_desktop::words::Lang;
    use tauri_plugin_dialog::MessageDialogResult as Answer;
    for lang in [Lang::Tr, Lang::En] {
        assert_eq!(busy_choice(&Answer::Yes, lang), Busy::Open);
        assert_eq!(busy_choice(&Answer::No, lang), Busy::Retry);
        assert_eq!(busy_choice(&Answer::Cancel, lang), Busy::Quit);
        assert_eq!(busy_choice(&Answer::Custom(lang.open_running().into()), lang), Busy::Open);
        assert_eq!(busy_choice(&Answer::Custom(lang.retry().into()), lang), Busy::Retry);
        assert_eq!(busy_choice(&Answer::Custom(lang.quit().into()), lang), Busy::Quit);
    }
}

#[test]
fn same_origin_new_windows_open_as_titled_viewers() {
    let first = shell::viewer_label();
    let second = shell::viewer_label();
    assert!(first.starts_with("viewer-") && second.starts_with("viewer-"));
    assert_ne!(first, second);
}

#[test]
fn closing_with_a_tray_writes_the_one_time_note() {
    let dir = tempfile::tempdir().unwrap();
    let app = mock_builder().build(mock_context(noop_assets())).unwrap();
    let handle = app.handle().clone();
    shell::launch(&handle, &place(dir.path(), 0, None), &Fixed).unwrap();
    handle.state::<Tray>().set(true);
    let window = shell::open_window(&handle, handle.state::<Screen>().url.clone()).unwrap();
    let (ready, running) = mpsc::channel::<()>();
    let (tx, rx) = mpsc::channel::<bool>();
    let worker = handle.clone();
    let marker = dir.path().join(shell::CLOSE_NOTE);
    std::thread::spawn(move || {
        running.recv_timeout(Duration::from_secs(10)).unwrap();
        window.close().unwrap();
        let noted = until(|| marker.exists());
        worker.state::<Tray>().set(false);
        tx.send(noted).unwrap();
        worker.get_webview_window(MAIN).unwrap().close().unwrap();
    });
    let _bound = deadline("a window run loop", Duration::from_secs(60));
    app.run(move |app, event| {
        if matches!(event, RunEvent::Ready) {
            let _ = ready.send(());
        }
        shell::on_event(app, event)
    });
    assert!(rx.recv_timeout(Duration::from_secs(30)).unwrap());
}

#[test]
fn the_window_appears_after_its_first_paint() {
    let page: tauri::Url = "http://127.0.0.1:7740/".parse().unwrap();
    let blank: tauri::Url = "about:blank".parse().unwrap();
    assert!(shell::paints(true, &page));
    assert!(!shell::paints(false, &page));
    assert!(!shell::paints(true, &blank));
    assert!(shell::FIRST_PAINT_WAIT <= Duration::from_secs(5));
}

#[test]
fn the_first_window_fits_a_small_screen_and_keeps_its_size_on_a_big_one() {
    let want = (1320.0, 860.0);
    let least = (1040.0, 700.0);
    assert_eq!(shell::fit(want, least, Some((1366.0, 728.0))), (1256.0, 700.0));
    assert_eq!(shell::fit(want, least, Some((1512.0, 944.0))), (1320.0, 860.0));
    assert_eq!(shell::fit(want, least, Some((1000.0, 600.0))), (1000.0, 600.0));
    assert_eq!(shell::fit(want, least, None), want);
    assert_eq!(shell::fit(want, least, Some((0.0, 0.0))), want);
}

#[test]
fn every_menu_can_check_for_updates_and_each_entry_does_something() {
    use engram_world_desktop::menu::{self, ACTIONS, APP_ITEMS, SEPARATOR, STATUS, TRAY, UPDATES};
    use engram_world_desktop::words::Lang;
    assert!(TRAY.contains(&UPDATES) && APP_ITEMS.contains(&UPDATES));
    for id in TRAY.iter().chain(APP_ITEMS) {
        if *id == SEPARATOR || *id == STATUS {
            continue;
        }
        assert!(ACTIONS.contains(id), "{id} has no action");
        for lang in [Lang::Tr, Lang::En] {
            assert!(!menu::text(lang, id, "").is_empty(), "{id}");
        }
        assert_ne!(menu::text(Lang::Tr, id, ""), menu::text(Lang::En, id, ""), "{id}");
    }
    for lang in [Lang::Tr, Lang::En] {
        assert_eq!(menu::text(lang, UPDATES, ""), lang.check_updates());
        assert_eq!(menu::text(lang, STATUS, "2 worlds open"), "2 worlds open");
        assert!(!lang.menu().bring_all_to_front.is_empty());
    }
    let app = mock_builder().build(mock_context(noop_assets())).unwrap();
    let handle = app.handle().clone();
    assert!(matches!(
        tauri::async_runtime::block_on(engram_world_desktop::updater::check(&handle)),
        engram_world_desktop::updater::Checked::Off
    ));
    for id in ACTIONS.iter().filter(|id| **id != menu::QUIT) {
        shell::on_menu(&handle, id);
    }
}
