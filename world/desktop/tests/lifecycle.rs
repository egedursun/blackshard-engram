mod common;

use common::{bound, free, place, Fixed};
use engram_world_desktop::server::Running;
use engram_world_desktop::shell::{self, MAIN};
use tauri::test::{mock_builder, mock_context, noop_assets};
use tauri::{Manager, RunEvent, WebviewUrl};

#[test]
fn the_app_starts_the_server_and_quitting_stops_it() {
    let dir = tempfile::tempdir().unwrap();
    let app = mock_builder().build(mock_context(noop_assets())).unwrap();
    let handle = app.handle().clone();
    let url = shell::launch(&handle, &place(dir.path(), 0, None), &Fixed).unwrap();
    assert!(matches!(url, WebviewUrl::App(_)));
    let addr = handle.state::<Running>().addr().unwrap();
    assert!(bound(addr));
    shell::on_event(&handle, RunEvent::MainEventsCleared);
    assert!(bound(addr));
    shell::on_event(&handle, RunEvent::Exit);
    assert_eq!(handle.state::<Running>().addr(), None);
    assert!(free(addr));
    shell::on_event(&handle, RunEvent::Exit);
}

#[test]
fn quitting_without_a_server_is_harmless() {
    let app = mock_builder().build(mock_context(noop_assets())).unwrap();
    shell::on_event(app.handle(), RunEvent::Exit);
    shell::reveal(app.handle());
}

#[test]
fn the_main_window_opens_and_can_be_revealed() {
    let app = mock_builder().build(mock_context(noop_assets())).unwrap();
    let handle = app.handle().clone();
    let window = shell::open_window(&handle, WebviewUrl::App("index.html".into())).unwrap();
    assert_eq!(window.label(), MAIN);
    assert!(handle.get_webview_window(MAIN).is_some());
    shell::reveal(&handle);
}

#[test]
fn development_takes_the_screen_port_from_the_dev_url() {
    let mut context = mock_context::<tauri::test::MockRuntime, _>(noop_assets());
    context.config_mut().build.dev_url = Some("http://127.0.0.1:5400".parse().unwrap());
    assert_eq!(shell::screen_port(context.config()), Some(5400));
    context.config_mut().build.dev_url = None;
    assert_eq!(shell::screen_port(context.config()), None);
}

#[test]
fn the_window_tells_the_screen_when_it_is_shown_hidden_or_minimized() {
    assert_eq!(
        shell::shown_script(false, false),
        "window.dispatchEvent(new CustomEvent('engram-window', { detail: { visible: false, focused: false } }))"
    );
    assert!(shell::shown_script(true, true).contains("visible: true, focused: true"));
    let app = mock_builder().build(mock_context(noop_assets())).unwrap();
    let handle = app.handle().clone();
    assert_eq!(shell::tell_shown(&handle), None);
    shell::open_window(&handle, WebviewUrl::App("index.html".into())).unwrap();
    assert!(shell::tell_shown(&handle).is_some());
}

#[test]
fn the_window_hears_of_every_output_device_change_and_the_listener_goes_away_on_quit() {
    use engram_world_desktop::devices::{self, Output, Reason};
    assert_eq!(
        devices::device_script(Output { devices: 3, default: 71 }, Reason::Device),
        "window.dispatchEvent(new CustomEvent('engram-audio-device', { detail: { devices: 3, default: 71, reason: 'device' } }))"
    );
    assert!(devices::device_script(Output { devices: 1, default: 2 }, Reason::Unlock).contains("reason: 'unlock'"));
    assert!(devices::device_script(Output { devices: 1, default: 2 }, Reason::Wake).contains("reason: 'wake'"));
    let now = devices::current();
    let watched = devices::Devices::watch(|_| {});
    // Compiled per system: only the macOS `Devices` holds CoreAudio listeners and removes them when dropped; elsewhere
    // it is an empty stand-in, which `watch` never returns.
    #[cfg(target_os = "macos")]
    {
        let mut watched = watched.expect("CoreAudio takes the listener");
        assert!(now.devices >= 1);
        assert_eq!(watched.device(), now.default);
        assert!(watched.watching() >= 3, "the system lists plus at least the default device's own properties");
        assert_eq!(watched.follow(), now.default);
        let count = watched.watching();
        assert_eq!(watched.follow(), now.default);
        assert_eq!(watched.watching(), count);
        drop(watched);
    }
    #[cfg(not(target_os = "macos"))]
    assert!(watched.is_none());
    let app = mock_builder().build(mock_context(noop_assets())).unwrap();
    let handle = app.handle().clone();
    assert!(!shell::tell_device(&handle, now, Reason::Device));
    assert_eq!(shell::follow_device(&handle), None);
    shell::open_window(&handle, WebviewUrl::App("index.html".into())).unwrap();
    assert!(shell::tell_device(&handle, now, Reason::Wake));
    assert_eq!(shell::watch_devices(&handle), cfg!(target_os = "macos"));
    assert!(!shell::watch_devices(&handle));
    if cfg!(target_os = "macos") {
        assert_eq!(shell::follow_device(&handle), Some(now.default));
    }
    assert!(shell::tell_device(&handle, now, Reason::Unlock));
    assert_eq!(shell::unwatch_devices(&handle), cfg!(target_os = "macos"));
    assert!(!shell::unwatch_devices(&handle));
    assert_eq!(shell::follow_device(&handle), None);
    shell::stop(&handle);
}
