//! Gives the shortcuts of the app the colour that the person chose: on the desktop, in the Start menu and pinned to the taskbar.
//! Windows shows their icon while the app is closed. The service starts this as "lomodo --icon #rrggbb", with " cap" behind it on some days of the year.

use crate::sign;
use std::{
    env,
    error::Error,
    fs,
    os::windows::ffi::OsStrExt,
    path::{Path, PathBuf},
};
use windows::{
    Win32::{
        System::Com::{CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx, CoTaskMemFree, IPersistFile, STGM_READWRITE},
        UI::Shell::{
            FOLDERID_Desktop, FOLDERID_Programs, FOLDERID_RoamingAppData, IShellLinkW, KF_FLAG_DEFAULT, SHCNE_UPDATEITEM, SHCNF_FLUSH, SHCNF_PATHW, SHChangeNotify,
            SHGetKnownFolderPath, SLGP_RAWPATH, ShellLink,
        },
    },
    core::{GUID, HSTRING, Interface},
};

/// The colour of the icon inside the program. With it, the shortcuts need no file.
const USUAL: [u8; 3] = [0x16, 0x4e, 0x35];
const SIZES: [u32; 9] = [16, 20, 24, 32, 40, 48, 64, 128, 256];

/// 'program' is the app, usually two folders above this program.
pub fn colour(text: &str, program: &str) -> Result<i32, Box<dyn Error>> {
    let (text, cap) = text.split_once(' ').unwrap_or((text, ""));
    let colour = sign::read(text).ok_or("This is no colour.")?;
    // A copy with a folder of its own is a test, and leaves the shortcuts of the person alone.
    if env::var_os("APP_HOME").is_some() {
        return Ok(0);
    }
    let program = if program.is_empty() {
        env::current_exe()?.ancestors().nth(3).ok_or("The program folder is missing.")?.join("Lomodo.exe")
    } else {
        program.into()
    };
    let icons = PathBuf::from(env::var_os("USERPROFILE").ok_or("There is no user folder.")?).join(".lomodo").join("icons");
    let icon = file_for(&icons, colour, cap == "cap")?;
    // SAFETY: called once, before anything else of COM.
    unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()? };
    let pinned = folder(&FOLDERID_RoamingAppData).map(|f| f.join(r"Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar"));
    for place in [folder(&FOLDERID_Desktop), folder(&FOLDERID_Programs), pinned].into_iter().flatten() {
        for link in links_in(&place) {
            // One that cannot be changed is no reason to leave out the others.
            let _ = paint(&link, &program, icon.as_deref());
        }
    }
    // Files of colours from before are not used any more.
    for old in fs::read_dir(&icons).into_iter().flatten().flatten().map(|f| f.path()) {
        if Some(&old) != icon.as_ref() && old.extension().is_some_and(|e| e == "ico") {
            let _ = fs::remove_file(old);
        }
    }
    Ok(0)
}

/// Each colour has a file name of its own, with and without the cap, because Windows remembers the picture of a file name.
fn file_for(folder: &Path, colour: [u8; 3], cap: bool) -> Result<Option<PathBuf>, Box<dyn Error>> {
    if colour == USUAL && !cap {
        return Ok(None);
    }
    let [r, g, b] = colour;
    let file = folder.join(format!("lomodo-{r:02x}{g:02x}{b:02x}{}.ico", if cap { "-cap" } else { "" }));
    if !file.is_file() {
        fs::create_dir_all(folder)?;
        fs::write(&file, icon(colour, cap))?;
    }
    Ok(Some(file))
}

/// An icon file with all sizes that Windows asks for.
fn icon(colour: [u8; 3], cap: bool) -> Vec<u8> {
    let pictures: Vec<Vec<u8>> = SIZES
        .iter()
        .map(|&size| {
            let rgba = sign::draw(colour, size, cap);
            // The header of a bitmap. The height counts twice, for the picture and its mask.
            let mut out: Vec<u8> = [40, size, size * 2, 1 | 32 << 16, 0, 0, 0, 0, 0, 0].iter().flat_map(|n: &u32| n.to_le_bytes()).collect();
            for row in rgba.chunks_exact(size as usize * 4).rev() {
                out.extend(row.chunks_exact(4).flat_map(|p| [p[2], p[1], p[0], p[3]]));
            }
            // The mask has one bit for each pixel and full steps of four bytes. How solid the pixels are says the rest.
            out.resize(out.len() + (size.div_ceil(32) * 4 * size) as usize, 0);
            out
        })
        .collect();
    let mut out: Vec<u8> = [0_u16, 1, SIZES.len() as u16].iter().flat_map(|n| n.to_le_bytes()).collect();
    let mut at = 6 + 16 * SIZES.len() as u32;
    for (size, picture) in SIZES.iter().zip(&pictures) {
        // 256 is written as 0.
        out.extend([*size as u8, *size as u8, 0, 0, 1, 0, 32, 0]);
        out.extend((picture.len() as u32).to_le_bytes());
        out.extend(at.to_le_bytes());
        at += picture.len() as u32;
    }
    out.extend(pictures.concat());
    out
}

