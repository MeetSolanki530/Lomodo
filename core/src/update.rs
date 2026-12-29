//! Installs a new version. The service downloads and checks its installer, and this starts it once the app is closed.

use crate::service;
use std::{
    path::{Path, PathBuf},
    process::Command,
    sync::Mutex,
};
use tauri::AppHandle;

static NEXT: Mutex<Option<PathBuf>> = Mutex::new(None);

/// Closes the app. The installer starts when nothing uses its files any more.
pub fn install(app: &AppHandle, file: &str) {
    let file = PathBuf::from(file);
    if !is_ours(&file, &service::home()) {
        return;
    }
    *NEXT.lock().unwrap() = Some(file);
    app.exit(0);
}

/// The last step of closing. Without questions, and it opens the app again.
pub fn run() {
    if let Some(file) = NEXT.lock().unwrap().take() {
        let _ = Command::new(file).args(["/P", "/R", "/UPDATE"]).spawn();
    }
}

/// Only an installer in the folder for updates is ever started.
fn is_ours(file: &Path, home: &Path) -> bool {
    file.parent() == Some(home.join("updates").as_path())
        && file.file_name().and_then(|name| name.to_str()).is_some_and(|name| name.starts_with("Lomodo_") && name.ends_with("_x64-setup.exe"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn starts_only_its_own_installer() {
        let home = Path::new(r"C:\Users\me\.lomodo");
        let check = |file: &str| is_ours(Path::new(file), home);
        assert!(check(r"C:\Users\me\.lomodo\updates\Lomodo_1.7.0_x64-setup.exe"));
        assert!(!check(r"C:\Users\me\Downloads\Lomodo_1.7.0_x64-setup.exe"));
        assert!(!check(r"C:\Users\me\.lomodo\updates\..\Lomodo_1.7.0_x64-setup.exe"));
        assert!(!check(r"C:\Users\me\.lomodo\updates\other.exe"));
    }
}
