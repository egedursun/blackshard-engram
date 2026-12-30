use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;

use engram_world_server::log::Sink;
use engram_world_server::vault::Vault;
use tauri::menu::{Menu, MenuItem, Submenu};
use tauri::plugin::TauriPlugin;
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::webview::{DownloadEvent, NewWindowResponse};
use tauri::{AppHandle, Manager, RunEvent, Runtime, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_window_state::StateFlags;

use crate::bridge::{self, Bridge, KeyStore};
use crate::links::{self, Downloads, Route};
use crate::logs::{self, FileLog};
use crate::menu::{self, StatusItem, ABOUT, LOGS, UPDATES};
pub use crate::menu::{OPEN, QUIT};
use crate::notices::Watch;
use crate::pack::{self, Pack};
use crate::rules::MUSIC_DIR;
use crate::screen;
use crate::server::{Failure, Place, Running, Server};
use crate::status::{self, Status};
use crate::words::Lang;

pub const MAIN: &str = "main";
pub const VIEWER: &str = "viewer";
pub const TITLE: &str = "Engram World";
pub const BLANK: &str = "about:blank";
pub const CLOSE_NOTE: &str = ".close-note-shown";
pub const STATUS_EVERY: Duration = Duration::from_secs(10);
pub const SHOWN_EVENT: &str = "engram-window";
const APP_PLACES: [&str; 2] = ["tauri://localhost", "http://tauri.localhost"];

pub struct Screen {
    pub url: WebviewUrl,
    pub page: Url,
    pub server: Url,
    pub own: Vec<Url>,
    pub data: PathBuf,
    pub log: Arc<FileLog>,
}

#[derive(Default)]
pub struct Quitting(pub AtomicBool);

#[derive(Default)]
pub struct Pending(pub std::sync::Mutex<Option<i64>>);

pub const OPEN_EVENT: &str = "engram-open";

static VIEWERS: AtomicUsize = AtomicUsize::new(0);

#[derive(Default)]
pub struct Tray(pub AtomicBool);

impl Tray {
    pub fn set(&self, installed: bool) {
        self.0.store(installed, Ordering::SeqCst);
    }

    pub fn installed(&self) -> bool {
        self.0.load(Ordering::SeqCst)
    }
}

pub fn context<R: Runtime>() -> tauri::Context<R> {
    tauri::generate_context!()
}

pub fn run() {
    tauri::Builder::default()
        .plugin(single_instance())
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED | StateFlags::FULLSCREEN)
                .with_filter(remembers)
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(crate::updater::plugin())
        .invoke_handler(bridge::handler())
        .setup(|app| {
            start(app.handle());
            Ok(())
        })
        .build(context())
        .expect("Engram World failed to start")
        .run(on_event);
}

pub fn remembers(label: &str) -> bool {
    label == MAIN
}

pub fn single_instance<R: Runtime>() -> TauriPlugin<R> {
    tauri_plugin_single_instance::init(|app, _, _| reveal(app))
}

pub fn screen_port(config: &tauri::Config) -> Option<u16> {
    if !tauri::is_dev() {
        return None;
    }
    config.build.dev_url.as_ref().and_then(|u| u.port_or_known_default())
}

fn vault() -> Box<dyn Vault> {
    #[cfg(feature = "probe")]
    return crate::probe::vault();
    #[cfg(not(feature = "probe"))]
    engram_world_server::vault::system()
}

#[cfg(feature = "probe")]
fn keys<R: Runtime>(_app: &AppHandle<R>, _data: &Path) -> (Box<dyn KeyStore>, bool) {
    (Box::new(bridge::Memory::default()), true)
}

#[cfg(not(feature = "probe"))]
fn keys<R: Runtime>(app: &AppHandle<R>, data: &Path) -> (Box<dyn KeyStore>, bool) {
    bridge::system_keys(app.try_state::<Running>().and_then(|r| r.app()), data)
}

fn start<R: Runtime>(app: &AppHandle<R>) {
    let place = match Place::from_env(tauri::is_dev(), screen_port(app.config())) {
        Ok(place) => place,
        Err(failure) => return refuse(app, Lang::current(), &failure, None),
    };
    let lang = Lang::restore(&place.data);
    let mut kept = true;
    let launched = launch(app, &place, vault().as_ref()).and_then(|url| {
        let (store, persistent) = keys(app, &place.data);
        kept = persistent;
        let bridge = Bridge::new(store, Box::new(bridge::System(app.clone())), &place.data);
        let bridge = if kept { bridge } else { bridge.session_only() };
        connect(app, bridge).map_err(|e| Failure::Listen(e.to_string()))?;
        Ok(url)
    });
    if let Err(failure) = launched {
        if let Failure::Busy(port) = failure {
            return busy(app, lang, port);
        }
        return refuse(app, lang, &failure, Some(&place.data));
    }
    if let Some(screen) = app.try_state::<Screen>() {
        logs::catch_panics(Arc::clone(&screen.log));
    }
    watch_signals(app);
    watch_unlock(app);
    watch_wake(app);
    watch_devices(app);
    watch_stuck(app);
    #[cfg(target_os = "macos")]
    if let Ok(bar) = menu::app(app, lang) {
        let _ = app.set_menu(bar);
    }
    app.on_menu_event(|app, event| on_menu(app, event.id().as_ref()));
    let built = install_tray(app, lang);
    if built.is_err() {
        note(app, "tray_failed");
    }
    let usable = tray_usable(built.is_ok(), tray_visible());
    if !usable && !cfg!(target_os = "macos") {
        let _ = fallback_menu(app, lang);
    }
    app.state::<Tray>().set(usable);
    let at_login = crate::launch::started_at_login(std::env::args());
    if !crate::launch::starts_hidden(at_login, usable) {
        if let Err(e) = show(app) {
            refuse(app, lang, &Failure::Listen(e.to_string()), Some(&place.data));
        }
    }
    crate::launch::register_once(app, &place.data);
    watch_status(app);
    watch_notices(app);
    if !kept {
        note(app, "keychain_missing");
        app.dialog()
            .message(lang.keychain_missing_body())
            .title(lang.keychain_missing_title())
            .kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCustom(lang.ok().into()))
            .show(|_| {});
    }
    crate::updater::schedule(app);
}

