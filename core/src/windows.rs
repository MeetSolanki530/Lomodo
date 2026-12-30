//! The few things that need Windows itself.

use std::{
    mem, ptr,
    sync::{Mutex, OnceLock},
};
use tauri::Url;
use windows_sys::{
    Win32::{
        Foundation::{HWND, LPARAM, LRESULT, WPARAM},
        System::Threading::{GetCurrentProcessId, GetCurrentThreadId},
        UI::{
            Shell::{DefSubclassProc, SetWindowSubclass, ShellExecuteW},
            WindowsAndMessaging::{
                CreateIcon, DestroyIcon, EnumThreadWindows, GetClassNameW, GetForegroundWindow, GetWindowThreadProcessId, HICON, ICON_BIG, IDRETRY, IDYES, MB_ICONERROR, MB_ICONWARNING, MB_RETRYCANCEL, MB_YESNO, MessageBoxW,
                SPI_GETCLIENTAREAANIMATION, SW_SHOWNORMAL, SendMessageW, SystemParametersInfoW, WM_CLOSE, WM_SETICON,
            },
        },
    },
    core::BOOL,
};

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain([0]).collect()
}

static QUIT: OnceLock<Box<dyn Fn() + Send + Sync>> = OnceLock::new();

/// "taskkill" and other programs may ask a hidden window to close. Windows would then destroy it, and the app needs each one:
/// for its events, to be found by a second start, and for the tray. So the request means "quit". Call this on the main thread.
pub fn on_quit_request(quit: impl Fn() + Send + Sync + 'static) {
    let _ = QUIT.set(Box::new(quit));
    watch_hidden_windows();
}

/// Again after the tray icon is made, because it brings its own window. A window is never watched twice.
pub fn watch_hidden_windows() {
    // SAFETY: only windows of this thread are visited, during the call.
    unsafe { EnumThreadWindows(GetCurrentThreadId(), Some(watch), 0) };
}

/// Not the real window: there a close request is the X button.
fn is_hidden_helper(class: &str) -> bool {
    class == "Tao Thread Event Target" || class == "tray_icon_app" || class.ends_with("-sic")
}

unsafe extern "system" fn watch(window: HWND, _: LPARAM) -> BOOL {
    let mut name = [0u16; 64];
    // SAFETY: the buffer is as long as said, and the window belongs to this thread.
    unsafe {
        let length = GetClassNameW(window, name.as_mut_ptr(), name.len() as i32);
        if is_hidden_helper(&String::from_utf16_lossy(&name[..length.max(0) as usize])) {
            SetWindowSubclass(window, Some(hear), 1, 0);
        }
    }
    1
}

unsafe extern "system" fn hear(window: HWND, message: u32, w: WPARAM, l: LPARAM, _: usize, _: usize) -> LRESULT {
    if message == WM_CLOSE
        && let Some(quit) = QUIT.get()
    {
        quit();
        return 0;
    }
    // SAFETY: everything else goes on as it came.
    unsafe { DefSubclassProc(window, message, w, l) }
}

/// The taskbar takes the large icon of a window, and `set_icon` of the window only changes the small one.
/// The pixels have red, green, blue and how solid. Call this on the thread of the window.
pub fn set_taskbar_icon(window: HWND, rgba: &[u8], size: u32) {
    static LAST: Mutex<usize> = Mutex::new(0);
    let bgra: Vec<u8> = rgba.chunks_exact(4).flat_map(|p| [p[2], p[1], p[0], p[3]]).collect();
    // One bit for each pixel. How solid they are says the rest.
    let mask = vec![0_u8; (size * size / 8) as usize];
    // SAFETY: both lists have as many pixels as said. The icon from before is only let go once the window has the new one.
    unsafe {
        let icon = CreateIcon(ptr::null_mut(), size as i32, size as i32, 1, 32, mask.as_ptr(), bgra.as_ptr());
        if icon.is_null() {
            return;
        }
        SendMessageW(window, WM_SETICON, ICON_BIG as WPARAM, icon as LPARAM);
        let before = mem::replace(&mut *LAST.lock().unwrap(), icon as usize);
        if before != 0 {
            DestroyIcon(before as HICON);
        }
    }
}

/// Whether a window of this app is in front.
pub fn is_ours_in_front() -> bool {
    let mut process = 0;
    // SAFETY: a window that is gone in the meantime only leaves the number as it was.
    unsafe {
        GetWindowThreadProcessId(GetForegroundWindow(), &mut process);
        process == GetCurrentProcessId()
    }
}

/// Whether Windows shows animations. The page follows the same setting.
pub fn shows_movement() -> bool {
    let mut on: BOOL = 1;
    // SAFETY: Windows writes one BOOL, and it lives during the call.
    unsafe { SystemParametersInfoW(SPI_GETCLIENTAREAANIMATION, 0, (&raw mut on).cast(), 0) };
    on != 0
}

pub fn tell(title: &str, text: &str) {
    // SAFETY: both texts end with a zero and live until the message is closed.
    unsafe { MessageBoxW(ptr::null_mut(), wide(text).as_ptr(), wide(title).as_ptr(), MB_ICONERROR) };
}

/// True for Yes, or for Retry when `again` is set.
pub fn ask(title: &str, text: &str, again: bool) -> bool {
    let buttons = if again { MB_RETRYCANCEL } else { MB_YESNO };
    // SAFETY: both texts end with a zero and live until the message is closed.
    let answer = unsafe { MessageBoxW(ptr::null_mut(), wide(text).as_ptr(), wide(title).as_ptr(), MB_ICONWARNING | buttons) };
    answer == IDRETRY || answer == IDYES
}

/// Only web and mail addresses, because Windows would run a program just as gladly.
pub fn open_link(url: &Url) {
    if !matches!(url.scheme(), "http" | "https" | "mailto") {
        return;
    }
    // SAFETY: both texts end with a zero and live during the call.
    unsafe {
        ShellExecuteW(
            ptr::null_mut(),
            wide("open").as_ptr(),
            wide(url.as_str()).as_ptr(),
            ptr::null(),
            ptr::null(),
            SW_SHOWNORMAL,
        )
    };
}

#[cfg(test)]
mod tests {
    use super::is_hidden_helper;

    #[test]
    fn leaves_the_real_window_and_those_of_windows_alone() {
        for class in ["Tao Thread Event Target", "tray_icon_app", "app.lomodo.desktop-sic"] {
            assert!(is_hidden_helper(class), "{class}");
        }
        for class in ["Tauri Window", "IME", "MSCTFIME UI", ""] {
            assert!(!is_hidden_helper(class), "{class}");
        }
    }
}
