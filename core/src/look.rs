//! The icon of the window, the taskbar and the tray, in the colour that the person chose.
//! The shortcuts show their icon while the app is closed. They are changed in core/cli/src/links.rs.

use crate::sign;
use std::sync::Mutex;
use tauri::{AppHandle, Manager, image::Image};

const SIZE: u32 = 64;
static COLOUR: Mutex<Option<[u8; 3]>> = Mutex::new(None);

/// Takes "#rrggbb".
pub fn choose(app: &AppHandle, colour: &str) {
    let Some(colour) = sign::read(colour) else { return };
    *COLOUR.lock().unwrap() = Some(colour);
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || apply(&handle));
}

/// Paints what is there now. Called again for a new window or tray icon.
pub fn apply(app: &AppHandle) {
    let Some(colour) = *COLOUR.lock().unwrap() else { return };
    let icon = Image::new_owned(sign::draw(colour, SIZE), SIZE, SIZE);
    for window in app.webview_windows().values() {
        let _ = window.set_icon(icon.clone());
    }
    // The small window of a call is not in the taskbar.
    if let Some(Ok(handle)) = app.get_webview_window("main").map(|w| w.hwnd()) {
        crate::windows::set_taskbar_icon(handle.0.cast(), &sign::draw(colour, SIZE), SIZE);
    }
    if let Some(tray) = app.tray_by_id(crate::tray::ID) {
        let _ = tray.set_icon(Some(icon));
    }
}
