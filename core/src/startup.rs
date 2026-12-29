//! Starts the app with Windows, if the person wants that. Then only the icon next to the clock is there.

use std::ptr;
use windows_sys::Win32::System::Registry::{HKEY_CURRENT_USER, REG_SZ, RRF_RT_REG_SZ, RegDeleteKeyValueW, RegGetValueW, RegSetKeyValueW};

const PLACE: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
/// The start without a window.
pub const QUIET: &str = "--quiet";

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain([0]).collect()
}

/// What Windows would start under this name now.
fn known(name: &str) -> Option<String> {
    let mut text = [0_u16; 1024];
    let mut size = size_of_val(&text) as u32;
    // SAFETY: Windows writes at most `size` bytes and tells how many there were.
    let failed = unsafe { RegGetValueW(HKEY_CURRENT_USER, wide(PLACE).as_ptr(), wide(name).as_ptr(), RRF_RT_REG_SZ, ptr::null_mut(), text.as_mut_ptr().cast(), &mut size) };
    (failed == 0).then(|| String::from_utf16_lossy(&text[..(size as usize / 2).saturating_sub(1)]))
}

fn change(name: &str, line: Option<&str>) {
    if known(name).as_deref() == line {
        return;
    }
    // SAFETY: all texts end with a zero and live during the calls.
    unsafe {
        match line {
            Some(line) => {
                let line = wide(line);
                RegSetKeyValueW(HKEY_CURRENT_USER, wide(PLACE).as_ptr(), wide(name).as_ptr(), REG_SZ, line.as_ptr().cast(), line.len() as u32 * 2)
            }
            None => RegDeleteKeyValueW(HKEY_CURRENT_USER, wide(PLACE).as_ptr(), wide(name).as_ptr()),
        };
    }
}

/// Follows the setting. Also corrects the address when the app was moved.
pub fn follow(on: bool) {
    // A copy with a folder of its own is a test, and is not started with Windows.
    if std::env::var_os("APP_HOME").is_some() {
        return;
    }
    let Ok(program) = std::env::current_exe() else { return };
    change(crate::NAME, on.then(|| format!("\"{}\" {QUIET}", program.display())).as_deref());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_and_removes_its_entry() {
        let name = format!("Lomodo test {}", std::process::id());
        assert_eq!(known(&name), None);
        change(&name, Some("\"C:\\a b\\x.exe\" --quiet"));
        assert_eq!(known(&name).as_deref(), Some("\"C:\\a b\\x.exe\" --quiet"));
        change(&name, None);
        assert_eq!(known(&name), None);
        change(&name, None);
    }
}
