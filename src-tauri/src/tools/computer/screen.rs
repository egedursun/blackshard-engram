use std::io::Cursor;
use std::time::Duration;

use base64::Engine;
use enigo::{Axis, Button, Coordinate, Direction, Enigo, Key, Keyboard, Mouse};
use image::{imageops::FilterType, DynamicImage, RgbaImage};
use rmcp::model::{CallToolResult, ContentBlock as Content, Tool};
use serde::Serialize;
use serde_json::{json, Value};

use super::{annotations, fail, schema, Ctx, Mode, Settings};
use crate::tools::approval::Scope;

pub const NAME: &str = "computer";
pub const FRAME_EVENT: &str = "computer://frame";
const ACTIONS: [&str; 17] = [
    "screenshot", "zoom", "cursor_position", "mouse_move", "left_click", "right_click", "middle_click", "double_click", "triple_click", "left_click_drag", "left_mouse_down", "left_mouse_up", "type", "key", "hold_key", "scroll", "wait",
];
const MAX_EDGE: f64 = crate::rules::LOCAL.image_edge_px as f64;
const MAX_PIXELS: f64 = crate::rules::LOCAL.screen_max_pixels as f64;
const SETTLE: Duration = Duration::from_millis(crate::rules::LOCAL.screen_settle_ms as u64);
const THUMB_EDGE: u32 = crate::rules::LOCAL.screen_thumb_px as u32;

pub fn tool() -> Tool {
    Tool::new(
        NAME,
        "Sees and uses the person's screen: takes screenshots, moves and clicks the mouse, types and presses keys. Coordinates are pixels in the latest screenshot, measured from its top-left corner. Take a screenshot first, then act; every action except cursor_position returns a fresh screenshot. Prefer shell_run and the file tools when they can do the job; use the screen for apps that have no other way in. Key names follow xdotool, joined with +: ctrl+s, cmd+c, alt+Tab, Return, Escape, BackSpace, Page_Down, Up.",
        schema(json!({ "type": "object", "properties": {
            "action": { "type": "string", "enum": ACTIONS, "description": "What to do." },
            "coordinate": { "type": "array", "items": { "type": "integer" }, "minItems": 2, "maxItems": 2, "description": "[x, y] for mouse actions and scroll; for left_click_drag, where to drop." },
            "start_coordinate": { "type": "array", "items": { "type": "integer" }, "minItems": 2, "maxItems": 2, "description": "[x, y] where left_click_drag starts." },
            "text": { "type": "string", "description": "Text for type; keys for key and hold_key; for clicks and scroll, modifier keys to hold, such as shift or cmd." },
            "duration": { "type": "number", "description": "Seconds for hold_key and wait, up to 100." },
            "scroll_direction": { "type": "string", "enum": ["up", "down", "left", "right"] },
            "scroll_amount": { "type": "integer", "description": "How many steps to scroll. Default 3." },
            "region": { "type": "array", "items": { "type": "integer" }, "minItems": 4, "maxItems": 4, "description": "[x1, y1, x2, y2] of the area to see in full detail, for zoom." }
        }, "required": ["action"] })),
    )
    .with_title(crate::t!("core.computer.tools.computer"))
    .with_annotations(annotations(false, true))
}

#[derive(Default)]
pub struct Screen {
    lock: tokio::sync::Mutex<()>,
}

#[derive(Clone, Copy)]
struct Geometry {
    origin: (i32, i32),
    logical: (u32, u32),
    scale: f64,
}

impl Geometry {
    fn target(&self) -> (u32, u32) {
        ((self.logical.0 as f64 * self.scale).round() as u32, (self.logical.1 as f64 * self.scale).round() as u32)
    }

    fn screen_point(self, point: (i64, i64)) -> (i32, i32) {
        let (w, h) = self.target();
        let x = point.0.clamp(0, w.saturating_sub(1) as i64) as f64 / self.scale;
        let y = point.1.clamp(0, h.saturating_sub(1) as i64) as f64 / self.scale;
        (self.origin.0 + x.round() as i32, self.origin.1 + y.round() as i32)
    }