pub fn resting<R: Runtime>(app: &AppHandle<R>) -> bool {
    app.get_webview_window(MAIN)
        .map(|w| w.url().map(|u| u.scheme() == "about").unwrap_or(true))
        .unwrap_or(true)
}

pub fn notify_closed<R: Runtime>(app: &AppHandle<R>, lang: Lang) -> usize {
    use crate::notices::{allowed, kind_of, Kind};
    let (Some(running), Some(watch), Some(bridge)) = (app.try_state::<Running>(), app.try_state::<Watch>(), app.try_state::<Bridge>()) else {
        return 0;
    };
    let Some(server) = running.app() else { return 0 };
    let rest = resting(app);
    let found = watch.take(&server, rest);
    let waiting = watch.approvals(&server, rest);
    let Some(world) = watch.world() else { return 0 };
    let alerts = engram_world_server::prefs::load(&server.db(), world)
        .ok()
        .flatten()
        .map(|s| s.alerts)
        .unwrap_or_default();
    let engram = server.persona_name(world);
    let mut told = 0;
    for notice in &found {
        let kind = kind_of(&notice.role, notice.origin.as_deref());
        if !allowed(kind, &alerts) {
            continue;
        }
        let handle = app.clone();
        let conversation = notice.conversation;
        let body = lang.notice_body(kind, notice.title.as_deref(), &crate::plain::plain(&notice.text));
        bridge.tell(
            &lang.notice_title(&engram, kind),
            &body,
            Some(Box::new(move || open_conversation(&handle, Some(conversation)))),
        );
        told += 1;
    }
    if allowed(Kind::Approval, &alerts) {
        for approval in &waiting {
            let handle = app.clone();
            let conversation = approval.conversation_id;
            let body = lang.approval_waiting(&crate::human::tool(&approval.tool, lang));
            bridge.tell(
                &lang.notice_title(&engram, Kind::Approval),
                &body,
                Some(Box::new(move || open_conversation(&handle, conversation))),
            );
            told += 1;
        }
    }
    told
}

fn watch_notices<R: Runtime>(app: &AppHandle<R>) {
    let app = app.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(crate::notices::POLL);
        if app.try_state::<Running>().and_then(|r| r.app()).is_none() {
            return;
        }
        notify_closed(&app, Lang::current());
    });
}

pub fn open_script(conversation: i64) -> String {
    format!("window.dispatchEvent(new CustomEvent('{OPEN_EVENT}', {{ detail: {{ conversation: {conversation} }} }}))")
}

pub fn page_for(page: &Url, conversation: Option<i64>) -> Url {
    let mut url = page.clone();
    if let Some(id) = conversation {
        url.query_pairs_mut().append_pair("conversation", &id.to_string());
    }
    url
}

pub fn open_conversation<R: Runtime>(app: &AppHandle<R>, conversation: Option<i64>) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let loaded = !resting(&handle);
        if let Some(pending) = handle.try_state::<Pending>() {
            *pending.0.lock().unwrap_or_else(|e| e.into_inner()) = if loaded { None } else { conversation };
        }
        reveal(&handle);
        if let (true, Some(id), Some(window)) = (loaded, conversation, handle.get_webview_window(MAIN)) {
            let _ = window.eval(open_script(id));
        }
    });
}

pub fn paints(finished: bool, url: &Url) -> bool {
    finished && url.scheme() != "about"
}

pub const FIRST_PAINT_WAIT: Duration = Duration::from_secs(4);

pub fn note<R: Runtime>(app: &AppHandle<R>, event: &str) {
    log_line(app, logs::line(event));
}

pub fn log_line<R: Runtime>(app: &AppHandle<R>, line: String) {
    match app.try_state::<Screen>() {
        Some(screen) => screen.log.line(line),
        None => eprintln!("{line}"),
    }
}

pub fn tray_usable(built: bool, visible: bool) -> bool {
    built && visible
}

#[cfg(target_os = "linux")]
pub fn tray_visible() -> bool {
    let Ok(session) = zbus::blocking::Connection::session() else { return false };
    let Ok(bus) = zbus::blocking::fdo::DBusProxy::new(&session) else {
        return false;
    };
    zbus::names::BusName::try_from("org.kde.StatusNotifierWatcher")
        .ok()
        .and_then(|name| bus.name_has_owner(name).ok())
        .unwrap_or(false)
}

#[cfg(not(target_os = "linux"))]
pub fn tray_visible() -> bool {
    true
}

fn busy<R: Runtime>(app: &AppHandle<R>, lang: Lang, port: u16) {
    let addr = std::net::SocketAddr::from(([127, 0, 0, 1], port));
    let handle = app.clone();
    if status::probe(addr) {
        app.dialog()
            .message(lang.already_running(port))
            .title(lang.headline(&Failure::Busy(port)))
            .kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::YesNoCancelCustom(
                lang.open_running().into(),
                lang.retry().into(),
                lang.quit().into(),
            ))
            .show_with_result(move |answer| match busy_choice(&answer, lang) {
                Busy::Open => {
                    let _ = handle.opener().open_url(format!("http://{addr}/"), None::<&str>);
                    handle.exit(0);
                }
                Busy::Retry => retry(&handle),
                Busy::Quit => handle.exit(1),
            });
        return;
    }
    app.dialog()
        .message(lang.failure(&Failure::Busy(port)))
        .title(lang.headline(&Failure::Busy(port)))
        .kind(MessageDialogKind::Error)
        .buttons(MessageDialogButtons::OkCancelCustom(lang.retry().into(), lang.quit().into()))
        .show(move |again| if again { retry(&handle) } else { handle.exit(1) });
}

#[derive(Debug, PartialEq, Eq)]
pub enum Busy {
    Open,
    Retry,
    Quit,
}

