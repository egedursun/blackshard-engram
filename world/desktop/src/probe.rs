use std::time::Duration;

use engram_world_server::vault::Vault;
use tauri::{Manager, Runtime, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

const QUERY_ENV: &str = "ENGRAM_WORLD_PROBE";
const WAIT_ENV: &str = "ENGRAM_WORLD_PROBE_SECONDS";
const MARK: &str = "probe ";

struct Throwaway(Vec<u8>);

impl Vault for Throwaway {
    fn master(&self) -> Result<Vec<u8>, String> {
        Ok(self.0.clone())
    }
}

pub fn vault() -> Box<dyn Vault> {
    Box::new(Throwaway(vec![7; 32]))
}

pub fn url(url: WebviewUrl) -> WebviewUrl {
    let Ok(query) = std::env::var(QUERY_ENV) else { return url };
    match url {
        WebviewUrl::External(mut u) => {
            u.set_query(Some(&query));
            WebviewUrl::External(u)
        }
        WebviewUrl::App(path) => WebviewUrl::App(format!("{}?{query}", path.display()).into()),
        other => other,
    }
}

pub fn watch<'a, R: Runtime, M: Manager<R>>(builder: WebviewWindowBuilder<'a, R, M>) -> WebviewWindowBuilder<'a, R, M> {
    builder
        .initialization_script("window.__probe = { errors: [] }; addEventListener('error', (e) => window.__probe.errors.push(String(e.message))); addEventListener('securitypolicyviolation', (e) => window.__probe.errors.push('csp ' + e.violatedDirective + ' ' + e.blockedURI));")
        .on_document_title_changed(|window, title| {
            if let Some(found) = title.strip_prefix(MARK) {
                println!("{found}");
                window.app_handle().exit(0);
            }
        })
}

pub fn start<R: Runtime>(window: WebviewWindow<R>) {
    if std::env::var_os(QUERY_ENV).is_none() {
        return;
    }
    let wait = std::env::var(WAIT_ENV).ok().and_then(|s| s.parse().ok()).unwrap_or(12u64);
    #[cfg(target_os = "macos")]
    let _ = window.with_webview(|view| unsafe {
        let view = view.inner().cast::<objc2::runtime::AnyObject>();
        if let Some(view) = view.as_ref() {
            let _: () = objc2::msg_send![view, _setWindowOcclusionDetectionEnabled: false];
        }
    });
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(wait));
        let _ = window.eval(format!(
            "document.title = '{MARK}' + JSON.stringify({{ world: window.__world, visibility: document.visibilityState, focus: document.hasFocus(), errors: window.__probe && window.__probe.errors, size: [innerWidth, innerHeight, devicePixelRatio], agent: navigator.userAgent, gpu: (() => {{ const g = document.createElement('canvas').getContext('webgl2'); const i = g && g.getExtension('WEBGL_debug_renderer_info'); return g ? g.getParameter(i ? i.UNMASKED_RENDERER_WEBGL : g.RENDERER) : null; }})() }})"
        ));
    });
}
