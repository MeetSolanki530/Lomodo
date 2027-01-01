#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
//! The window of the app. Everything else is done by the service it starts.

mod call;
mod farewell;
mod folder;
mod job;
mod look;
mod notice;
mod print;
mod service;
mod sign;
mod startup;
mod tray;
mod update;
mod windows;

use service::Service;
use std::{
    sync::Mutex,
    thread,
    time::{Duration, Instant},
};
use tauri::{
    AppHandle, Manager, RunEvent, Url, WebviewUrl, WebviewWindowBuilder, WindowEvent,
    webview::{NewWindowResponse, PageLoadEvent, PermissionKind, PermissionResponse},
};

const NAME: &str = "Lomodo";
const PATIENCE: Duration = Duration::from_secs(10);
const WEBVIEW2_PAGE: &str = "https://developer.microsoft.com/microsoft-edge/webview2/";

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if let [mode, file] = args.as_slice()
        && mode == "--setup"
    {
        std::process::exit(service::set_up(file.as_ref()));
    }
    let app = tauri::Builder::default()
        // A second start shows the window that is already open.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)))
        .setup(|app| {
            let handle = app.handle().clone();
            windows::on_quit_request(move || handle.exit(0));
            if let Err(reason) = open(app.handle()) {
                windows::tell(NAME, &format!("{NAME} could not start.\n\n{reason}"));
                std::process::exit(1);
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("the window could not open");
    app.run(|app, event| match event {
        // No code means that the last window was closed. "Quit" gives one.
        RunEvent::ExitRequested { code: None, api, .. } if tray::is_on() => api.prevent_exit(),
        RunEvent::WindowEvent { label, event: WindowEvent::CloseRequested { api, .. }, .. } if label == "main" => {
            if farewell::play(app, |app| drop(app.get_webview_window("main").map(|w| w.destroy()))) {
                api.prevent_close();
            }
        }
        RunEvent::WindowEvent { event: WindowEvent::Focused(_), .. } => call::follow(app),
        // Without its page the call is over, and the small window must not keep the app alive.
        RunEvent::WindowEvent { label, event: WindowEvent::Destroyed, .. } if label == "main" => call::tell(app, "off"),
        RunEvent::Exit => {
            if let Some(service) = app.state::<Mutex<Option<Service>>>().lock().unwrap().take() {
                service.stop();
            }
            update::run();
        }
        _ => {}
    });
}

/// Brings the window to the front, or makes it again after it was closed.
pub fn show(app: &AppHandle) {
    static BUSY: Mutex<()> = Mutex::new(());
    let app = app.clone();
    // A window made inside an event would block this app for good, so it is made next to it.
    thread::spawn(move || {
        // A second click while the window opens does nothing.
        let Ok(_busy) = BUSY.try_lock() else { return };
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.unminimize();
            let _ = window.set_focus();
        } else if let Some(Home(home)) = app.try_state::<Home>().as_deref() {
            open_window(&app, home);
        }
    });
}

/// The address of the service.
struct Home(Url);

fn open(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    if tauri::webview_version().is_err() {
        if windows::ask(
            NAME,
            "This app needs Microsoft Edge WebView2, a free part of Windows that is missing here.\n\nOpen its download page?",
            false,
        ) {
            windows::open_link(&WEBVIEW2_PAGE.parse()?);
        }
        std::process::exit(1);
    }
    let (service, address) = Service::start(app.clone())?;
    app.manage(Mutex::new(Some(service)));
    let home: Url = address.parse()?;
    app.manage(Home(home.clone()));
    // Started with Windows: the icon next to the clock is enough.
    if std::env::args().any(|a| a == startup::QUIET) {
        tray::show(app, true);
    } else if !open_window(app, &home) {
        std::process::exit(1);
    }
    Ok(())
}

/// False when the person gave up.
fn open_window(app: &AppHandle, home: &Url) -> bool {
    // Right after a close or crash, Windows may still be ending the old window. That takes a moment.
    let mut began = Instant::now();
    while let Err(reason) = build(app, home) {
        if began.elapsed() < PATIENCE {
            thread::sleep(Duration::from_millis(250));
            continue;
        }
        log(&reason);
        if !windows::ask(
            NAME,
            "The window could not open, because Windows is still closing the last one or another program is holding it.\n\nTry again?",
            true,
        ) {
            return false;
        }
        began = Instant::now();
    }
    true
}

/// Technical details are for us, not for the person in front of the screen.
fn log(reason: &tauri::Error) {
    let _ = std::fs::write(service::home().join("logs").join("window.log"), format!("{reason}\r\n"));
}

fn build(app: &AppHandle, home: &Url) -> tauri::Result<()> {
    let own = home.clone();
    WebviewWindowBuilder::new(app, "main", WebviewUrl::External(home.clone()))
        .title(NAME)
        .inner_size(1180.0, 760.0)
        .min_inner_size(680.0, 480.0)
        // Fills the screen but leaves the taskbar. The size above is used after "restore".
        .maximized(true)
        // Shown once the page is there, so a dark theme does not begin with a white flash.
        .visible(false)
        .on_page_load(|window, page| {
            if page.event() == PageLoadEvent::Finished {
                let _ = window.show();
                let _ = window.set_focus();
            }
        })
        .data_directory(service::home().join("window"))
        // Only our own page is ever shown here, and it asks when a call or a recording is started. Windows has its own switch
        // for the microphone. Without this, one wrong click would block it for good, with no way back in this window.
        .on_permission_request(|_, kind| match kind {
            PermissionKind::Microphone => PermissionResponse::Allow,
            // For "Paste" in the menu of the right mouse button.
            PermissionKind::ClipboardRead => PermissionResponse::Allow,
            _ => PermissionResponse::Default,
        })
        // Links in answers open in the normal browser, never in this window.
        .on_navigation(move |url| {
            let inside = is_own(&own, url);
            if !inside {
                windows::open_link(url);
            }
            inside
        })
        .on_new_window(|url, _| {
            windows::open_link(&url);
            NewWindowResponse::Deny
        })
        .build()?;
    look::apply(app);
    Ok(())
}

fn is_own(own: &Url, url: &Url) -> bool {
    url.as_str() == "about:blank" || (url.scheme() == own.scheme() && url.host_str() == own.host_str() && url.port() == own.port())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_other_sites_out_of_the_window() {
        let own: Url = "http://127.0.0.1:41734".parse().unwrap();
        let check = |url: &str| is_own(&own, &url.parse().unwrap());
        assert!(check("http://127.0.0.1:41734/models"));
        assert!(!check("http://127.0.0.1:8080/"));
        assert!(!check("https://127.0.0.1:41734/"));
        assert!(!check("http://127.0.0.1.evil.test:41734/"));
        assert!(!check("file:///C:/Windows/win.ini"));
    }
}
