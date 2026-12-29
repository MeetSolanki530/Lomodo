//! The small window of a call. It stays over other programs while the app itself is not in front.

use crate::{Home, windows};
use std::{
    sync::{
        Mutex,
        atomic::{AtomicBool, Ordering},
    },
    thread,
    time::Duration,
};
use tauri::{AppHandle, LogicalSize, Manager, PhysicalPosition, WebviewUrl, WebviewWindowBuilder};

pub const LABEL: &str = "call";
const SIZE: LogicalSize<f64> = LogicalSize::new(372.0, 262.0);
/// Between the window and the edges of the screen, in pixels of the page.
const GAP: f64 = 18.0;
static GOING: AtomicBool = AtomicBool::new(false);

/// What the page says: a call begins or ends, or somebody wants to come back to it.
pub fn tell(app: &AppHandle, what: &str) {
    match what {
        "on" => {
            GOING.store(true, Ordering::SeqCst);
            follow(app);
        }
        "show" => crate::show(app),
        _ => {
            GOING.store(false, Ordering::SeqCst);
            follow(app);
        }
    }
}

/// Opens or closes the small window, depending on what is in front now.
pub fn follow(app: &AppHandle) {
    static ONE: Mutex<()> = Mutex::new(());
    let app = app.clone();
    // A window made inside an event would block this app for good, so it is made next to it.
    thread::spawn(move || {
        // Windows takes a moment to put the next program in front.
        thread::sleep(Duration::from_millis(250));
        let _one = ONE.lock();
        let wanted = GOING.load(Ordering::SeqCst) && app.get_webview_window("main").is_some() && !windows::is_ours_in_front();
        match (app.get_webview_window(LABEL), wanted) {
            (None, true) => drop(open(&app)),
            // It is in front itself when one of its buttons was just pressed.
            (Some(small), false) if !(GOING.load(Ordering::SeqCst) && small.is_focused().unwrap_or(false)) => drop(small.destroy()),
            _ => {}
        }
    });
}

fn open(app: &AppHandle) -> tauri::Result<()> {
    let Some(home) = app.try_state::<Home>() else { return Ok(()) };
    let mut page = home.0.clone();
    page.set_path("/call-window");
    let small = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::External(page))
        .title(format!("{} call", crate::NAME))
        .inner_size(SIZE.width, SIZE.height)
        .resizable(false)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        // The person goes on writing in the other program.
        .focused(false)
        .visible(false)
        // The same as the app, so that both pages can talk with each other.
        .data_directory(crate::service::home().join("window"))
        .build()?;
    if let Some(screen) = app.get_webview_window("main").and_then(|w| w.current_monitor().ok().flatten()).or(small.primary_monitor()?) {
        let area = screen.work_area();
        let scale = screen.scale_factor();
        let pixels = |length: f64| (length * scale) as i32;
        small.set_position(PhysicalPosition::new(
            area.position.x + area.size.width as i32 - pixels(SIZE.width + GAP),
            area.position.y + area.size.height as i32 - pixels(SIZE.height + GAP),
        ))?;
    }
    small.show()
}