pub fn busy_choice(answer: &tauri_plugin_dialog::MessageDialogResult, lang: Lang) -> Busy {
    use tauri_plugin_dialog::MessageDialogResult as Answer;
    match answer {
        Answer::Yes => Busy::Open,
        Answer::No => Busy::Retry,
        Answer::Custom(label) if label == lang.open_running() => Busy::Open,
        Answer::Custom(label) if label == lang.retry() => Busy::Retry,
        _ => Busy::Quit,
    }
}

fn retry<R: Runtime>(app: &AppHandle<R>) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || start(&handle));
}

fn watch_status<R: Runtime>(app: &AppHandle<R>) {
    let app = app.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(STATUS_EVERY);
        let Some(running) = app.try_state::<Running>() else { return };
        let Some(now) = running.status() else { return };
        if let Some(item) = app.try_state::<StatusItem<R>>() {
            item.text(&Lang::current().status(now.open_worlds, now.running_jobs));
        }
    });
}

pub fn relabel<R: Runtime>(app: &AppHandle<R>, lang: Lang) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let has_bar = handle.menu().is_some();
        #[cfg(target_os = "macos")]
        if has_bar {
            if let Ok(bar) = menu::app(&handle, lang) {
                let _ = handle.set_menu(bar);
            }
        }
        if has_bar && !cfg!(target_os = "macos") && !tray_installed(&handle) {
            let _ = fallback_menu(&handle, lang);
        }
        let Some(tray) = handle.tray_by_id(MAIN) else { return };
        let now = status_of(&handle);
        if let Ok((menu, state)) = menu::tray(&handle, lang, &lang.status(now.open_worlds, now.running_jobs)) {
            let _ = tray.set_menu(Some(menu));
            if let Some(item) = handle.try_state::<StatusItem<R>>() {
                item.set(state);
            }
        }
    });
}

pub fn status_of<R: Runtime>(app: &AppHandle<R>) -> Status {
    app.try_state::<Running>().and_then(|r| r.status()).unwrap_or_default()
}

pub fn tray_image(scale: f64) -> tauri::image::Image<'static> {
    if scale >= 1.5 {
        tauri::include_image!("icons/gen/tray/tray@2x.png")
    } else {
        tauri::include_image!("icons/gen/tray/tray.png")
    }
}

pub fn tray_color_image(scale: f64) -> tauri::image::Image<'static> {
    if scale >= 1.5 {
        tauri::include_image!("icons/gen/tray/color@2x.png")
    } else {
        tauri::include_image!("icons/gen/tray/color.png")
    }
}

pub fn tray_icon_for(macos: bool, scale: f64) -> (tauri::image::Image<'static>, bool) {
    if macos {
        (tray_image(scale), true)
    } else {
        (tray_color_image(scale), false)
    }
}

pub fn retray<R: Runtime>(app: &AppHandle<R>, scale: f64) {
    let Some(tray) = app.tray_by_id(MAIN) else { return };
    let (image, templated) = tray_icon_for(cfg!(target_os = "macos"), scale);
    let _ = if templated {
        tray.set_icon_templated(Some(image))
    } else {
        tray.set_icon(Some(image))
    };
}

pub fn launch<R: Runtime>(app: &AppHandle<R>, place: &Place, vault: &dyn Vault) -> Result<WebviewUrl, Failure> {
    let dev = tauri::is_dev();
    let assets = screen::Bundle::new(app.asset_resolver());
    let log = Arc::new(FileLog::new(&place.data));
    let sink: Arc<dyn Sink> = log.clone();
    let music = Arc::new(Pack::shipped(place.data.join(MUSIC_DIR)));
    let media = screen::Media {
        music: Some(Arc::clone(&music)),
        sfx: sfx_dir(app),
    };
    let server = Server::start(place, vault, Arc::clone(&sink), |addr| {
        if dev {
            axum::Router::new()
        } else {
            screen::router(assets, addr, media)
        }
    })?;
    if !dev {
        fetch_music(music, sink);
    }
    let served = server.url().parse::<Url>().map_err(|e| Failure::Listen(e.to_string()))?;
    let url = if dev {
        WebviewUrl::App("index.html".into())
    } else {
        WebviewUrl::External(served.clone())
    };
    let dev_url = app.config().build.dev_url.clone().filter(|_| dev);
    let page = dev_url.clone().unwrap_or_else(|| served.clone());
    let mut own = vec![served.clone()];
    own.extend(dev_url);
    own.extend(APP_PLACES.iter().filter_map(|p| p.parse().ok()));
    app.manage(Running::new(server));
    app.manage(Screen {
        url: url.clone(),
        page,
        server: served,
        own,
        data: place.data.clone(),
        log,
    });
    app.manage(Quitting::default());
    app.manage(Pending::default());
    let watch = Watch::default();
    if let Some(server) = app.state::<Running>().app() {
        watch.start(&server);
    }
    app.manage(watch);
    app.manage(Tray::default());
    app.manage(Downloads::default());
    Ok(url)
}

pub fn connect<R: Runtime>(app: &AppHandle<R>, bridge: Bridge) -> tauri::Result<()> {
    let remote = app.try_state::<Screen>().map(|s| s.server.clone());
    bridge::allow(app, MAIN, remote.as_ref())?;
    app.manage(bridge);
    Ok(())
}

fn own_places<R: Runtime>(app: &AppHandle<R>, url: &WebviewUrl) -> Vec<Url> {
    if let Some(screen) = app.try_state::<Screen>() {
        return screen.own.clone();
    }
    let mut own: Vec<Url> = APP_PLACES.iter().filter_map(|p| p.parse().ok()).collect();
    if let WebviewUrl::External(url) = url {
        own.push(url.clone());
    }
    own
}

fn open_elsewhere<R: Runtime>(app: &AppHandle<R>, url: &Url) {
    if app.opener().open_url(url.as_str(), None::<&str>).is_err() {
        note(app, "link_not_opened");
    }
}

pub fn viewer_label() -> String {
    format!("{VIEWER}-{}", VIEWERS.fetch_add(1, Ordering::SeqCst) + 1)
}