fn folder(id: &GUID) -> Option<PathBuf> {
    // SAFETY: the text is copied before it is given back.
    unsafe {
        let text = SHGetKnownFolderPath(id, KF_FLAG_DEFAULT, None).ok()?;
        let path = text.to_string().ok().map(PathBuf::from);
        CoTaskMemFree(Some(text.as_ptr().cast()));
        path
    }
}

fn links_in(folder: &Path) -> Vec<PathBuf> {
    let files = fs::read_dir(folder).into_iter().flatten().flatten().map(|f| f.path());
    files.filter(|f| f.extension().is_some_and(|e| e.eq_ignore_ascii_case("lnk"))).collect()
}

/// Changes one shortcut, but only when it starts this app and looks different. True when it was changed.
fn paint(link: &Path, program: &Path, icon: Option<&Path>) -> windows::core::Result<bool> {
    // SAFETY: the buffers are as long as said, and the path for Windows ends with a zero and lives during the call.
    unsafe {
        let shell: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
        let file: IPersistFile = shell.cast()?;
        file.Load(&HSTRING::from(link), STGM_READWRITE)?;
        let mut text = [0_u16; 1024];
        let read = |text: &[u16]| String::from_utf16_lossy(text.split(|&c| c == 0).next().unwrap_or_default());
        shell.GetPath(&mut text, std::ptr::null_mut(), SLGP_RAWPATH.0 as u32)?;
        if !read(&text).eq_ignore_ascii_case(&program.to_string_lossy()) {
            return Ok(false);
        }
        let wanted = icon.map(|i| i.to_string_lossy().into_owned()).unwrap_or_default();
        let (mut now, mut index) = ([0_u16; 1024], 0);
        shell.GetIconLocation(&mut now, &mut index)?;
        let changed = !read(&now).eq_ignore_ascii_case(&wanted);
        if changed {
            shell.SetIconLocation(&HSTRING::from(wanted), 0)?;
            file.Save(&HSTRING::from(link), true)?;
        }
        let path: Vec<u16> = link.as_os_str().encode_wide().chain([0]).collect();
        SHChangeNotify(SHCNE_UPDATEITEM, SHCNF_PATHW | SHCNF_FLUSH, Some(path.as_ptr().cast()), None);
        Ok(changed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn makes_an_icon_file_that_windows_can_read() {
        let file = icon([0x19, 0x48, 0x86], false);
        assert_eq!(file[..6], [0, 0, 1, 0, 9, 0]);
        // Each entry says where its picture is, and the last one ends with the file.
        let number = |at: usize| u32::from_le_bytes(file[at..at + 4].try_into().unwrap()) as usize;
        for (i, size) in SIZES.iter().enumerate() {
            let (long, at) = (number(6 + 16 * i + 8), number(6 + 16 * i + 12));
            assert_eq!((number(at), number(at + 4), number(at + 8)), (40, *size as usize, *size as usize * 2));
            assert_eq!(at + long, if i == 8 { file.len() } else { number(6 + 16 * (i + 1) + 12) });
        }
    }

    #[test]
    fn paints_only_the_shortcuts_of_this_app() {
        let folder = env::temp_dir().join(format!("lomodo-links-{}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        // SAFETY: as above. The test has a thread of its own.
        let make = |name: &str, target: &str| unsafe {
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let shell: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER).unwrap();
            shell.SetPath(&HSTRING::from(target)).unwrap();
            let link = folder.join(name);
            shell.cast::<IPersistFile>().unwrap().Save(&HSTRING::from(link.as_path()), true).unwrap();
            link
        };
        let own = make("Lomodo.lnk", r"C:\Windows\notepad.exe");
        make("Other.lnk", r"C:\Windows\explorer.exe");
        fs::write(folder.join("notes.txt"), "x").unwrap();
        assert_eq!(links_in(&folder).len(), 2);
        let program = Path::new(r"c:\windows\NOTEPAD.exe");
        let icon = file_for(&folder.join("icons"), [1, 2, 3], false).unwrap().unwrap();
        let changed = |icon: Option<&Path>| links_in(&folder).iter().filter(|l| paint(l, program, icon).unwrap()).cloned().collect::<Vec<_>>();
        assert_eq!(changed(Some(&icon)), [own.clone()]);
        // Nothing to do the second time.
        assert!(changed(Some(&icon)).is_empty());
        // The usual colour needs no file.
        assert_eq!(file_for(&folder, USUAL, false).unwrap(), None);
        // With the cap it always needs a file, and one of its own, or Windows would go on showing the old picture.
        let festive = file_for(&folder.join("icons"), USUAL, true).unwrap().unwrap();
        assert!(festive.ends_with("lomodo-164e35-cap.ico") && festive.is_file());
        assert_eq!(changed(None), [own]);
        fs::remove_dir_all(&folder).unwrap();
    }
}
