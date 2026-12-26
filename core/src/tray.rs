//! The icon next to the clock, which stays when the window is closed.

use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{
    AppHandle,
    menu::{MenuBuilder, MenuItemBuilder},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

const ID: &str = "tray";
static ON: AtomicBool = AtomicBool::new(false);

/// Whether the app goes on without its window.
pub fn is_on() -> bool {
    ON.load(Ordering::SeqCst)
}

pub fn show(app: &AppHandle, on: bool) {
    let handle = app.clone();
    // Without an icon there would be no way back, so then closing the window ends the app.
    let _ = app.run_on_main_thread(move || {
        let done = match handle.tray_by_id(ID) {
            Some(icon) => icon.set_visible(on),
            None if on => build(&handle),
            None => Ok(()),
        };
        ON.store(on && done.is_ok(), Ordering::SeqCst);
    });
}

fn build(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItemBuilder::with_id("open", format!("Open {}", crate::NAME)).build(app)?;
    let quit = MenuItemBuilder::with_id("quit", "Quit").build(app)?;
    let menu = MenuBuilder::new(app).items(&[&open, &quit]).build()?;
    let mut icon = TrayIconBuilder::with_id(ID)
        .tooltip(crate::NAME)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => crate::show(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|icon, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                crate::show(icon.app_handle());
            }
        });
    if let Some(image) = app.default_window_icon() {
        icon = icon.icon(image.clone());
    }
    icon.build(app)?;
    crate::windows::watch_hidden_windows();
    Ok(())
}