fn guard<'a, R: Runtime, M: Manager<R>>(builder: WebviewWindowBuilder<'a, R, M>, app: &AppHandle<R>, own: Vec<Url>) -> WebviewWindowBuilder<'a, R, M> {
    let lang = Lang::current();
    let (navigating, opening) = (app.clone(), app.clone());
    let own_nav = own.clone();
    builder
        .on_navigation(move |url| match links::route(url, &own_nav) {
            Route::InApp => true,
            Route::Browser => {
                open_elsewhere(&navigating, url);
                false
            }
            Route::Refuse => false,
        })
        .on_new_window(move |url, features| match links::route(&url, &own) {
            Route::InApp => match viewer(&opening, &url, features) {
                Ok(window) => NewWindowResponse::Create { window },
                Err(_) => NewWindowResponse::Deny,
            },
            Route::Browser => {
                open_elsewhere(&opening, &url);
                NewWindowResponse::Deny
            }
            Route::Refuse => NewWindowResponse::Deny,
        })
        .on_download(move |webview, event| download(webview.app_handle(), lang, event))
}

pub fn viewer<R: Runtime>(app: &AppHandle<R>, url: &Url, features: tauri::webview::NewWindowFeatures) -> tauri::Result<WebviewWindow<R>> {
    let own = own_places(app, &WebviewUrl::External(url.clone()));
    let builder = WebviewWindowBuilder::new(app, viewer_label(), WebviewUrl::External(BLANK.parse().expect("blank page")))
        .title(TITLE)
        .inner_size(960.0, 720.0)
        .min_inner_size(480.0, 360.0)
        .background_color(tauri::window::Color(20, 26, 37, 255))
        .window_features(features)
        .on_document_title_changed(|window, title| {
            let _ = window.set_title(if title.trim().is_empty() { TITLE } else { title.as_str() });
        });
    guard(builder, app, own).build()
}

pub fn is_resting<R: Runtime>(window: &WebviewWindow<R>) -> bool {
    window.url().map(|u| u.scheme() == "about").unwrap_or(false)
}

pub fn late_show(visible: bool, resting: bool) -> bool {
    !visible && !resting
}

fn show_later<R: Runtime>(window: WebviewWindow<R>) {
    std::thread::spawn(move || {
        std::thread::sleep(FIRST_PAINT_WAIT);
        if late_show(window.is_visible().unwrap_or(true), is_resting(&window)) {
            let _ = window.show();
            let _ = window.set_focus();
            engram_world_server::startup::mark(engram_world_server::startup::Mark::Shown);
        }
    });
}

pub fn fit(want: (f64, f64), least: (f64, f64), area: Option<(f64, f64)>) -> (f64, f64) {
    let Some((room_w, room_h)) = area.filter(|(w, h)| *w > 0.0 && *h > 0.0) else {
        return want;
    };
    let share = crate::rules::SCREEN_SHARE;
    let side = |want: f64, least: f64, room: f64| want.min((room * share).floor()).max(least.min(room));
    (side(want.0, least.0, room_w), side(want.1, least.1, room_h))
}

fn fit_screen<R: Runtime>(window: &WebviewWindow<R>, least: (f64, f64)) {
    let (Ok(Some(monitor)), Ok(size)) = (window.current_monitor(), window.outer_size()) else {
        return;
    };
    let scale = monitor.scale_factor().max(1.0);
    let room = monitor.work_area().size;
    let now = (size.width as f64 / scale, size.height as f64 / scale);
    let area = (room.width as f64 / scale, room.height as f64 / scale);
    if now.0 <= area.0 && now.1 <= area.1 {
        return;
    }
    let fitted = fit(now, least, Some(area));
    if fitted != now {
        let _ = window.set_size(tauri::LogicalSize::new(fitted.0, fitted.1));
        let _ = window.center();
    }
}

pub fn open_window<R: Runtime>(app: &AppHandle<R>, url: WebviewUrl) -> tauri::Result<WebviewWindow<R>> {
    let mut config = app.config().app.windows.iter().find(|w| w.label == MAIN).cloned().unwrap_or_default();
    config.label = MAIN.into();
    config.title = TITLE.into();
    let least = (config.min_width.unwrap_or(0.0), config.min_height.unwrap_or(0.0));
    let own = own_places(app, &url);
    #[cfg(feature = "probe")]
    let url = crate::probe::url(url);
    config.url = url;
    let builder = guard(WebviewWindowBuilder::from_config(app, &config)?, app, own);
    #[cfg(feature = "probe")]
    let builder = crate::probe::watch(builder);
    let builder = builder.on_page_load(|window, payload| {
        if paints(matches!(payload.event(), tauri::webview::PageLoadEvent::Finished), payload.url()) && !window.is_visible().unwrap_or(false) {
            let _ = window.show();
            let _ = window.set_focus();
            engram_world_server::startup::mark(engram_world_server::startup::Mark::Shown);
        }
    });
    let window = builder.build()?;
    engram_world_server::startup::mark(engram_world_server::startup::Mark::Window);
    fit_screen(&window, least);
    show_later(window.clone());
    #[cfg(feature = "probe")]
    crate::probe::start(window.clone());
    Ok(window)
}

fn download<R: Runtime>(app: &AppHandle<R>, lang: Lang, event: DownloadEvent<'_>) -> bool {
    match event {
        DownloadEvent::Requested { url, destination } => {
            let Some(dir) = app.path().download_dir().ok().or_else(|| destination.parent().map(PathBuf::from)) else {
                return false;
            };
            let target = match app.try_state::<Downloads>() {
                Some(downloads) => downloads.reserve(&url, &dir, destination),
                None => links::destination(&dir, destination, &Default::default()),
            };
            *destination = target;
            true
        }
        DownloadEvent::Finished { url, path, success } => {
            let known = app.try_state::<Downloads>().and_then(|d| d.finish(&url));
            if let Some(path) = path.or(known) {
                confirm(app, lang, path, success);
            }
            true
        }
        _ => true,
    }
}

