//! The logo leaves before the window does (app/src/components/Opening.svelte).

use crate::windows;
use std::{
    sync::atomic::{AtomicBool, Ordering},
    thread,
    time::Duration,
};
use tauri::{AppHandle, Manager};

/// As long as the page needs. The window never waits for an answer, so a page that hangs cannot keep it open.
const LENGTH: Duration = Duration::from_millis(520);
static GOING: AtomicBool = AtomicBool::new(false);

/// Shows it, and does the rest afterwards. False when the window should close at once: nobody sees it, Windows shows no movement,
/// or somebody pressed X twice.
pub fn play(app: &AppHandle, rest: impl FnOnce(&AppHandle) + Send + 'static) -> bool {
    let Some(window) = app.get_webview_window("main") else { return false };
    if !windows::shows_movement() || window.is_minimized().unwrap_or(true) || !window.is_visible().unwrap_or(false) {
        return false;
    }
    if GOING.swap(true, Ordering::SeqCst) {
        return false;
    }
    if window.eval("dispatchEvent(new Event('lomodo-closing'))").is_err() {
        GOING.store(false, Ordering::SeqCst);
        return false;
    }
    let app = app.clone();
    thread::spawn(move || {
        thread::sleep(LENGTH);
        GOING.store(false, Ordering::SeqCst);
        rest(&app);
    });
    true
}
