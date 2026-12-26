//! The PATH of the user, in the registry. The installer's own language cuts long values, which would damage it.

use std::{env, error::Error, io, ptr};
use windows_sys::Win32::{
    Foundation::{ERROR_FILE_NOT_FOUND, ERROR_SUCCESS},
    System::Registry::{HKEY, HKEY_CURRENT_USER, KEY_READ, KEY_WRITE, REG_EXPAND_SZ, REG_SZ, RegCloseKey, RegOpenKeyExW, RegQueryValueExW, RegSetValueExW},
    UI::WindowsAndMessaging::{HWND_BROADCAST, SMTO_ABORTIFHUNG, SendMessageTimeoutW, WM_SETTINGCHANGE},
};

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain([0]).collect()
}

/// The new list, or None when nothing has to change. Other entries stay exactly as they are.
fn updated(old: &str, folder: &str, add: bool) -> Option<String> {
    let same = |entry: &str| entry.trim().trim_matches('"').trim_end_matches('\\').eq_ignore_ascii_case(folder);
    let there = old.split(';').any(same);
    if there == add {
        return None;
    }
    Some(if !add {
        old.split(';').filter(|entry| !same(entry)).collect::<Vec<_>>().join(";")
    } else if old.is_empty() || old.ends_with(';') {
        format!("{old}{folder}")
    } else {
        format!("{old};{folder}")
    })
}

pub fn change(add: bool) -> Result<(), Box<dyn Error>> {
    let program = env::current_exe()?;
    let folder = program.parent().and_then(|p| p.to_str()).ok_or("The folder has an unreadable name.")?;
    let check = |code: u32| if code == ERROR_SUCCESS { Ok(()) } else { Err(io::Error::from_raw_os_error(code as i32)) };
    let name = wide("Path");
    // SAFETY: every text ends with a zero, every buffer is as long as said, and the key is closed at the end.
    unsafe {
        let mut key: HKEY = ptr::null_mut();
        check(RegOpenKeyExW(HKEY_CURRENT_USER, wide("Environment").as_ptr(), 0, KEY_READ | KEY_WRITE, &mut key))?;
        let result = (|| {
            let (mut kind, mut bytes) = (REG_EXPAND_SZ, 0u32);
            let mut old = String::new();
            match RegQueryValueExW(key, name.as_ptr(), ptr::null(), &mut kind, ptr::null_mut(), &mut bytes) {
                ERROR_FILE_NOT_FOUND => {}
                code => {
                    check(code)?;
                    let mut data = vec![0u16; (bytes as usize).div_ceil(2)];
                    check(RegQueryValueExW(key, name.as_ptr(), ptr::null(), &mut kind, data.as_mut_ptr().cast(), &mut bytes))?;
                    if kind != REG_SZ && kind != REG_EXPAND_SZ {
                        return Err("PATH has an unexpected type, so it was left alone.".into());
                    }
                    while data.last() == Some(&0) {
                        data.pop();
                    }
                    old = String::from_utf16(&data)?;
                }
            }
            if let Some(new) = updated(&old, folder, add) {
                let data = wide(&new);
                check(RegSetValueExW(key, name.as_ptr(), 0, kind, data.as_ptr().cast(), (data.len() * 2) as u32))?;
                // New terminals then see it without signing out.
                SendMessageTimeoutW(HWND_BROADCAST, WM_SETTINGCHANGE, 0, wide("Environment").as_ptr() as isize, SMTO_ABORTIFHUNG, 2000, ptr::null_mut());
            }
            Ok::<(), Box<dyn Error>>(())
        })();
        RegCloseKey(key);
        result
    }
}

#[cfg(test)]
mod tests {
    use super::updated;
    const OURS: &str = r"C:\Users\me\Lomodo\service\cli";

    #[test]
    fn adds_once_and_removes_only_its_own_entry() {
        let old = r"%USERPROFILE%\bin;C:\Tools;;C:\Ünï";
        let new = updated(old, OURS, true).unwrap();
        assert_eq!(new, format!("{old};{OURS}"));
        assert_eq!(updated(&new, OURS, true), None);
        assert_eq!(updated(&new, OURS, false).as_deref(), Some(old));
        assert_eq!(updated(old, OURS, false), None);
        assert_eq!(updated("", OURS, true).as_deref(), Some(OURS));
        assert_eq!(updated(OURS, OURS, false).as_deref(), Some(""));
        assert_eq!(updated(r"C:\Tools;", OURS, true).unwrap(), format!(r"C:\Tools;{OURS}"));
        assert_eq!(updated(&format!("\"{}\\\";C:\\Tools", OURS.to_uppercase()), OURS, false).as_deref(), Some(r"C:\Tools"));
    }

    #[test]
    fn keeps_a_very_long_list_whole() {
        let old = vec![r"C:\A folder with a long name"; 1000].join(";");
        assert_eq!(updated(&old, OURS, true).unwrap().len(), old.len() + 1 + OURS.len());
    }
}