fn confirm<R: Runtime>(app: &AppHandle<R>, lang: Lang, path: PathBuf, success: bool) {
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    if !success {
        app.dialog()
            .message(lang.not_saved(&name))
            .title(TITLE)
            .kind(MessageDialogKind::Error)
            .buttons(MessageDialogButtons::OkCustom(lang.ok().into()))
            .show(|_| {});
        return;
    }
    let handle = app.clone();
    std::thread::spawn(move || {
        if let Some(bridge) = handle.try_state::<Bridge>() {
            let opener = handle.clone();
            bridge.tell(
                lang.saved_title(),
                &lang.saved_hint(&name, cfg!(target_os = "macos")),
                Some(Box::new(move || {
                    let _ = opener.opener().reveal_item_in_dir(&path);
                })),
            );
        }
    });
}

fn install_tray<R: Runtime>(app: &AppHandle<R>, lang: Lang) -> tauri::Result<()> {
    let now = status_of(app);
    let (menu, state) = menu::tray(app, lang, &lang.status(now.open_worlds, now.running_jobs))?;
    app.manage(StatusItem(std::sync::Mutex::new(state)));
    let mut builder = TrayIconBuilder::with_id(MAIN);
    let scale = app.primary_monitor().ok().flatten().map(|m| m.scale_factor()).unwrap_or(2.0);
    let (image, templated) = tray_icon_for(cfg!(target_os = "macos"), scale);
    builder = if templated { builder.icon_templated(image) } else { builder.icon(image) };
    builder
        .tooltip(TITLE)
        .menu(&menu)
        .show_menu_on_left_click(cfg!(target_os = "macos"))
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                if !cfg!(target_os = "macos") {
                    reveal(tray.app_handle());
                }
            }
        })
        .build(app)?;
    Ok(())
}

pub fn on_menu<R: Runtime>(app: &AppHandle<R>, id: &str) {
    match id {
        OPEN => reveal(app),
        QUIT => request_quit(app),
        ABOUT => about(app, Lang::current()),
        LOGS => show_logs(app),
        UPDATES => crate::updater::check_now(app),
        _ => {}
    }
}

#[cfg(unix)]
pub struct Signals {
    term: tokio::signal::unix::Signal,
    interrupt: tokio::signal::unix::Signal,
    hangup: tokio::signal::unix::Signal,
}

#[cfg(unix)]
impl Signals {
    pub fn listen() -> Option<Signals> {
        use tokio::signal::unix::{signal, SignalKind};
        Some(Signals {
            term: signal(SignalKind::terminate()).ok()?,
            interrupt: signal(SignalKind::interrupt()).ok()?,
            hangup: signal(SignalKind::hangup()).ok()?,
        })
    }

    pub async fn next(&mut self) -> &'static str {
        tokio::select! {
            _ = self.term.recv() => "terminate",
            _ = self.interrupt.recv() => "interrupt",
            _ = self.hangup.recv() => "hangup",
        }
    }
}

#[cfg(unix)]
pub fn watch_signals<R: Runtime>(app: &AppHandle<R>) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let Some(mut signals) = Signals::listen() else {
            note(&app, "signals_not_watched");
            return;
        };
        let name = signals.next().await;
        log_line(&app, logs::line_with("signal_quit", &[("signal", name.into())]));
        quit_now(&app);
    });
}

#[cfg(not(unix))]
pub fn watch_signals<R: Runtime>(_app: &AppHandle<R>) {}

pub fn say<R: Runtime>(app: &AppHandle<R>, title: &str, body: &str, kind: MessageDialogKind, logs: bool) {
    if app.try_state::<tauri_plugin_dialog::Dialog<R>>().is_none() {
        return;
    }
    let lang = Lang::current();
    let dialog = app.dialog().message(body).title(title).kind(kind);
    if !logs {
        dialog.buttons(MessageDialogButtons::OkCustom(lang.ok().into())).show(|_| {});
        return;
    }
    let handle = app.clone();
    dialog
        .buttons(MessageDialogButtons::OkCancelCustom(lang.ok().into(), lang.open_logs().into()))
        .show(move |ok| {
            if !ok {
                show_logs(&handle);
            }
        });
}

pub fn quit_needs_asking(status: Status, quitting: bool) -> bool {
    !quitting && status.busy()
}

fn quitting<R: Runtime>(app: &AppHandle<R>) -> bool {
    app.try_state::<Quitting>().is_some_and(|q| q.0.load(Ordering::SeqCst))
}

pub fn quit_now<R: Runtime>(app: &AppHandle<R>) {
    if let Some(q) = app.try_state::<Quitting>() {
        q.0.store(true, Ordering::SeqCst);
    }
    app.exit(0);
}

pub fn request_quit<R: Runtime>(app: &AppHandle<R>) {
    let now = status_of(app);
    if !quit_needs_asking(now, quitting(app)) || app.try_state::<tauri_plugin_dialog::Dialog<R>>().is_none() {
        return quit_now(app);
    }
    let lang = Lang::current();
    let handle = app.clone();
    app.dialog()
        .message(lang.quit_body(now.running_jobs))
        .title(lang.quit_title())
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(lang.quit_action().into(), lang.cancel().into()))
        .show(move |confirmed| {
            if confirmed {
                quit_now(&handle);
            }
        });
}

fn fetch_music(pack: Arc<Pack>, log: Arc<dyn Sink>) {
    tauri::async_runtime::spawn(async move {
        let seeding = Arc::clone(&pack);
        let seeded = tauri::async_runtime::spawn_blocking(move || seeding.seed(&pack::local_source()))
            .await
            .unwrap_or(0);
        if seeded > 0 {
            log.line(logs::line_with("music_seeded", &[("tracks", seeded.into())]));
        }
        let (Some(base), Some(http)) = (crate::updater::endpoint().as_ref().and_then(pack::base_from), pack::client()) else {
            return;
        };
        pack::keep_fetching(pack, http, base, log).await;
    });
}

pub fn sfx_dir<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    app.path().resource_dir().ok().map(|d| d.join("sfx")).filter(|d| d.is_dir())
}

pub fn licences_dir<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    app.path().resource_dir().ok().map(|d| d.join("licenses")).filter(|d| d.is_dir())
}

