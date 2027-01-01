//! Makes a PDF from a page of the service. A window that nobody sees draws it, so that the letters of every language are right.

use crate::{Home, service};
use std::{
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    thread,
    time::Duration,
};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, webview::NewWindowResponse, webview::PageLoadEvent};
use webview2_com::{
    Microsoft::Web::WebView2::Win32::{ICoreWebView2_7, ICoreWebView2Environment6},
    PrintToPdfCompletedHandler,
};
use windows::core::{HSTRING, Interface, Result};

/// Only pages that the service locked up are opened here.
const PAGES: &str = "/app/preview/";
/// A4 in inches.
const PAPER: (f64, f64) = (8.27, 11.69);
/// The scripts of a page may still draw something after it is loaded.
const SETTLE: Duration = Duration::from_millis(600);
/// The service stops waiting a little later.
const PATIENCE: Duration = Duration::from_secs(45);

#[derive(Debug, PartialEq)]
struct Job {
    id: u64,
    page: String,
    file: String,
}

fn read(line: &str) -> Option<Job> {
    let job: serde_json::Value = serde_json::from_str(line).ok()?;
    let text = |name: &str| job.get(name)?.as_str().map(str::to_owned);
    let (page, file) = (text("page")?, text("file")?);
    let (known, name) = (page.strip_prefix(PAGES)?, file.to_ascii_lowercase());
    let plain = !known.is_empty() && known.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    (plain && name.ends_with(".pdf")).then_some(Job { id: job.get("id")?.as_u64()?, page, file })
}

/// What the service asks for: `{"id":1,"page":"/app/preview/…","file":"….pdf"}`.
pub fn make(app: &AppHandle, line: &str) {
    let Some(job) = read(line) else { return };
    let app = app.clone();
    // A window made inside an event would block this app for good, so it is made next to it.
    thread::spawn(move || {
        let id = job.id;
        if let Err(reason) = open(&app, job) {
            service::tell(&app, &format!("printed {id} {}", one_line(&reason.to_string())));
        }
    });
}

fn open(app: &AppHandle, job: Job) -> tauri::Result<()> {
    let Some(home) = app.try_state::<Home>() else { return Ok(()) };
    let mut page = home.0.clone();
    page.set_path(&job.page);
    page.set_query(None);
    let own = page.clone();
    let begun = AtomicBool::new(false);
    let answered = Arc::new(AtomicBool::new(false));
    let (label, late) = (format!("print-{}", job.id), (app.clone(), answered.clone(), job.id));
    WebviewWindowBuilder::new(app, &label, WebviewUrl::External(page))
        .title(crate::NAME)
        .inner_size(900.0, 1200.0)
        .visible(false)
        .focused(false)
        .skip_taskbar(true)
        // The same as the app: the service knows its window by what is kept there.
        .data_directory(service::home().join("window"))
        .on_navigation(move |url| *url == own)
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .on_page_load(move |window, load| {
            if load.event() != PageLoadEvent::Finished || begun.swap(true, Ordering::SeqCst) {
                return;
            }
            let (file, id, answered) = (job.file.clone(), job.id, answered.clone());
            thread::spawn(move || {
                thread::sleep(SETTLE);
                print(&window, id, file, answered);
            });
        })
        .build()?;
    let (app, answered, id) = late;
    thread::spawn(move || {
        thread::sleep(PATIENCE);
        answer(&app, id, "It took too long.", &answered);
    });
    Ok(())
}

fn print(window: &WebviewWindow, id: u64, file: String, answered: Arc<AtomicBool>) {
    let app = window.app_handle().clone();
    let (to, done) = (app.clone(), answered.clone());
    let asked = window.with_webview(move |view| {
        let (told, said) = (to.clone(), done.clone());
        let handler = PrintToPdfCompletedHandler::create(Box::new(move |result, good| {
            let words = match result {
                Ok(()) if good => "ok".to_owned(),
                Ok(()) => "The file could not be written.".to_owned(),
                Err(reason) => reason.message(),
            };
            answer(&told, id, &words, &said);
            Ok(())
        }));
        // SAFETY: Tauri calls this on the thread of the window, which is alive.
        let begun: Result<()> = unsafe {
            (|| {
                let settings = view.environment().cast::<ICoreWebView2Environment6>()?.CreatePrintSettings()?;
                settings.SetPageWidth(PAPER.0)?;
                settings.SetPageHeight(PAPER.1)?;
                settings.SetShouldPrintBackgrounds(true)?;
                settings.SetShouldPrintHeaderAndFooter(false)?;
                let page = view.controller().CoreWebView2()?.cast::<ICoreWebView2_7>()?;
                page.PrintToPdf(&HSTRING::from(file), &settings, &handler)
            })()
        };
        if let Err(reason) = begun {
            answer(&to, id, &reason.message(), &done);
        }
    });
    if let Err(reason) = asked {
        answer(&app, id, &reason.to_string(), &answered);
    }
}

/// Once for each PDF. Its window goes away.
fn answer(app: &AppHandle, id: u64, words: &str, answered: &AtomicBool) {
    if answered.swap(true, Ordering::SeqCst) {
        return;
    }
    service::tell(app, &format!("printed {id} {}", one_line(words)));
    let app = app.clone();
    // Not inside the event of the window that is closed.
    thread::spawn(move || {
        if let Some(window) = app.get_webview_window(&format!("print-{id}")) {
            let _ = window.destroy();
        }
    });
}

fn one_line(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opens_only_locked_pages_and_writes_only_pdf() {
        let job = |page: &str, file: &str| read(&serde_json::json!({ "id": 3, "page": page, "file": file }).to_string());
        assert_eq!(job("/app/preview/ab-1", r"C:\a\Größe.pdf"), Some(Job { id: 3, page: "/app/preview/ab-1".into(), file: r"C:\a\Größe.pdf".into() }));
        assert_eq!(job("/settings", "a.pdf"), None);
        assert_eq!(job("/app/preview/", "a.pdf"), None);
        assert_eq!(job("/app/preview/../call/settings", "a.pdf"), None);
        assert_eq!(job("/app/preview/a?x=1", "a.pdf"), None);
        assert_eq!(job("https://example.com/app/preview/a", "a.pdf"), None);
        assert_eq!(job("/app/preview/a", "a.exe"), None);
        assert_eq!(read("nonsense"), None);
    }

    #[test]
    fn answers_in_one_line() {
        assert_eq!(one_line("Access\r\n  denied."), "Access denied.");
    }
}
