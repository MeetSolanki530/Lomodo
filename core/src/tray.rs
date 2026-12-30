//! The icon next to the clock. It is there while the app runs, and stays without the window if the person wants that.
//! The service says what its menu shows, and learns what was clicked (app/bridge/tray.ts).

use serde_json::Value;
use std::sync::{
    Mutex,
    atomic::{AtomicBool, Ordering},
};
use tauri::{
    AppHandle, Wry,
    menu::{CheckMenuItemBuilder, IsMenuItem, Menu, MenuItemBuilder, PredefinedMenuItem, Submenu},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

pub const ID: &str = "tray";
static ON: AtomicBool = AtomicBool::new(false);
/// What the service said last. The icon may come later than its menu.
static SAID: Mutex<Option<Value>> = Mutex::new(None);

/// Whether the app goes on without its window.
pub fn is_on() -> bool {
    ON.load(Ordering::SeqCst)
}

/// 'stays' is what closing the window does: leave the app running, or end it.
pub fn show(app: &AppHandle, stays: bool) {
    let handle = app.clone();
    // Without an icon there would be no way back, so then closing the window ends the app.
    let _ = app.run_on_main_thread(move || {
        let done = match handle.tray_by_id(ID) {
            Some(_) => Ok(()),
            None => build(&handle),
        };
        ON.store(stays && done.is_ok(), Ordering::SeqCst);
    });
}

/// The menu changed: a model was loaded, or the server was paused.
pub fn say(app: &AppHandle, menu: &str) {
    let Ok(menu) = serde_json::from_str::<Value>(menu) else { return };
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(icon) = handle.tray_by_id(ID)
            && let Ok(drawn) = draw(&handle, &menu)
        {
            let _ = icon.set_menu(Some(drawn));
            let _ = icon.set_tooltip(menu["tip"].as_str());
        }
        *SAID.lock().unwrap() = Some(menu);
    });
}

/// Before the service has said anything, or when another one runs already.
fn usual() -> Value {
    serde_json::json!({ "items": [{ "id": "open", "text": format!("Open {}", crate::NAME) }, { "id": "quit", "text": "Quit" }] })
}

fn draw(app: &AppHandle, menu: &Value) -> tauri::Result<Menu<Wry>> {
    let made = lines(app, &menu["items"])?;
    Menu::with_items(app, &made.iter().map(AsRef::as_ref).collect::<Vec<_>>())
}

fn lines(app: &AppHandle, items: &Value) -> tauri::Result<Vec<Box<dyn IsMenuItem<Wry>>>> {
    let none = Vec::new();
    items.as_array().unwrap_or(&none).iter().map(|item| line(app, item)).collect()
}

fn line(app: &AppHandle, item: &Value) -> tauri::Result<Box<dyn IsMenuItem<Wry>>> {
    if item.is_null() {
        return Ok(Box::new(PredefinedMenuItem::separator(app)?));
    }
    let text = readable(item["text"].as_str().unwrap_or_default());
    let usable = !item["off"].as_bool().unwrap_or(false);
    if item["items"].is_array() {
        let made = lines(app, &item["items"])?;
        return Ok(Box::new(Submenu::with_items(app, text, usable, &made.iter().map(AsRef::as_ref).collect::<Vec<_>>())?));
    }
    let id = item["id"].as_str().unwrap_or_default();
    Ok(match item["on"].as_bool() {
        Some(on) => Box::new(CheckMenuItemBuilder::with_id(id, text).checked(on).enabled(usable).build(app)?),
        None => Box::new(MenuItemBuilder::with_id(id, text).enabled(usable).build(app)?),
    })
}

/// Windows takes a single & for the mark of a key.
fn readable(text: &str) -> String {
    text.replace('&', "&&")
}

fn chosen(app: &AppHandle, id: &str) {
    match id {
        "" => {}
        "open" => crate::show(app),
        "quit" => {
            if !crate::farewell::play(app, |app| app.exit(0)) {
                app.exit(0);
            }
        }
        _ => {
            // The service opens the page in the window, also in one that is only being made.
            crate::service::tell(app, &format!("tray {id}"));
            if id.starts_with("show ") {
                crate::show(app);
            }
        }
    }
}

fn build(app: &AppHandle) -> tauri::Result<()> {
    let said = SAID.lock().unwrap().clone().unwrap_or_else(usual);
    let mut icon = TrayIconBuilder::with_id(ID)
        .tooltip(said["tip"].as_str().unwrap_or(crate::NAME))
        .menu(&draw(app, &said)?)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| chosen(app, event.id().as_ref()))
        .on_tray_icon_event(|icon, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                crate::show(icon.app_handle());
            }
        });
    if let Some(image) = app.default_window_icon() {
        icon = icon.icon(image.clone());
    }
    icon.build(app)?;
    crate::look::apply(app);
    crate::windows::watch_hidden_windows();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_the_and_sign_of_a_name() {
        assert_eq!(readable("Salt & Pepper 2B"), "Salt && Pepper 2B");
    }

    #[test]
    fn can_always_be_opened_and_quit() {
        let ids: Vec<_> = usual()["items"].as_array().unwrap().iter().map(|i| i["id"].as_str().unwrap().to_owned()).collect();
        assert_eq!(ids, ["open", "quit"]);
    }
}