fn about<R: Runtime>(app: &AppHandle<R>, lang: Lang) {
    if app.try_state::<tauri_plugin_dialog::Dialog<R>>().is_none() {
        return;
    }
    let version = app.package_info().version.to_string();
    let handle = app.clone();
    app.dialog()
        .message(lang.about_body(&version))
        .title(lang.about())
        .kind(MessageDialogKind::Info)
        .buttons(MessageDialogButtons::OkCancelCustom(lang.licences().into(), lang.ok().into()))
        .show(move |licences| {
            if !licences {
                return;
            }
            if let Some(dir) = licences_dir(&handle) {
                let _ = handle.opener().reveal_item_in_dir(dir.join("NOTICE"));
            } else {
                let _ = handle
                    .opener()
                    .open_url("https://github.com/egedursun/blackshard-engram/blob/main/LICENSE", None::<&str>);
            }
        });
}

fn show_logs<R: Runtime>(app: &AppHandle<R>) {
    if let Some(screen) = app.try_state::<Screen>() {
        let path = screen.log.path().to_path_buf();
        if !path.exists() {
            screen.log.line(logs::line("logs_opened"));
        }
        let _ = app.opener().reveal_item_in_dir(path);
    }
}

pub fn close_note_due(data: &Path) -> bool {
    let marker = data.join(CLOSE_NOTE);
    if marker.exists() {
        return false;
    }
    std::fs::create_dir_all(data).is_ok() && std::fs::write(&marker, b"").is_ok()
}

fn close_note<R: Runtime>(app: &AppHandle<R>) {
    let Some(data) = app.try_state::<Screen>().map(|s| s.data.clone()) else {
        return;
    };
    if !close_note_due(&data) || app.try_state::<tauri_plugin_dialog::Dialog<R>>().is_none() {
        return;
    }
    let lang = Lang::current();
    app.dialog()
        .message(lang.close_body(cfg!(target_os = "macos")))
        .title(lang.close_title())
        .kind(MessageDialogKind::Info)
        .buttons(MessageDialogButtons::OkCustom(lang.ok().into()))
        .show(|_| {});
}

fn fallback_menu<R: Runtime>(app: &AppHandle<R>, lang: Lang) -> tauri::Result<()> {
    let about = MenuItem::with_id(app, ABOUT, lang.about(), true, None::<&str>)?;
    let updates = MenuItem::with_id(app, UPDATES, lang.check_updates(), true, None::<&str>)?;
    let logs = MenuItem::with_id(app, LOGS, lang.open_logs(), true, None::<&str>)?;
    let quit = MenuItem::with_id(app, QUIT, lang.quit(), true, Some("CmdOrCtrl+Q"))?;
    app.set_menu(Menu::with_items(
        app,
        &[&Submenu::with_items(app, TITLE, true, &[&about, &updates, &logs, &quit])?],
    )?)?;
    Ok(())
}

pub fn failure_event(failure: &Failure) -> &'static str {
    match failure {
        Failure::Port(_) => "start_failed_port",
        Failure::Privileged(_) => "start_failed_privileged_port",
        Failure::Busy(_) => "start_failed_busy_port",
        Failure::Listen(_) => "start_failed_listen",
        Failure::Storage(_) => "start_failed_storage",
        Failure::Newer { .. } => "start_failed_newer_database",
        Failure::Keychain(_) => "start_failed_keychain",
        Failure::DiskFull => "start_failed_disk_full",
        Failure::Denied(_) => "start_failed_data_denied",
        Failure::Damaged(_) => "start_failed_data_damaged",
    }
}

pub fn failure_line(failure: &Failure) -> String {
    match failure {
        Failure::Newer { found, known } => logs::line_with(failure_event(failure), &[("found", (*found).into()), ("known", (*known).into())]),
        other => match other.detail() {
            Some(detail) => logs::line_with(failure_event(other), &[("detail", detail.into())]),
            None => logs::line(failure_event(other)),
        },
    }
}

pub fn failure_shows_logs(failure: &Failure) -> bool {
    failure.detail().is_some()
}

fn refuse<R: Runtime>(app: &AppHandle<R>, lang: Lang, failure: &Failure, data: Option<&Path>) {
    let message = lang.failure(failure);
    eprintln!("{message}");
    let data = data
        .map(Path::to_path_buf)
        .or_else(|| app.try_state::<Screen>().map(|s| s.data.clone()))
        .unwrap_or_else(engram_world_server::db::data_dir);
    let log = FileLog::new(&data);
    log.line(failure_line(failure));
    let handle = app.clone();
    let dialog = app.dialog().message(message).title(lang.headline(failure)).kind(MessageDialogKind::Error);
    if !failure_shows_logs(failure) {
        dialog.buttons(MessageDialogButtons::OkCustom(lang.ok().into())).show(move |_| handle.exit(1));
        return;
    }
    let path = log.path().to_path_buf();
    dialog
        .buttons(MessageDialogButtons::OkCancelCustom(lang.quit().into(), lang.open_logs().into()))
        .show(move |quit| {
            if !quit {
                let _ = handle.opener().reveal_item_in_dir(&path);
            }
            handle.exit(1);
        });
}

fn show<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<WebviewWindow<R>> {
    let Some(window) = app.get_webview_window(MAIN) else {
        let url = app
            .try_state::<Screen>()
            .map(|s| s.url.clone())
            .unwrap_or_else(|| WebviewUrl::App("index.html".into()));
        return open_window(app, url);
    };
    if is_resting(&window) {
        if let Some(screen) = app.try_state::<Screen>() {
            let conversation = app.try_state::<Pending>().and_then(|p| p.0.lock().unwrap_or_else(|e| e.into_inner()).take());
            window.navigate(page_for(&screen.page, conversation))?;
            window.unminimize()?;
            show_later(window.clone());
            return Ok(window);
        }
    }
    window.unminimize()?;
    window.show()?;
    window.set_focus()?;
    let _ = window.eval(shown_script(true, true));
    Ok(window)
}