    fn image_point(self, point: (i32, i32)) -> (i64, i64) {
        (((point.0 - self.origin.0) as f64 * self.scale).round() as i64, ((point.1 - self.origin.1) as f64 * self.scale).round() as i64)
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Frame {
    session_id: String,
    action: String,
    image: String,
}

#[cfg(target_os = "macos")]
mod permission {
    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGPreflightScreenCaptureAccess() -> bool;
        fn CGRequestScreenCaptureAccess() -> bool;
    }
    #[link(name = "ApplicationServices", kind = "framework")]
    extern "C" {
        fn AXIsProcessTrusted() -> bool;
    }

    pub fn screen() -> bool {
        unsafe { CGPreflightScreenCaptureAccess() }
    }

    pub fn request_screen() {
        unsafe {
            CGRequestScreenCaptureAccess();
        }
    }

    pub fn input() -> bool {
        unsafe { AXIsProcessTrusted() }
    }
}

#[cfg(not(target_os = "macos"))]
mod permission {
    pub fn screen() -> bool {
        true
    }
    pub fn request_screen() {}
    pub fn input() -> bool {
        true
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Access {
    pub screen: bool,
    pub input: bool,
    pub macos: bool,
}

pub fn access() -> Access {
    Access { screen: permission::screen(), input: permission::input(), macos: cfg!(target_os = "macos") }
}

pub fn request_access() {
    permission::request_screen();
    let _ = Enigo::new(&enigo::Settings { open_prompt_to_get_permissions: true, ..Default::default() });
}

type Acted = (Option<(i64, i64)>, Option<Shot>);

fn primary() -> Result<(xcap::Monitor, Geometry), String> {
    let monitors = xcap::Monitor::all().map_err(|e| format!("The screen can't be read: {e}"))?;
    let monitor = monitors.iter().find(|m| m.is_primary().unwrap_or(false)).or(monitors.first()).cloned().ok_or("No screen was found.")?;
    let logical = (monitor.width().map_err(|e| e.to_string())?, monitor.height().map_err(|e| e.to_string())?);
    let origin = (monitor.x().map_err(|e| e.to_string())?, monitor.y().map_err(|e| e.to_string())?);
    let (w, h) = (logical.0 as f64, logical.1 as f64);
    let scale = 1f64.min(MAX_EDGE / w.max(h)).min((MAX_PIXELS / (w * h)).sqrt());
    Ok((monitor, Geometry { origin, logical, scale }))
}

fn encode(image: &DynamicImage, quality: u8) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    let mut encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(Cursor::new(&mut bytes), quality);
    encoder.encode_image(&DynamicImage::ImageRgb8(image.to_rgb8())).map_err(|e| e.to_string())?;
    Ok(bytes)
}

struct Shot {
    jpeg: Vec<u8>,
    thumb: Vec<u8>,
    size: (u32, u32),
}

fn capture(region: Option<[i64; 4]>) -> Result<Shot, String> {
    if !permission::screen() {
        permission::request_screen();
        return Err("BlackShard is not allowed to see the screen yet. The person allows it under System Settings → Privacy & Security → Screen Recording; after that, the screen works.".into());
    }
    let (monitor, geometry) = primary()?;
    let raw: RgbaImage = monitor.capture_image().map_err(|e| format!("The screen can't be captured: {e}"))?;
    let full = DynamicImage::ImageRgba8(raw);
    let picture = match region {
        None => {
            let (w, h) = geometry.target();
            full.resize_exact(w, h, FilterType::Triangle)
        }
        Some([x1, y1, x2, y2]) => {
            let per_target = full.width() as f64 / geometry.target().0 as f64;
            let (left, top) = ((x1.min(x2).max(0) as f64 * per_target) as u32, (y1.min(y2).max(0) as f64 * per_target) as u32);
            let (right, bottom) = ((x1.max(x2) as f64 * per_target) as u32, (y1.max(y2) as f64 * per_target) as u32);
            let width = right.min(full.width()).saturating_sub(left).max(1);
            let height = bottom.min(full.height()).saturating_sub(top).max(1);
            let crop = full.crop_imm(left.min(full.width() - 1), top.min(full.height() - 1), width, height);
            let fit = 1f64.min(MAX_EDGE / width.max(height) as f64).min((MAX_PIXELS / (width as f64 * height as f64)).sqrt());
            crop.resize((width as f64 * fit).max(1.0) as u32, (height as f64 * fit).max(1.0) as u32, FilterType::Triangle)
        }
    };
    let thumb = picture.resize(THUMB_EDGE, THUMB_EDGE, FilterType::Triangle);
    Ok(Shot { jpeg: encode(&picture, 80)?, thumb: encode(&thumb, 70)?, size: (picture.width(), picture.height()) })
}

fn point(args: &Value, key: &str) -> Option<(i64, i64)> {
    let list = args.get(key)?.as_array()?;
    Some((list.first()?.as_i64()?, list.get(1)?.as_i64()?))
}

fn key_of(name: &str) -> Result<Key, String> {
    let lower = name.trim().to_ascii_lowercase();
    Ok(match lower.as_str() {
        "ctrl" | "control" => Key::Control,
        "alt" | "option" | "opt" => Key::Alt,
        "shift" => Key::Shift,
        "cmd" | "command" | "super" | "meta" | "win" | "windows" => Key::Meta,
        "return" | "enter" | "kp_enter" => Key::Return,
        "tab" => Key::Tab,
        "escape" | "esc" => Key::Escape,
        "backspace" => Key::Backspace,
        "delete" | "del" => Key::Delete,
        "home" => Key::Home,
        "end" => Key::End,
        "page_up" | "pageup" | "prior" => Key::PageUp,
        "page_down" | "pagedown" | "next" => Key::PageDown,
        "up" => Key::UpArrow,
        "down" => Key::DownArrow,
        "left" => Key::LeftArrow,
        "right" => Key::RightArrow,
        "space" => Key::Space,
        "caps_lock" | "capslock" => Key::CapsLock,
        "f1" => Key::F1,
        "f2" => Key::F2,
        "f3" => Key::F3,
        "f4" => Key::F4,
        "f5" => Key::F5,
        "f6" => Key::F6,
        "f7" => Key::F7,
        "f8" => Key::F8,
        "f9" => Key::F9,
        "f10" => Key::F10,
        "f11" => Key::F11,
        "f12" => Key::F12,
        "minus" => Key::Unicode('-'),
        "plus" => Key::Unicode('+'),
        "equal" => Key::Unicode('='),
        "comma" => Key::Unicode(','),
        "period" => Key::Unicode('.'),
        "slash" => Key::Unicode('/'),
        _ => {
            let mut chars = name.trim().chars();
            match (chars.next(), chars.next()) {
                (Some(c), None) => Key::Unicode(c.to_ascii_lowercase()),
                _ => return Err(format!("Unknown key: {name}. Use xdotool names such as Return, Tab, Escape, BackSpace, Page_Down, Up, ctrl, alt, shift, cmd.")),
            }
        }
    })
}

fn combo(text: &str) -> Result<Vec<Key>, String> {
    text.split('+').filter(|p| !p.trim().is_empty()).map(key_of).collect()
}

fn with_modifiers(enigo: &mut Enigo, modifiers: &[Key], act: impl FnOnce(&mut Enigo) -> Result<(), String>) -> Result<(), String> {
    for key in modifiers {
        enigo.key(*key, Direction::Press).map_err(|e| e.to_string())?;
    }
    let done = act(enigo);
    for key in modifiers.iter().rev() {
        let _ = enigo.key(*key, Direction::Release);
    }
    done
}

fn act(action: &str, args: &Value, geometry: Geometry) -> Result<Option<(i64, i64)>, String> {
    if !permission::input() {
        let _ = Enigo::new(&enigo::Settings { open_prompt_to_get_permissions: true, ..Default::default() });
        return Err("BlackShard is not allowed to control the mouse and keyboard yet. The person allows it under System Settings → Privacy & Security → Accessibility; after that, the mouse and keyboard work.".into());
    }
    let mut enigo = Enigo::new(&enigo::Settings::default()).map_err(|e| format!("The mouse and keyboard can't be used: {e}"))?;
    let modifiers = match action {
        "left_click" | "right_click" | "middle_click" | "double_click" | "triple_click" | "scroll" => args.get("text").and_then(Value::as_str).map(combo).transpose()?.unwrap_or_default(),
        _ => Vec::new(),
    };
    let target = point(args, "coordinate").map(|p| geometry.screen_point(p));
    let goto = |enigo: &mut Enigo| -> Result<(), String> {
        if let Some((x, y)) = target {
            enigo.move_mouse(x, y, Coordinate::Abs).map_err(|e| e.to_string())?;
            std::thread::sleep(Duration::from_millis(crate::rules::LOCAL.screen_step_ms as u64));
        }
        Ok(())
    };
    let click = |enigo: &mut Enigo, button: Button, times: usize| -> Result<(), String> {
        goto(enigo)?;
        with_modifiers(enigo, &modifiers, |enigo| {
            for _ in 0..times {
                enigo.button(button, Direction::Click).map_err(|e| e.to_string())?;
            }
            Ok(())
        })
    };
    match action {
        "cursor_position" => {
            let (x, y) = enigo.location().map_err(|e| e.to_string())?;
            return Ok(Some(geometry.image_point((x, y))));
        }
        "mouse_move" => {
            if target.is_none() {
                return Err("coordinate is required for mouse_move.".into());
            }
            goto(&mut enigo)?;
        }
        "left_click" => click(&mut enigo, Button::Left, 1)?,
        "right_click" => click(&mut enigo, Button::Right, 1)?,
        "middle_click" => click(&mut enigo, Button::Middle, 1)?,
        "double_click" => click(&mut enigo, Button::Left, 2)?,
        "triple_click" => click(&mut enigo, Button::Left, 3)?,
        "left_mouse_down" => {
            goto(&mut enigo)?;
            enigo.button(Button::Left, Direction::Press).map_err(|e| e.to_string())?;
        }
        "left_mouse_up" => {
            goto(&mut enigo)?;
            enigo.button(Button::Left, Direction::Release).map_err(|e| e.to_string())?;
        }
        "left_click_drag" => {
            let (Some(start), Some(end)) = (point(args, "start_coordinate").map(|p| geometry.screen_point(p)), target) else {
                return Err("left_click_drag needs start_coordinate and coordinate.".into());
            };
            enigo.move_mouse(start.0, start.1, Coordinate::Abs).map_err(|e| e.to_string())?;
            enigo.button(Button::Left, Direction::Press).map_err(|e| e.to_string())?;
            let steps = crate::rules::LOCAL.screen_drag_steps as i32;
            for step in 1..=steps {
                let x = start.0 + (end.0 - start.0) * step / steps;
                let y = start.1 + (end.1 - start.1) * step / steps;
                enigo.move_mouse(x, y, Coordinate::Abs).map_err(|e| e.to_string())?;
                std::thread::sleep(Duration::from_millis(crate::rules::LOCAL.screen_frame_ms as u64));
            }
            enigo.button(Button::Left, Direction::Release).map_err(|e| e.to_string())?;
        }
        "type" => {
            let text = args.get("text").and_then(Value::as_str).ok_or("text is required for type.")?;
            enigo.text(text).map_err(|e| e.to_string())?;
        }
        "key" | "hold_key" => {
            let keys = combo(args.get("text").and_then(Value::as_str).ok_or("text is required: the keys to press.")?)?;
            let Some((main, held)) = keys.split_last() else { return Err("text is required: the keys to press.".into()) };
            let hold = if action == "hold_key" { Duration::from_secs_f64(args.get("duration").and_then(Value::as_f64).unwrap_or(1.0).clamp(0.0, 100.0)) } else { Duration::ZERO };
            with_modifiers(&mut enigo, held, |enigo| {
                if hold.is_zero() {
                    enigo.key(*main, Direction::Click).map_err(|e| e.to_string())
                } else {
                    enigo.key(*main, Direction::Press).map_err(|e| e.to_string())?;
                    std::thread::sleep(hold);
                    enigo.key(*main, Direction::Release).map_err(|e| e.to_string())
                }
            })?;
        }
        "scroll" => {
            let amount = args.get("scroll_amount").and_then(Value::as_i64).unwrap_or(3).clamp(1, 100) as i32;
            let (length, axis) = match args.get("scroll_direction").and_then(Value::as_str).unwrap_or("down") {
                "up" => (-amount, Axis::Vertical),
                "left" => (-amount, Axis::Horizontal),
                "right" => (amount, Axis::Horizontal),
                _ => (amount, Axis::Vertical),
            };
            goto(&mut enigo)?;
            with_modifiers(&mut enigo, &modifiers, |enigo| enigo.scroll(length, axis).map_err(|e| e.to_string()))?;
        }
        "wait" => std::thread::sleep(Duration::from_secs_f64(args.get("duration").and_then(Value::as_f64).unwrap_or(1.0).clamp(0.0, 100.0))),
        "screenshot" | "zoom" => {}
        other => return Err(format!("Unknown action: {other}. Use one of: {}.", ACTIONS.join(", "))),
    }
    Ok(None)
}

fn act_safely(app: Option<tauri::AppHandle>, action: &str, args: &Value, geometry: Geometry) -> Result<Option<(i64, i64)>, String> {
    if cfg!(target_os = "macos") && INPUT_ACTIONS.contains(&action) {
        if let Some(app) = app {
            let (tx, rx) = std::sync::mpsc::channel();
            let (action, args) = (action.to_string(), args.clone());
            app.run_on_main_thread(move || {
                let _ = tx.send(act(&action, &args, geometry));
            })
            .map_err(|e| format!("The mouse and keyboard can't be used: {e}"))?;
            return rx.recv().map_err(|_| "The mouse and keyboard stopped responding.".to_string())?;
        }
    }
    act(action, args, geometry)
}

const INPUT_ACTIONS: [&str; 12] = ["left_click", "right_click", "middle_click", "double_click", "triple_click", "left_click_drag", "left_mouse_down", "left_mouse_up", "type", "key", "hold_key", "scroll"];
const SYSTEM_UI: [&str; 8] = ["Window Server", "Dock", "Control Center", "SystemUIServer", "Notification Center", "Spotlight", "WindowManager", "BlackShard"];

fn target_app(action: &str, args: &Value) -> Option<String> {
    let windows = xcap::Window::all().ok()?;
    let usable = |w: &&xcap::Window| {
        let name = w.app_name().unwrap_or_default();
        !name.trim().is_empty() && !SYSTEM_UI.contains(&name.as_str()) && !w.is_minimized().unwrap_or(false) && w.width().unwrap_or(0) > 40 && w.height().unwrap_or(0) > 40
    };
    let at = match action {
        "type" | "key" | "hold_key" => None,
        _ => match point(args, "coordinate") {
            Some(p) => primary().ok().map(|(_, g)| g.screen_point(p)),
            None => Enigo::new(&enigo::Settings::default()).ok().and_then(|e| e.location().ok()),
        },
    };
    let found = match at {
        Some((x, y)) => windows.iter().filter(usable).find(|w| {
            let (wx, wy, ww, wh) = (w.x().unwrap_or(0), w.y().unwrap_or(0), w.width().unwrap_or(0) as i32, w.height().unwrap_or(0) as i32);
            x >= wx && x < wx + ww && y >= wy && y < wy + wh
        }),
        None => windows.iter().filter(usable).find(|w| w.is_focused().unwrap_or(false)),
    };
    found.or_else(|| windows.iter().find(usable)).and_then(|w| w.app_name().ok())
}

pub async fn call<R: tauri::Runtime>(ctx: &Ctx<'_, R>, settings: &Settings, args: &Value) -> CallToolResult {
    let action = args.get("action").and_then(Value::as_str).unwrap_or("").to_string();
    if !ACTIONS.contains(&action.as_str()) {
        return fail(format!("action is one of: {}.", ACTIONS.join(", ")));
    }
    if settings.mode != Mode::Full {
        if let Err(e) = ctx.permit(Scope::Screen, NAME, &action, None).await {
            return fail(e);
        }
    }
    let _turn = ctx.machine.screen.lock.lock().await;
    if INPUT_ACTIONS.contains(&action.as_str()) {
        let (probe_action, probe_args) = (action.clone(), args.clone());
        let app_name = tokio::task::spawn_blocking(move || target_app(&probe_action, &probe_args)).await.ok().flatten();
        if let Some(app_name) = app_name {
            let apps = super::rules::apps(ctx.data).unwrap_or_default();
            if super::rules::blocked(&apps, &app_name) {
                return fail(format!("{app_name} is on the person's blocked list for screen control, so the screen tool doesn't act on it. The person unblocks apps in the settings."));
            }
            if settings.mode != Mode::Full {
                if let Err(e) = ctx.permit(Scope::App, NAME, &app_name, None).await {
                    return fail(e);
                }
            }
        }
    }
    let region = match action.as_str() {
        "zoom" => match args.get("region").and_then(Value::as_array).map(|r| r.iter().filter_map(Value::as_i64).collect::<Vec<_>>()) {
            Some(r) if r.len() == 4 => Some([r[0], r[1], r[2], r[3]]),
            _ => return fail("region [x1, y1, x2, y2] is required for zoom."),
        },
        _ => None,
    };
    let args_owned = args.clone();
    let action_owned = action.clone();
    let app = ctx.app.and_then(crate::alerts::wry).cloned();
    let outcome = tokio::task::spawn_blocking(move || -> Result<Acted, String> {
        let (_, geometry) = primary()?;
        let position = act_safely(app, &action_owned, &args_owned, geometry)?;
        if action_owned == "cursor_position" {
            return Ok((position, None));
        }
        if !matches!(action_owned.as_str(), "screenshot" | "zoom" | "wait") {
            std::thread::sleep(SETTLE);
        }
        Ok((None, Some(capture(region)?)))
    })
    .await;
    let (position, shot) = match outcome {
        Ok(Ok(v)) => v,
        Ok(Err(e)) => return fail(e),
        Err(e) => return fail(e.to_string()),
    };
    if let Some((x, y)) = position {
        return super::ok(json!({ "x": x, "y": y }));
    }
    let Some(shot) = shot else { return fail("Nothing was captured.") };
    let b64 = base64::engine::general_purpose::STANDARD;
    if let (Some(app), Some(session)) = (ctx.app, ctx.session()) {
        crate::alerts::emit_shown(app, &ctx.data.profile_id, FRAME_EVENT, Frame { session_id: session.to_string(), action: action.clone(), image: format!("data:image/jpeg;base64,{}", b64.encode(&shot.thumb)) });
    }
    let meta = json!({ "action": action, "screenshot": { "width": shot.size.0, "height": shot.size.1 }, "note": (action == "zoom").then_some("This is the zoomed area; coordinates still refer to the full screenshot.") });
    CallToolResult::success(vec![Content::text(meta.to_string()), Content::image(b64.encode(&shot.jpeg), "image/jpeg")])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn screenshot_coordinates_map_back_to_the_screen_and_keys_parse() {
        let g = Geometry { origin: (0, 0), logical: (1512, 982), scale: 1f64.min(MAX_EDGE / 1512.0).min((MAX_PIXELS / (1512.0 * 982.0)).sqrt()) };
        let (w, h) = g.target();
        assert!((w as f64) * (h as f64) <= MAX_PIXELS + 2000.0 && w <= MAX_EDGE as u32);
        let back = g.screen_point(g.image_point((700, 400)));
        assert!((back.0 - 700).abs() <= 2 && (back.1 - 400).abs() <= 2);
        assert_eq!(combo("cmd+shift+s").unwrap(), vec![Key::Meta, Key::Shift, Key::Unicode('s')]);
        assert_eq!(combo("Page_Down").unwrap(), vec![Key::PageDown]);
        assert!(combo("hiper").is_err());
    }
}
