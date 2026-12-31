//! Whether words that are typed now would arrive in a text field. Windows is asked what has the focus.
//!
//! Many programs describe themselves badly: terminals, games and some editors have no text field for Windows, although one can write there.
//! So "surely none" is only said for things that nobody can write in, such as a button, a picture, a list, or a page that is only read.

use std::{error::Error, sync::mpsc, thread, time::Duration};
use windows::Win32::{
    System::Com::{CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx},
    UI::Accessibility::*,
};

/// A program that does not answer in this time may have a text field.
const LONGEST: Duration = Duration::from_millis(700);
/// Browsers describe their pages only after somebody has asked, so a page is asked again.
const AGAIN: [u64; 3] = [120, 180, 250];

/// Things that nobody can write in.
const NEVER: [UIA_CONTROLTYPE_ID; 17] = [
    UIA_ButtonControlTypeId, UIA_CheckBoxControlTypeId, UIA_HyperlinkControlTypeId, UIA_ImageControlTypeId, UIA_ListItemControlTypeId, UIA_ListControlTypeId, UIA_MenuItemControlTypeId,
    UIA_MenuBarControlTypeId, UIA_RadioButtonControlTypeId, UIA_ScrollBarControlTypeId, UIA_SliderControlTypeId, UIA_SplitButtonControlTypeId, UIA_TabControlTypeId, UIA_TabItemControlTypeId,
    UIA_ToolBarControlTypeId, UIA_TreeControlTypeId, UIA_TreeItemControlTypeId,
];

#[derive(Clone, Copy, Debug, PartialEq)]
enum Found {
    Writes,
    Never,
    /// A page or a document that is only read, as far as is known yet.
    Reads,
    Unknown,
}

fn judge(kind: UIA_CONTROLTYPE_ID, only_reads: Option<bool>) -> Found {
    match only_reads {
        Some(false) if kind != UIA_SliderControlTypeId => Found::Writes,
        _ if kind == UIA_EditControlTypeId => if only_reads == Some(true) { Found::Reads } else { Found::Writes },
        _ if NEVER.contains(&kind) => Found::Never,
        Some(true) if kind == UIA_DocumentControlTypeId => Found::Reads,
        _ => Found::Unknown,
    }
}

fn look(windows: &IUIAutomation) -> (Found, i32) {
    // SAFETY: calls of COM on the thread that made the object. Each failure means that nothing is known.
    unsafe {
        let Ok(focus) = windows.GetFocusedElement() else { return (Found::Unknown, 0) };
        let Ok(kind) = focus.CurrentControlType() else { return (Found::Unknown, 0) };
        let only_reads = focus.GetCurrentPatternAs::<IUIAutomationValuePattern>(UIA_ValuePatternId).ok().and_then(|value| value.CurrentIsReadOnly().ok()).map(|yes| yes.as_bool());
        (judge(kind, only_reads), kind.0)
    }
}

fn settle(windows: &IUIAutomation) -> (Found, i32) {
    let mut now = look(windows);
    for wait in AGAIN {
        if now.0 != Found::Reads {
            break;
        }
        thread::sleep(Duration::from_millis(wait));
        now = look(windows);
    }
    now
}

fn automation() -> windows::core::Result<IUIAutomation> {
    // SAFETY: the first use of COM on this thread, which ends with the program.
    unsafe {
        CoInitializeEx(None, COINIT_MULTITHREADED).ok()?;
        CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER)
    }
}

/// Asks on a thread of its own, because a program that hangs must not hold the keys.
pub struct Place(mpsc::Sender<mpsc::Sender<bool>>);
impl Place {
    pub fn watch() -> Self {
        let (ask, asked) = mpsc::channel::<mpsc::Sender<bool>>();
        thread::spawn(move || {
            let windows = automation();
            for answer in asked {
                let none = windows.as_ref().is_ok_and(|w| matches!(settle(w).0, Found::Never | Found::Reads));
                let _ = answer.send(none);
            }
        });
        Self(ask)
    }
    /// True only when it is known that nothing can be written where the focus is.
    pub fn is_surely_none(&self) -> bool {
        let (answer, answered) = mpsc::channel();
        self.0.send(answer).is_ok() && answered.recv_timeout(LONGEST).unwrap_or(false)
    }
}

/// For tests: says what has the focus now.
pub fn tell() -> Result<i32, Box<dyn Error>> {
    let (found, kind) = settle(&automation()?);
    println!("{found:?} {kind}");
    Ok(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_says_no_for_things_that_nobody_can_write_in() {
        assert_eq!(judge(UIA_EditControlTypeId, None), Found::Writes);
        assert_eq!(judge(UIA_EditControlTypeId, Some(false)), Found::Writes);
        assert_eq!(judge(UIA_DocumentControlTypeId, Some(false)), Found::Writes);
        // A field of a page that says little about itself, but takes a value.
        assert_eq!(judge(UIA_GroupControlTypeId, Some(false)), Found::Writes);
        assert_eq!(judge(UIA_ComboBoxControlTypeId, Some(false)), Found::Writes);
        assert_eq!(judge(UIA_DocumentControlTypeId, Some(true)), Found::Reads);
        assert_eq!(judge(UIA_ButtonControlTypeId, None), Found::Never);
        assert_eq!(judge(UIA_SliderControlTypeId, Some(false)), Found::Never);
        // Terminals, games, Word: they may well take words.
        for kind in [UIA_PaneControlTypeId, UIA_WindowControlTypeId, UIA_CustomControlTypeId, UIA_TextControlTypeId, UIA_DocumentControlTypeId] {
            assert_eq!(judge(kind, None), Found::Unknown);
        }
    }
}