pub fn shown_script(visible: bool, focused: bool) -> String {
    format!("window.dispatchEvent(new CustomEvent('{SHOWN_EVENT}', {{ detail: {{ visible: {visible}, focused: {focused} }} }}))")
}

pub fn tell_shown<R: Runtime>(app: &AppHandle<R>) -> Option<bool> {
    let window = app.get_webview_window(MAIN)?;
    let shown = window.is_visible().unwrap_or(true) && !window.is_minimized().unwrap_or(false);
    let focused = shown && window.is_focused().unwrap_or(false);
    window.eval(shown_script(shown, focused)).ok()?;
    Some(shown)
}

#[cfg(target_os = "macos")]
pub fn watch_unlock<R: Runtime>(app: &AppHandle<R>) {
    use objc2_foundation::{NSDistributedNotificationCenter, NSNotification, NSString};
    let center = NSDistributedNotificationCenter::defaultCenter();
    for name in crate::rules::SCREEN_BACK {
        let app = app.clone();
        let block = block2::RcBlock::new(move |_: std::ptr::NonNull<NSNotification>| {
            let handle = app.clone();
            let _ = app.run_on_main_thread(move || {
                tell_shown(&handle);
                tell_device(&handle, crate::devices::current(), crate::devices::Reason::Unlock);
                recycle_gpu(&handle, crate::stuck::Why::Unlock);
            });
        });
        let token = unsafe { center.addObserverForName_object_queue_usingBlock(Some(&NSString::from_str(name)), None, None, &block) };
        std::mem::forget(token);
    }
}

#[cfg(not(target_os = "macos"))]
pub fn watch_unlock<R: Runtime>(_app: &AppHandle<R>) {}

#[cfg(target_os = "macos")]
pub fn watch_wake<R: Runtime>(app: &AppHandle<R>) {
    use objc2_app_kit::{NSWorkspace, NSWorkspaceDidWakeNotification, NSWorkspaceScreensDidWakeNotification};
    use objc2_foundation::NSNotification;
    let center = NSWorkspace::sharedWorkspace().notificationCenter();
    for name in unsafe { [NSWorkspaceDidWakeNotification, NSWorkspaceScreensDidWakeNotification] } {
        let app = app.clone();
        let block = block2::RcBlock::new(move |_: std::ptr::NonNull<NSNotification>| {
            let handle = app.clone();
            let _ = app.run_on_main_thread(move || {
                tell_shown(&handle);
                tell_device(&handle, crate::devices::current(), crate::devices::Reason::Wake);
                recycle_gpu(&handle, crate::stuck::Why::Wake);
            });
        });
        let token = unsafe { center.addObserverForName_object_queue_usingBlock(Some(name), None, None, &block) };
        std::mem::forget(token);
    }
}

#[cfg(not(target_os = "macos"))]
pub fn watch_wake<R: Runtime>(_app: &AppHandle<R>) {}

pub fn reveal<R: Runtime>(app: &AppHandle<R>) {
    if app.get_webview_window(MAIN).is_none() && app.try_state::<Screen>().is_none() {
        return;
    }
    if let Err(e) = show(app) {
        eprintln!("Engram World could not open its window: {e}");
        note(app, "window_open_failed");
    }
}

pub fn rest<R: Runtime>(app: &AppHandle<R>) {
    for (label, viewer) in app.webview_windows() {
        if label.starts_with(VIEWER) {
            let _ = viewer.close();
        }
    }
    let Some(window) = app.get_webview_window(MAIN) else { return };
    let _ = window.hide();
    if let Ok(blank) = BLANK.parse() {
        let _ = window.navigate(blank);
    }
}

fn tray_installed<R: Runtime>(app: &AppHandle<R>) -> bool {
    app.try_state::<Tray>().is_some_and(|t| t.installed())
}

pub fn on_event<R: Runtime>(app: &AppHandle<R>, event: RunEvent) {
    match event {
        RunEvent::WindowEvent {
            label,
            event: WindowEvent::CloseRequested { api, .. },
            ..
        } if label == MAIN && tray_installed(app) => {
            api.prevent_close();
            rest(app);
            close_note(app);
        }
        RunEvent::WindowEvent {
            label,
            event: WindowEvent::CloseRequested { api, .. },
            ..
        } if label == MAIN && quit_needs_asking(status_of(app), quitting(app)) => {
            api.prevent_close();
            request_quit(app);
        }
        RunEvent::WindowEvent {
            label,
            event: WindowEvent::ScaleFactorChanged { scale_factor, .. },
            ..
        } if label == MAIN => retray(app, scale_factor),
        RunEvent::ExitRequested { code: None, api, .. } if quit_needs_asking(status_of(app), quitting(app)) => {
            api.prevent_exit();
            request_quit(app);
        }
        RunEvent::WindowEvent {
            label,
            event: WindowEvent::Focused(focused),
            ..
        } if label == MAIN => {
            tell_shown(app);
            focus_moved(app, focused, std::time::Instant::now());
        }
        RunEvent::WindowEvent {
            label,
            event: WindowEvent::Resized(_),
            ..
        } if label == MAIN => {
            tell_shown(app);
        }
        RunEvent::Exit => stop(app),
        #[cfg(target_os = "macos")]
        RunEvent::Reopen {
            has_visible_windows: false, ..
        } => reveal(app),
        _ => {}
    }
}

pub fn stop<R: Runtime>(app: &AppHandle<R>) {
    if let Some(running) = app.try_state::<Running>() {
        running.stop();
    }
    unwatch_devices(app);
}

pub fn watch_stuck<R: Runtime>(app: &AppHandle<R>) -> bool {
    if !app.manage(crate::stuck::AudioWatch::default()) {
        return false;
    }
    app.manage(crate::stuck::Recycler::default());
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut every = tokio::time::interval(crate::stuck::STUCK_EVERY);
        loop {
            every.tick().await;
            if !stuck_tick(&app) {
                break;
            }
        }
    });
    true
}

