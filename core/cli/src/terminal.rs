//! Makes the text of the commands arrive as it was written, whatever terminal or program reads it.

use std::{ffi::c_void, mem};
use windows_sys::Win32::{
    Foundation::HANDLE,
    Storage::FileSystem::{FILE_NAME_INFO, FILE_TYPE_PIPE, FileNameInfo, GetFileInformationByHandleEx, GetFileType},
    System::Console::{GetConsoleOutputCP, GetStdHandle, STD_INPUT_HANDLE, STD_OUTPUT_HANDLE, SetConsoleOutputCP},
};

const UTF8: u32 = 65001;

/// Consoles begin with an old code page, in which "ü" or "█" turn into other signs when a program reads the output.
pub struct Utf8(u32);
impl Utf8 {
    pub fn begin() -> Self {
        // SAFETY: both only take and give numbers. Zero means that there is no console.
        let before = unsafe { GetConsoleOutputCP() };
        if before != 0 && before != UTF8 {
            unsafe { SetConsoleOutputCP(UTF8) };
        }
        Self(before)
    }
}
impl Drop for Utf8 {
    /// Other programs in this window may count on the old one.
    fn drop(&mut self) {
        if self.0 != 0 && self.0 != UTF8 {
            unsafe { SetConsoleOutputCP(self.0) };
        }
    }
}

/// Git Bash can hand its terminal over as a pipe with a certain name. "i" when the input is one, "o" for the output.
pub fn hidden() -> String {
    [(STD_INPUT_HANDLE, 'i'), (STD_OUTPUT_HANDLE, 'o')]
        .into_iter()
        // SAFETY: a handle of this program, which stays open.
        .filter(|(which, _)| name_of(unsafe { GetStdHandle(*which) }).is_some_and(|name| is_bash(&name)))
        .map(|(_, letter)| letter)
        .collect()
}

/// Such as \msys-1888ae32e00d56aa-pty0-to-master
fn is_bash(pipe: &str) -> bool {
    (pipe.starts_with("\\msys-") || pipe.starts_with("\\cygwin-")) && pipe.contains("-pty")
}

fn name_of(handle: HANDLE) -> Option<String> {
    const LETTERS: usize = 260;
    let mut space = [0_u32; (mem::size_of::<FILE_NAME_INFO>() + LETTERS * 2) / 4];
    // SAFETY: Windows writes at most the size it is given. The space is aligned for the length in front.
    unsafe {
        if GetFileType(handle) != FILE_TYPE_PIPE
            || GetFileInformationByHandleEx(handle, FileNameInfo, space.as_mut_ptr().cast::<c_void>(), mem::size_of_val(&space) as u32) == 0
        {
            return None;
        }
        let info = space.as_ptr().cast::<FILE_NAME_INFO>();
        let letters = std::slice::from_raw_parts((&raw const (*info).FileName).cast::<u16>(), ((*info).FileNameLength as usize / 2).min(LETTERS));
        Some(String::from_utf16_lossy(letters))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn knows_the_terminal_of_git_bash() {
        assert!(is_bash(r"\msys-1888ae32e00d56aa-pty0-to-master"));
        assert!(is_bash(r"\cygwin-e022582115c10879-pty3-from-master"));
        assert!(!is_bash(r"\msys-1888ae32e00d56aa-pipe-0x5"));
        assert!(!is_bash(r"\LOCAL\mojo.1234"));
    }
}
