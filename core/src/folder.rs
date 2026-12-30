//! Asks for a folder in the usual window of Windows. The browser inside the app would ask a second time, in the look of Edge.

use crate::service;
use std::thread;
use tauri::{AppHandle, Manager};
use windows::{
    Win32::{
        Foundation::HWND,
        System::Com::{CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize},
        UI::Shell::{FOS_FORCEFILESYSTEM, FOS_PICKFOLDERS, FileOpenDialog, IFileOpenDialog, SIGDN_FILESYSPATH},
    },
    core::{HRESULT, Result},
};

/// What Windows answers when somebody presses Cancel.
const CANCELLED: HRESULT = HRESULT::from_win32(1223);

/// Tells the service what was chosen: a folder, nothing, or '?' when Windows could not ask.
pub fn ask(app: &AppHandle) {
    let app = app.clone();
    // It waits for the person, so it has its own thread.
    thread::spawn(move || {
        // The window cannot be used until this is answered, as with every window of this kind.
        let owner = app.get_webview_window("main").and_then(|w| w.hwnd().ok());
        // SAFETY: this thread is new, and ends right after.
        let answer = unsafe {
            let ready = CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok();
            let answer = ready.and_then(|()| choose(owner));
            CoUninitialize();
            answer
        };
        service::tell(&app, &format!("folder {}", line(answer)));
    });
}

/// SAFETY: COM must be ready on this thread.
unsafe fn choose(owner: Option<HWND>) -> Result<String> {
    // SAFETY: the text of Windows is copied before it is given back.
    unsafe {
        let window: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)?;
        window.SetOptions(window.GetOptions()? | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM)?;
        window.Show(owner)?;
        let name = window.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
        let text = name.to_string();
        CoTaskMemFree(Some(name.0.cast()));
        Ok(text?)
    }
}

fn line(answer: Result<String>) -> String {
    match answer {
        Ok(folder) => folder,
        Err(reason) if reason.code() == CANCELLED => String::new(),
        Err(_) => "?".to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tells_cancel_from_a_failure() {
        assert_eq!(line(Ok(r"C:\Skills\Größe".into())), r"C:\Skills\Größe");
        assert_eq!(line(Err(CANCELLED.into())), "");
        assert_eq!(line(Err(HRESULT(-1).into())), "?");
    }
}