pub fn stuck_tick<R: Runtime>(app: &AppHandle<R>) -> bool {
    if app.try_state::<crate::stuck::AudioWatch>().is_none() {
        return false;
    }
    let Some(window) = app.get_webview_window(MAIN) else { return true };
    if !window.is_visible().unwrap_or(false) || window.is_minimized().unwrap_or(false) {
        return true;
    }
    let handle = app.clone();
    let view = window.clone();
    let _ = window.with_webview(move |webview| {
        let ptr = webview_ptr(&webview);
        let pids = crate::stuck::pids(ptr);
        let Some(watch) = handle.try_state::<crate::stuck::AudioWatch>() else {
            return;
        };
        let now = std::time::Instant::now();
        let audible = watch.audible(now);
        let running = crate::stuck::output_of(pids);
        let verdict = watch.observe(audible, running);
        stuck_act(&handle, &view, ptr, pids[0], verdict);
    });
    true
}

#[cfg(target_os = "macos")]
fn webview_ptr(webview: &tauri::webview::PlatformWebview) -> *mut std::ffi::c_void {
    webview.inner()
}

#[cfg(not(target_os = "macos"))]
fn webview_ptr(_webview: &tauri::webview::PlatformWebview) -> *mut std::ffi::c_void {
    std::ptr::null_mut()
}

pub fn stuck_act<R: Runtime>(
    app: &AppHandle<R>,
    window: &WebviewWindow<R>,
    webview: *mut std::ffi::c_void,
    gpu: i32,
    verdict: crate::stuck::Verdict,
) -> Option<&'static str> {
    use crate::stuck::{Step, Verdict};
    match verdict {
        Verdict::Stuck(step) => {
            log_line(app, logs::line_with("audio_stuck", &[("step", step.word().into()), ("gpu", gpu.into())]));
            if let Some(watch) = app.try_state::<crate::stuck::AudioWatch>() {
                watch.hear(false, std::time::Instant::now());
            }
            match step {
                Step::Resume => {
                    crate::stuck::nudge(webview);
                    let _ = window.eval(crate::devices::device_script(crate::devices::current(), crate::devices::Reason::Shell));
                }
                Step::Reload => {
                    let _ = window.reload();
                }
                Step::Gpu => {
                    recycle_pid(app, gpu, crate::stuck::Why::Stuck);
                }
            }
            Some(step.word())
        }
        Verdict::Recovered(step) => {
            log_line(app, logs::line_with("audio_recovered", &[("step", step.word().into())]));
            Some(step.word())
        }
        Verdict::GaveUp => {
            log_line(app, logs::line_with("audio_recovery_failed", &[]));
            Some("gave_up")
        }
        Verdict::Fine | Verdict::Waiting => None,
    }
}

pub fn recycle_gpu<R: Runtime>(app: &AppHandle<R>, why: crate::stuck::Why) -> bool {
    let Some(recycler) = app.try_state::<crate::stuck::Recycler>() else {
        return false;
    };
    let Some(window) = app.get_webview_window(MAIN) else { return false };
    if is_resting(&window) || !recycler.allow(std::time::Instant::now()) {
        return false;
    }
    let handle = app.clone();
    window
        .with_webview(move |webview| {
            let [gpu, _] = crate::stuck::pids(webview_ptr(&webview));
            recycle_pid(&handle, gpu, why);
        })
        .is_ok()
}

pub fn recycle_pid<R: Runtime>(app: &AppHandle<R>, gpu: i32, why: crate::stuck::Why) -> bool {
    if !crate::stuck::end_gpu(gpu) {
        return false;
    }
    log_line(
        app,
        logs::line_with("audio_gpu_recycled", &[("reason", why.word().into()), ("gpu", gpu.into())]),
    );
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(crate::stuck::RECYCLE_SETTLE);
        let later = handle.clone();
        let _ = handle.run_on_main_thread(move || {
            if let Some(window) = later.get_webview_window(MAIN) {
                let _ = window.eval(crate::devices::device_script(crate::devices::current(), crate::devices::Reason::Shell));
            }
        });
    });
    true
}

pub fn focus_moved<R: Runtime>(app: &AppHandle<R>, focused: bool, now: std::time::Instant) -> bool {
    let Some(recycler) = app.try_state::<crate::stuck::Recycler>() else {
        return false;
    };
    if !focused {
        recycler.left(now);
        return false;
    }
    recycler.returned(now) && recycle_gpu(app, crate::stuck::Why::Return)
}

pub struct DeviceWatch(std::sync::Mutex<Option<crate::devices::Devices>>);

pub fn watch_devices<R: Runtime>(app: &AppHandle<R>) -> bool {
    if app.try_state::<DeviceWatch>().is_some() {
        return false;
    }
    let handle = app.clone();
    let Some(devices) = crate::devices::Devices::watch(move |output| {
        let h = handle.clone();
        let _ = handle.run_on_main_thread(move || {
            tell_device(&h, output, crate::devices::Reason::Device);
        });
    }) else {
        note(app, "audio_devices_not_watched");
        return false;
    };
    app.manage(DeviceWatch(std::sync::Mutex::new(Some(devices))))
}

pub fn unwatch_devices<R: Runtime>(app: &AppHandle<R>) -> bool {
    let Some(watch) = app.try_state::<DeviceWatch>() else { return false };
    let taken = watch.0.lock().unwrap_or_else(|e| e.into_inner()).take();
    taken.is_some()
}

pub fn follow_device<R: Runtime>(app: &AppHandle<R>) -> Option<u32> {
    let watch = app.try_state::<DeviceWatch>()?;
    let mut held = watch.0.lock().unwrap_or_else(|e| e.into_inner());
    held.as_mut().map(|d| d.follow())
}

pub fn tell_device<R: Runtime>(app: &AppHandle<R>, output: crate::devices::Output, reason: crate::devices::Reason) -> bool {
    follow_device(app);
    log_line(
        app,
        logs::line_with(
            "audio_device",
            &[
                ("devices", output.devices.into()),
                ("default", output.default.into()),
                ("reason", reason.word().into()),
            ],
        ),
    );
    app.get_webview_window(MAIN)
        .is_some_and(|w| w.eval(crate::devices::device_script(output, reason)).is_ok())
}
